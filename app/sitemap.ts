import { glob } from "node:fs/promises";
import { join } from "node:path";

import { createUrl } from "@acdh-oeaw/lib";
import { createTypesenseIndexClient } from "@acdh-oeaw/typesense-lib";
import type { MetadataRoute } from "next";

import { env } from "#/config/env.config.ts";
import { clientOptions } from "#/lib/typesense/client.ts";
import {
	courtsCollection,
	functionsCollection,
	institutionsCollection,
	personsCollection,
	placesCollection,
} from "#/lib/typesense/collections.ts";

const baseUrl = env.NEXT_PUBLIC_APP_BASE_URL;

/**
 * Google supports up to 50.000 entries per sitemap file. Apps which need more than that can use
 * `generateSitemaps` to generate multiple sitemap files.
 *
 * @see https://nextjs.org/docs/app/api-reference/file-conventions/metadata/sitemap#generating-a-sitemap-using-code-js-ts
 * @see https://nextjs.org/docs/app/api-reference/functions/generate-sitemaps
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
	const routes: Array<string> = [];

	files: for await (const path of glob("**/page.tsx", {
		cwd: join(process.cwd(), "app", "(app)"),
	})) {
		const route = path.slice(0, -"/page.tsx".length);

		if (route === "[...notfound]") {
			continue;
		}

		const segments = [];

		for (const segment of route.split("/")) {
			/** Dynamic routes. */
			if (segment.startsWith("[") && segment.endsWith("]")) {
				continue files;
			}

			/** Route groups. */
			if (segment.startsWith("(") && segment.endsWith(")")) {
				continue;
			}

			segments.push(segment);
		}

		routes.push(segments.join("/"));
	}

	/** Only the index client supports exporting documents. */
	const client = createTypesenseIndexClient(clientOptions);

	const documentRoutes = await Promise.all(
		(
			[
				["courts", courtsCollection],
				["institutions", institutionsCollection],
				["persons", personsCollection],
				["places", placesCollection],
				["functions", functionsCollection],
			] as const
		).map(async ([pathname, collection]) => {
			const documentRoutes: Array<string> = [];

			for await (const { id } of client.collection(collection).export({ includeFields: ["id"] })) {
				documentRoutes.push(`/${pathname}/${id}`);
			}

			return documentRoutes;
		}),
	);

	routes.push(...documentRoutes.flat());

	const entries = routes.map((pathname) => {
		return {
			url: String(createUrl({ baseUrl, pathname })),
			/**
			 * Only add `lastmod` when the publication date is actually known.
			 * Don't use the build date instead.
			 */
			// lastModified: new Date(),
		};
	});

	return entries;
}
