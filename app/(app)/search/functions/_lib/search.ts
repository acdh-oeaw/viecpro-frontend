import { range } from "@acdh-oeaw/lib";
import { type FacetQuery, defineSearch } from "@acdh-oeaw/typesense-lib";
import * as v from "valibot";

import { limit, maxFacetValues } from "#/config/search.config.ts";
import { client } from "#/lib/typesense/client.ts";
import {
	type FunctionalIndexEntry,
	type FunctionalTerm,
	functionTermsCollection,
	functionsCollection,
} from "#/lib/typesense/collections.ts";
import {
	type SearchResults as BaseSearchResults,
	FacetValuesSchema,
	createFacetValueCounts,
	createSearchResults,
} from "#/lib/typesense/search.ts";

export interface FunctionalIndexSearchResult extends Pick<
	FunctionalIndexEntry,
	"id" | "name" | "fieldOfActivity"
> {
	kind: "function";
	terms: Array<FunctionalTerm>;
}

export const SearchFiltersSchema = v.object({
	page: v.fallback(
		v.pipe(v.string(), v.transform(Number), v.number(), v.integer(), v.minValue(1)),
		1,
	),

	sort: v.fallback(v.picklist(functionsCollection.sortFields), "name"),
	"sort-direction": v.fallback(v.picklist(["asc", "desc"]), "asc"),

	q: v.fallback(v.pipe(v.string()), ""),

	fieldOfActivity: FacetValuesSchema,
});

export type SearchFilters = v.InferOutput<typeof SearchFiltersSchema>;
export type SortField = SearchFilters["sort"];
export type FacetField = (typeof functionsCollection.facetFields)[number];

export interface SearchResults extends BaseSearchResults<FunctionalIndexSearchResult, FacetField> {
	/** Ids of function terms which matched the text query. */
	matchedTermIds: Array<string>;
}

export function getSearchFilters(searchParams: SearchParams): SearchFilters {
	return v.parse(SearchFiltersSchema, searchParams);
}

/** Maximum number of documents typesense returns per page. */
const maxPerPage = 250;

interface IdSearchResult {
	found: number;
	hits: Array<{ document: { id: string } }>;
}

/**
 * Collects the ids of all matching documents across all result pages.
 */
async function getMatchingIds(
	searchPages: (pages: Array<number>) => Promise<Array<IdSearchResult>>,
): Promise<Array<string>> {
	const results = await searchPages([1]);
	const pages = Math.ceil(results[0]!.found / maxPerPage);

	if (pages > 1) {
		results.push(...(await searchPages(range(2, pages))));
	}

	return results.flatMap((result) => {
		return result.hits.map((hit) => {
			return hit.document.id;
		});
	});
}

/**
 * Typesense cannot combine a full-text query on the generic term with a full-text query on the
 * referenced function terms. We therefore resolve the text query to document ids first, and
 * then filter the generic terms by "name matches, or any of its function terms matches".
 *
 * Returns `null` without a text query.
 */
async function getTextMatches(searchFilters: SearchFilters) {
	const q = searchFilters.q.trim();

	if (q === "") {
		return null;
	}

	const [functionIds, termIds] = await Promise.all([
		getMatchingIds((pages) => {
			return client.multiSearch(
				pages.map((page) => {
					return defineSearch(functionsCollection, {
						q,
						queryBy: ["name"],
						includeFields: ["id"],
						page,
						perPage: maxPerPage,
					});
				}),
			);
		}),
		getMatchingIds((pages) => {
			return client.multiSearch(
				pages.map((page) => {
					return defineSearch(functionTermsCollection, {
						q,
						queryBy: ["name", "synonyms"],
						includeFields: ["id"],
						page,
						perPage: maxPerPage,
					});
				}),
			);
		}),
	]);

	return { functionIds, termIds };
}

type TextMatches = Awaited<ReturnType<typeof getTextMatches>>;

