import { createTypesenseSearchClient } from "@acdh-oeaw/typesense-lib";

import { env } from "#/config/env.config.ts";

export const clientOptions = {
	apiKey: env.NEXT_PUBLIC_TYPESENSE_SEARCH_API_KEY,
	url: `${env.NEXT_PUBLIC_TYPESENSE_PROTOCOL}://${env.NEXT_PUBLIC_TYPESENSE_HOST}:${String(env.NEXT_PUBLIC_TYPESENSE_PORT)}`,
};

export const client = createTypesenseSearchClient(clientOptions);
