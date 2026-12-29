import { cache } from "react";

import { client } from "#/lib/typesense/client.ts";
import { placeDetailsCollection } from "#/lib/typesense/collections.ts";

/**
 * Returns `null` when no place with the given id exists.
 */
export const getPlace = cache(async function getPlace(id: string) {
	return client.collection(placeDetailsCollection).getDocument(id);
});
