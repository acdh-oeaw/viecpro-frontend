import { type DocumentOf, defineCollection } from "@acdh-oeaw/typesense-lib";
import * as v from "valibot";

import { env } from "#/config/env.config.ts";

/**
 * The collections are created by an external ingest script, so the `fields` below must match the
 * fields in that schema, they are not used to create collections.
 *
 * Documents in search results are validated, and fields which are not in the document schema are
 * removed. Fields are omitted or `null` when empty, so only fields which are always set are required.
 */

const prefix = env.NEXT_PUBLIC_TYPESENSE_COLLECTION_PREFIX;

const optionalString = v.nullish(v.string());

/** Unix timestamp in seconds. */
const timestamp = v.pipe(v.number(), v.integer());

/** The input is any string, so search params can be used as filters, and unknown values match nothing. */
const status = v.pipe(v.string(), v.picklist(["gelb", "grün", "rot"]));

const entity = v.object({
	id: v.number(),
	kind: v.picklist(["person", "place", "institution", "court", "event"]),
	name: v.string(),
});

const relationShort = v.object({
	startDate: v.nullish(v.number()),
	startDateWritten: optionalString,
	endDate: v.nullish(v.number()),
	endDateWritten: optionalString,
	relationType: optionalString,
});

const relation = v.object({ ...relationShort.entries, target: entity });

const relationWithOptionalTarget = v.object({
	...relationShort.entries,
	target: v.nullish(entity),
});

const reference = v.object({
	end_page: v.nullish(v.number()),
	folio: optionalString,
	id: v.number(),
	kind: v.string(),
	shortTitle: v.string(),
	start_page: v.nullish(v.number()),
	tag: v.string(),
	title: v.string(),
});

const allowance = v.object({
	payment: optionalString,
	source: optionalString,
	sum: optionalString,
	times: optionalString,
});

const relations = v.nullish(v.array(relation));
const relationsWithOptionalTarget = v.nullish(v.array(relationWithOptionalTarget));
const strings = v.nullish(v.array(v.string()));

const base = {
	id: v.string(),
	name: v.string(),
	startDate: timestamp,
	endDate: timestamp,
	startDateWritten: optionalString,
	endDateWritten: optionalString,
	status,
};

const details = {
	notes: optionalString,
	references: v.nullish(v.array(reference)),
	sameAs: strings,
};

const courtSchema = v.object({
	...base,
	kind: v.literal("court"),
	category: optionalString,
	owner: optionalString,
	ownerId: v.nullish(v.number()),
});

const institutionSchema = v.object({
	...base,
	kind: v.literal("institution"),
	category: optionalString,
	expandedName: optionalString,
	type: optionalString,
});

const personSchema = v.object({
	...base,
	kind: v.literal("person"),
	firstName: optionalString,
	functions: strings,
	gender: optionalString,
	institutions: strings,
});

const placeSchema = v.object({
	...base,
	kind: v.literal("place"),
	category: optionalString,
});

export const courtsCollection = defineCollection({
	name: `${prefix}court`,
	documentSchema: courtSchema,
	fields: {
		name: { sort: true },
		startDate: {},
		endDate: {},
		owner: { sort: true },
		category: { facet: true, sort: true },
		status: { facet: true, sort: true },
	},
});

export const institutionsCollection = defineCollection({
	name: `${prefix}institution`,
	documentSchema: institutionSchema,
	fields: {
		name: { sort: true },
		startDate: {},
		endDate: {},
		expandedName: { sort: true },
		category: { facet: true, sort: true },
		status: { facet: true, sort: true },
		type: { facet: true },
	},
});

export const personsCollection = defineCollection({
	name: `${prefix}person`,
	documentSchema: personSchema,
	fields: {
		name: { sort: true },
		firstName: { sort: true },
		startDate: {},
		endDate: {},
		functions: { facet: true },
		gender: { facet: true },
		institutions: { facet: true },
		status: { facet: true, sort: true },
	},
});

export const placesCollection = defineCollection({
	name: `${prefix}place`,
	documentSchema: placeSchema,
	fields: {
		name: { sort: true },
		startDate: {},
		endDate: {},
		category: { facet: true, sort: true },
		status: { facet: true, sort: true },
	},
});

/** Generic terms ("Oberbegriffe"), grouping several function terms. */
export const functionsCollection = defineCollection({
	name: `${prefix}FunctionalIndex`,
	documentSchema: v.object({
		id: v.string(),
		name: v.string(),
		fieldOfActivity: optionalString,
		definition: optionalString,
		source: optionalString,
		/** Ids of documents in `functionTermsCollection`. */
		functions: strings,
	}),
	fields: {
		name: { sort: true },
		fieldOfActivity: { facet: true },
		functions: {},
	},
});

/** Function terms, as used in the `functions` facet of `personsCollection`. */
export const functionTermsCollection = defineCollection({
	name: `${prefix}FunctionalTerms`,
	documentSchema: v.object({
		id: v.string(),
		name: v.string(),
		synonyms: strings,
	}),
	fields: {
		name: {},
		synonyms: {},
	},
});

export const courtDetailsCollection = defineCollection({
	name: `${prefix}court_detail`,
	documentSchema: v.object({
		...courtSchema.entries,
		...details,
		alternativeNames: strings,
		expandedName: optionalString,
		hierarchy: relations,
		locations: relations,
		personnel: relations,
	}),
	fields: {},
});

export const institutionDetailsCollection = defineCollection({
	name: `${prefix}institution_detail`,
	documentSchema: v.object({
		...institutionSchema.entries,
		...details,
		alternativeNames: strings,
		hierarchy: relations,
		locations: relations,
		personnel: relations,
	}),
	fields: {},
});

export const personDetailsCollection = defineCollection({
	name: `${prefix}person_detail`,
	documentSchema: v.object({
		...personSchema.entries,
		...details,
		academicTitles: relationsWithOptionalTarget,
		allowances: v.nullish(v.array(allowance)),
		alternativeBirthDates: strings,
		alternativeDeathDates: strings,
		alternativeFirstNames: strings,
		alternativeLastNames: strings,
		causeOfDeath: optionalString,
		confession: optionalString,
		courtFunctions: relations,
		duplicates: relations,
		firstMarriage: optionalString,
		hadCourts: relations,
		honoraryTitles: relationsWithOptionalTarget,
		marriagesAndFamilyRelations: relations,
		marriedNames: relationsWithOptionalTarget,
		nonCourtFunctions: relationsWithOptionalTarget,
		otherRelationsCourt: relationsWithOptionalTarget,
		personRelationsCourt: relations,
		placeOfBirth: v.nullish(entity),
		placeOfDeath: v.nullish(entity),
		relatedPlaces: relations,
		relationsToChurchAndOrders: relationsWithOptionalTarget,
	}),
	fields: {},
});

export const placeDetailsCollection = defineCollection({
	name: `${prefix}place_detail`,
	documentSchema: v.object({
		...placeSchema.entries,
		...details,
		alternativeNames: strings,
		institutionRelations: relations,
		latitude: v.nullish(v.number()),
		longitude: v.nullish(v.number()),
		personRelations: relations,
		placeRelations: relations,
	}),
	fields: {},
});

export type Court = DocumentOf<typeof courtsCollection>;
export type Institution = DocumentOf<typeof institutionsCollection>;
export type Person = DocumentOf<typeof personsCollection>;
export type Place = DocumentOf<typeof placesCollection>;
export type FunctionalIndexEntry = DocumentOf<typeof functionsCollection>;
export type FunctionalTerm = DocumentOf<typeof functionTermsCollection>;
