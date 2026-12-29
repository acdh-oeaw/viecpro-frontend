import { cache } from "react";

import { client } from "#/lib/typesense/client.ts";
import { institutionDetailsCollection } from "#/lib/typesense/collections.ts";

/**
 * Returns `null` when no institution with the given id exists.
 */
export const getInstitution = cache(async function getInstitution(id: string) {
	return client.collection(institutionDetailsCollection).getDocument(id);
});
