import { cache } from "react";

import { client } from "#/lib/typesense/client.ts";
import { courtDetailsCollection } from "#/lib/typesense/collections.ts";

/**
 * Returns `null` when no court with the given id exists.
 */
export const getCourt = cache(async function getCourt(id: string) {
	return client.collection(courtDetailsCollection).getDocument(id);
});
