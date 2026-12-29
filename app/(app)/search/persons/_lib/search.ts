import { range } from "@acdh-oeaw/lib";
import {
	type FacetQuery,
	type FacetsOf,
	defineSearch,
	getFacetFilter,
} from "@acdh-oeaw/typesense-lib";
import { getFormatter, getTranslations } from "next-intl/server";
import * as v from "valibot";

import {
	isDownloadUnsupported,
	limit,
	maxDate,
	maxDownloadPages,
	maxFacetValues,
	minDate,
	perPageDownloadLimit,
} from "#/config/search.config.ts";
import { client } from "#/lib/typesense/client.ts";
import { type Person, personsCollection } from "#/lib/typesense/collections.ts";
import { UnsupportedError } from "#/lib/typesense/errors.ts";
import {
	type SearchResults as BaseSearchResults,
	FacetValuesSchema,
	createDateRangeFilter,
	createFacetValueCounts,
	createSearchResults,
} from "#/lib/typesense/search.ts";

export type { Person };

const queryFields = ["name", "firstName"] as const;

export const SearchFiltersSchema = v.pipe(
	v.object({
		page: v.fallback(
			v.pipe(v.string(), v.transform(Number), v.number(), v.integer(), v.minValue(1)),
			1,
		),

		sort: v.fallback(v.picklist(personsCollection.sortFields), "name"),
		"sort-direction": v.fallback(v.picklist(["asc", "desc"]), "asc"),

		q: v.fallback(v.pipe(v.string()), ""),

		"start-date": v.fallback(
			v.pipe(
				v.string(),
				v.transform(Number),
				v.number(),
				v.integer(),
				v.minValue(minDate),
				v.maxValue(maxDate),
			),
			minDate,
		),
		"end-date": v.fallback(
			v.pipe(
				v.string(),
				v.transform(Number),
				v.number(),
				v.integer(),
				v.minValue(minDate),
				v.maxValue(maxDate),
			),
			maxDate,
		),
		"empty-date": v.fallback(v.picklist(["include", "omit"]), "include"),

		functions: FacetValuesSchema,
		gender: FacetValuesSchema,
		institutions: FacetValuesSchema,
		status: FacetValuesSchema,
	}),

	v.transform((value) => {
		if (value["start-date"] > value["end-date"]) {
			[value["start-date"], value["end-date"]] = [value["end-date"], value["start-date"]];
		}

		return value;
	}),
);

export type SearchFilters = v.InferOutput<typeof SearchFiltersSchema>;
export type SortField = SearchFilters["sort"];
export type FacetField = (typeof personsCollection.facetFields)[number];
export type SearchResults = BaseSearchResults<Person, FacetField>;

export function getSearchFilters(searchParams: SearchParams): SearchFilters {
	return v.parse(SearchFiltersSchema, searchParams);
}

function getFacets(searchFilters: SearchFilters) {
	return {
		functions: { mode: "or", selected: searchFilters.functions },
		gender: { mode: "or", selected: searchFilters.gender },
		institutions: { mode: "or", selected: searchFilters.institutions },
		status: { mode: "or", selected: searchFilters.status },
	} as const satisfies FacetsOf<(typeof personsCollection)["fields"]>;
}

function search(
	searchFilters: SearchFilters,
	options: { facetQuery?: FacetQuery<FacetField>; page?: number; perPage: number },
) {
	return client.collection(personsCollection).facetedSearch({
		q: searchFilters.q || "*",
		queryBy: queryFields,
		filterBy: (f) => {
			return createDateRangeFilter(f, searchFilters);
		},
		facets: getFacets(searchFilters),
		maxFacetValues,
		sortBy: [{ field: searchFilters.sort, order: searchFilters["sort-direction"] }],
		...options,
	});
}

export async function getSearchResults(searchFilters: SearchFilters): Promise<SearchResults> {
	const result = await search(searchFilters, { page: searchFilters.page, perPage: limit });

	return createSearchResults(result, searchFilters);
}

export async function getSearchFacetValues(
	searchFilters: SearchFilters,
	facetField: FacetField,
	q: string,
) {
	const result = await search(searchFilters, {
		facetQuery: { field: facetField, prefix: q },
		perPage: 0,
	});

	return {
		values: createFacetValueCounts(result.facets[facetField], searchFilters[facetField]),
	};
}

export async function downloadCollection(
	searchFilters: SearchFilters,
	count: number,
): Promise<Array<Person>> {
	if (isDownloadUnsupported(count)) {
		const format = await getFormatter();
		const t = await getTranslations("SearchPersonsPage");

		throw new UnsupportedError(
			t("download-too-big", { count: format.number(maxDownloadPages * perPageDownloadLimit) }),
		);
	}

	/**
	 * Fetch all pages of search results in a single multi-search request, because typesense export
	 * does not support `q`, only `filter_by`.
	 *
	 * The max number of allowed search requests is set by `limit_multi_searches`, which defaults to 50.
	 *
	 * @see https://github.com/typesense/typesense/issues/485
	 * @see https://typesense.org/docs/latest/api/federated-multi-search.html#multi-search-parameters
	 */
	const pages = Math.ceil(count / perPageDownloadLimit);

	const results = await client.multiSearch(
		range(1, pages).map((page) => {
			return defineSearch(personsCollection, {
				q: searchFilters.q || "*",
				queryBy: queryFields,
				filterBy: (f) => {
					return f.and(
						createDateRangeFilter(f, searchFilters),
						getFacetFilter(personsCollection, getFacets(searchFilters)),
					);
				},
				sortBy: [{ field: searchFilters.sort, order: searchFilters["sort-direction"] }],
				page,
				perPage: perPageDownloadLimit,
			});
		}),
	);

	return results.flatMap((result) => {
		return result.hits.map((hit) => {
			return hit.document;
		});
	});
}
