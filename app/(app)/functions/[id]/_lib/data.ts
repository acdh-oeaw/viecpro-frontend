import { cache } from "react";

import { getFunctionTerms, pickFunctionTerms } from "#/app/(app)/search/functions/_lib/search.ts";
import { client } from "#/lib/typesense/client.ts";
import {
	type FunctionalIndexEntry,
	type FunctionalTerm,
	functionsCollection,
	personsCollection,
} from "#/lib/typesense/collections.ts";

export interface FunctionalIndexEntryDetails extends Omit<FunctionalIndexEntry, "functions"> {
	terms: Array<FunctionalTerm & { personCount: number }>;
	/** Number of persons with at least one of the function terms. */
	personCount: number;
}

/**
 * Returns `null` when no generic term with the given id exists.
 */
export const getFunction = cache(async function getFunction(
	id: string,
): Promise<FunctionalIndexEntryDetails | null> {
	const document = await client.collection(functionsCollection).getDocument(id);

	if (document == null) {
		return null;
	}

	const { functions, ...entry } = document;
	const terms = pickFunctionTerms(functions, await getFunctionTerms(functions ?? []));

	const personCounts = await getPersonCounts(
		terms.map((term) => {
			return term.name;
		}),
	);

	return {
		...entry,
		personCount: personCounts.total,
		terms: terms.map((term) => {
			return Object.assign({}, term, { personCount: personCounts.byTerm.get(term.name) ?? 0 });
		}),
	};
});

/**
 * Function term names are the values of the `functions` facet in the person collection.
 */
async function getPersonCounts(names: Array<string>) {
	if (names.length === 0) {
		return { total: 0, byTerm: new Map<string, number>() };
	}

	const result = await client.collection(personsCollection).search({
		q: "*",
		queryBy: [],
		filterBy: (f) => {
			return f.in("functions", names);
		},
		facetBy: ["functions"],
		/**
		 * Persons usually have more than one function, so we need enough facet values to
		 * include all of the requested ones.
		 */
		maxFacetValues: 10_000,
		perPage: 0,
	});

	return {
		total: result.found,
		byTerm: new Map(
			result.facets.functions.map(({ count, value }) => {
				return [value, count] as const;
			}),
		),
	};
}
