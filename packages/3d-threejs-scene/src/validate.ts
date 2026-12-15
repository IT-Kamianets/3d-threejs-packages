import Ajv2020Module from 'ajv/dist/2020.js';
import addFormatsModule from 'ajv-formats';
import { engineLog } from '@wawjs/3d-threejs-core';
import type { SceneDocument } from './model.js';
import { sceneSchemaFiles, sceneSchemaId } from './schema-data.js';
import {
	SCHEMA_VERSION,
	SUPPORTED_SCHEMA_VERSIONS,
	schemaMajor,
	schemaVersionProblem,
} from './versions.js';

// Ajv and ajv-formats are CommonJS: under NodeNext the default import is the module object in Node and the class
// in bundlers, so take `.default` when it is there.
const interop = <T>(module: unknown): T =>
	((module as { default?: unknown }).default ?? module) as T;

type ValidateFunction = import('ajv/dist/2020.js').ValidateFunction;
type ErrorObject = import('ajv/dist/2020.js').ErrorObject;

/** One schema violation, or one note about the document. */
export interface SceneIssue {
	/** JSON Pointer to the place in the document (`/objects/3/transform`); empty for the root. */
	path: string;
	message: string;
	/** The JSON Schema keyword that failed (`required`, `enum`), when the issue comes from the schema. */
	keyword?: string;
}

export type ValidationResult = { valid: true } | { valid: false; errors: SceneIssue[] };

let validator: ValidateFunction | undefined;

const getValidator = (): ValidateFunction => {
	if (validator) return validator;

	const Ajv = interop<typeof import('ajv/dist/2020.js').default>(Ajv2020Module);
	const addFormats = interop<typeof import('ajv-formats').default>(addFormatsModule);
	const ajv = new Ajv({ allErrors: true, allowUnionTypes: true, logger: false });

	addFormats(ajv);

	for (const schema of sceneSchemaFiles) ajv.addSchema(schema);

	const compiled = ajv.getSchema(sceneSchemaId);

	if (!compiled) throw new Error(`The bundled schema ${sceneSchemaId} did not compile.`);

	return (validator = compiled);
};

const toIssue = (error: ErrorObject): SceneIssue => {
	const extra =
		error.keyword === 'additionalProperties'
			? ` "${String((error.params as { additionalProperty?: unknown }).additionalProperty)}"`
			: '';

	return {
		path: error.instancePath,
		message: `${error.message ?? 'is invalid'}${extra}`,
		keyword: error.keyword,
	};
};

/**
 * Checks a value against the bundled `3d-scene-schema` (JSON Schema 2020-12). Never throws for bad data: the
 * result lists every violation. A document with fields the schema does not know (a newer minor, a tool's own
 * fields) is not valid here, though {@link parseScene} still reads it and keeps those fields.
 */
export const validateScene = (data: unknown): ValidationResult => {
	const validate = getValidator();

	if (validate(data)) return { valid: true };

	return { valid: false, errors: (validate.errors ?? []).map(toIssue) };
};

/** Why a document was not read. */
export type SceneParseFailure = 'invalid-json' | 'not-an-object' | 'unsupported-version';

export type SceneParseResult =
	| {
			ok: true;
			scene: SceneDocument;
			/** True when the document conforms to the bundled schema exactly. */
			valid: boolean;
			/** The schema violations when `valid` is false. The document is still usable. */
			issues: SceneIssue[];
			/** Notes about the version (missing, a newer minor). */
			warnings: string[];
	  }
	| { ok: false; reason: SceneParseFailure; message: string; issues: SceneIssue[] };

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Reads a scene document from JSON text or from a value already parsed. Like the Unity `SceneLoader.Load` it is
 * tolerant and never throws: a document that does not match the schema exactly is still returned (`valid: false`
 * with the `issues`) so a game can load what it understands, and unknown fields stay in it. It refuses only
 * what cannot be read at all: text that is not JSON, a value that is not an object, or a newer schema major
 * (`unsupported-version`, since its meaning may differ).
 */
export const parseScene = (input: unknown): SceneParseResult => {
	let value = input;

	if (typeof input === 'string') {
		try {
			value = JSON.parse(input);
		} catch (error) {
			return {
				ok: false,
				reason: 'invalid-json',
				message: `The scene is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
				issues: [],
			};
		}
	}

	if (!isRecord(value)) {
		return {
			ok: false,
			reason: 'not-an-object',
			message: 'A scene document is a JSON object.',
			issues: [],
		};
	}

	const warnings: string[] = [];
	const version = value['schemaVersion'];
	const problem = schemaVersionProblem(version);

	if (schemaMajor(version) > schemaMajor(SCHEMA_VERSION)) {
		return {
			ok: false,
			reason: 'unsupported-version',
			message: `The scene was not read: ${problem}.`,
			issues: [],
		};
	}

	if (problem !== null) {
		warnings.push(`The scene is read as schema ${SCHEMA_VERSION}: ${problem}.`);
	} else if (!SUPPORTED_SCHEMA_VERSIONS.includes(version as string)) {
		warnings.push(
			`The scene uses schema ${String(version)}, newer than ${SCHEMA_VERSION}: fields this version does not know are kept.`,
		);
	}

	const result = validateScene(value);

	if (warnings.length) engineLog.warning('Scene', warnings.join(' '));

	return {
		ok: true,
		scene: value as SceneDocument,
		valid: result.valid,
		issues: result.valid ? [] : result.errors,
		warnings,
	};
};
