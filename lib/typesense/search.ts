import type { Condition, FacetCount, Filter } from "@acdh-oeaw/typesense-lib";
import * as v from "valibot";

import { emptyDate, limit } from "#/config/search.config.ts";
import { ensureArray } from "#/lib/ensure-array.ts";
import { convertYearToTimestamp } from "#/lib/timestamp.ts";

export interface FacetValueCount {
	count: number;
	isSelected: boolean;
	value: string;
}

export interface SearchResults<TDocument extends object, TFacetField extends string> {
	/** Total number of matching documents. */
	count: number;
	/** Total number of pages. */
	pages: number;
	/** Current page. */
	page: number;
	/** Current page of matching documents. */
	hits: Array<{ document: TDocument }>;
	/** Facet counts. */
	facets: Record<TFacetField, Array<FacetValueCount>>;
}

/** Selected facet values in search params. Typesense cannot filter by values which contain backticks. */
export const FacetValuesSchema = v.fallback(
	v.pipe(
		v.unknown(),
		v.transform(ensureArray),
		v.array(v.string()),
		v.filterItems((value) => {
			return !value.includes("`");
		}),
	),
	[],
);

export const StatusFacetValuesSchema = v.fallback(
	v.pipe(v.unknown(), v.transform(ensureArray), v.array(v.picklist(["gelb", "grün", "rot"]))),
	[],
);

interface DateRangeFilters {
	"start-date": number;
	"end-date": number;
	"empty-date": "include" | "omit";
}

/** The parts of the filter builder which are the same for all collections with date fields. */
interface DateFilterBuilder {
	and: (...conditions: ReadonlyArray<Condition>) => Filter | null;
	or: (...conditions: ReadonlyArray<Condition>) => Filter | null;
	range: (field: "startDate" | "endDate", range: { gte: number; lte: number }) => Filter;
}

export function createDateRangeFilter(
	f: DateFilterBuilder,
	searchFilters: DateRangeFilters,
): Filter | null {
	const gte = convertYearToTimestamp(searchFilters["start-date"]);
	const lte = convertYearToTimestamp(searchFilters["end-date"]);
	const isEmptyDateIncluded = searchFilters["empty-date"] === "include";

	return f.and(
		...(["startDate", "endDate"] as const).map((field) => {
			return f.or(
				f.range(field, { gte, lte }),
				isEmptyDateIncluded && f.range(field, { gte: emptyDate, lte: emptyDate }),
			);
		}),
	);
}

export function createFacetValueCounts(
	counts: ReadonlyArray<FacetCount>,
	selected: ReadonlyArray<string>,
): Array<FacetValueCount> {
	const selectedValues = new Set(selected);

	return counts.map(({ count, value }) => {
		return { count, isSelected: selectedValues.has(value), value };
	});
}

function compareFacetValueCounts(a: FacetValueCount, z: FacetValueCount): number {
	if (a.isSelected !== z.isSelected) {
		return a.isSelected ? -1 : 1;
	}
	if (a.count !== z.count) {
		return z.count - a.count;
	}
	return a.value.localeCompare(z.value);
}

export function createSearchResults<TDocument extends object, TFacetField extends string>(
	result: {
		found: number;
		hits: ReadonlyArray<{ document: TDocument }>;
		facets: Record<TFacetField, Array<FacetCount>>;
	},
	searchFilters: { page: number } & Record<NoInfer<TFacetField>, ReadonlyArray<string>>,
): SearchResults<TDocument, TFacetField> {
	const facets = {} as Record<TFacetField, Array<FacetValueCount>>;

	for (const field of Object.keys(result.facets) as Array<TFacetField>) {
		facets[field] = createFacetValueCounts(result.facets[field], searchFilters[field]).toSorted(
			compareFacetValueCounts,
		);
	}

	return {
		count: result.found,
		pages: Math.ceil(result.found / limit),
		page: searchFilters.page,
		hits: result.hits.map(({ document }) => {
			return { document };
		}),
		facets,
	};
}
