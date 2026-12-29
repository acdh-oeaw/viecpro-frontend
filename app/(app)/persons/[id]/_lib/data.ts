import { cache } from "react";

import { client } from "#/lib/typesense/client.ts";
import { personDetailsCollection } from "#/lib/typesense/collections.ts";

/**
 * Returns `null` when no person with the given id exists.
 */
export const getPerson = cache(async function getPerson(id: string) {
	return client.collection(personDetailsCollection).getDocument(id);
});