function search(
	searchFilters: SearchFilters,
	matches: TextMatches,
	options: { facetQuery?: FacetQuery<FacetField>; page?: number; perPage: number },
) {
	return client.collection(functionsCollection).facetedSearch({
		q: "*",
		queryBy: ["name"],
		filterBy: (f) => {
			if (matches == null) {
				return null;
			}

			const { functionIds, termIds } = matches;

			return (
				f.or(
					functionIds.length > 0 && f.in("id", functionIds),
					termIds.length > 0 && f.in("functions", termIds),
				) ??
				/** Nothing matches: use a filter which matches no documents. */
				f.eq("id", "-1")
			);
		},
		facets: {
			fieldOfActivity: { mode: "or", selected: searchFilters.fieldOfActivity },
		},
		includeFields: ["name", "fieldOfActivity", "functions"],
		maxFacetValues,
		sortBy: [{ field: searchFilters.sort, order: searchFilters["sort-direction"] }],
		...options,
	});
}

/**
 * Function terms by id. This is a separate request, because the client does not support joins.
 */
export async function getFunctionTerms(
	ids: Iterable<string>,
): Promise<Map<FunctionalTerm["id"], FunctionalTerm>> {
	const uniqueIds = Array.from(new Set(ids));

	if (uniqueIds.length === 0) {
		return new Map();
	}

	const results = await client.multiSearch(
		range(1, Math.ceil(uniqueIds.length / maxPerPage)).map((page) => {
			const ids = uniqueIds.slice((page - 1) * maxPerPage, page * maxPerPage);

			return defineSearch(functionTermsCollection, {
				q: "*",
				queryBy: [],
				filterBy: (f) => {
					return f.in("id", ids);
				},
				perPage: maxPerPage,
			});
		}),
	);

	return new Map(
		results.flatMap((result) => {
			return result.hits.map((hit) => {
				return [hit.document.id, hit.document] as const;
			});
		}),
	);
}

/** The function terms of a generic term, in alphabetical order. */
export function pickFunctionTerms(
	ids: FunctionalIndexEntry["functions"],
	terms: Map<FunctionalTerm["id"], FunctionalTerm>,
): Array<FunctionalTerm> {
	return (ids ?? [])
		.flatMap((id) => {
			return terms.get(id) ?? [];
		})
		.toSorted((a, z) => {
			return a.name.localeCompare(z.name);
		});
}

export async function getSearchResults(searchFilters: SearchFilters): Promise<SearchResults> {
	const matches = await getTextMatches(searchFilters);
	const result = await search(searchFilters, matches, {
		page: searchFilters.page,
		perPage: limit,
	});

	const terms = await getFunctionTerms(
		result.hits.flatMap((hit) => {
			return hit.document.functions ?? [];
		}),
	);

	const hits = result.hits.map((hit) => {
		const { functions, ...entry } = hit.document;

		return {
			document: { ...entry, kind: "function" as const, terms: pickFunctionTerms(functions, terms) },
		};
	});

	return {
		...createSearchResults({ ...result, hits }, searchFilters),
		matchedTermIds: matches?.termIds ?? [],
	};
}

export async function getSearchFacetValues(
	searchFilters: SearchFilters,
	facetField: FacetField,
	q: string,
) {
	const result = await search(searchFilters, await getTextMatches(searchFilters), {
		facetQuery: { field: facetField, prefix: q },
		perPage: 0,
	});

	return {
		values: createFacetValueCounts(result.facets[facetField], searchFilters[facetField]),
	};
}

/** Number of function terms, and how many of them are assigned to a generic term. */
export async function getTermStatistics(): Promise<{ total: number; assigned: number }> {
	const [all, assigned] = await client.multiSearch([
		defineSearch(functionTermsCollection, { q: "*", queryBy: [], perPage: 0 }),
		defineSearch(functionTermsCollection, {
			q: "*",
			queryBy: [],
			filterBy: (f) => {
				return f.raw(`$${functionsCollection.name}(id:*)`);
			},
			perPage: 0,
		}),
	]);

	return { total: all.found, assigned: assigned.found };
}
