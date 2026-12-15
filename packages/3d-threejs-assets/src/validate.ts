import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormatsImport from 'ajv-formats';
import type { ErrorObject, ValidateFunction } from 'ajv';
import { assetSchemas } from './schemas.js';
import type { AssetLibraryData } from './types.js';

/** One problem found in a library document, with where it is. */
export interface AssetValidationIssue {
	/** JSON Pointer to the value, for example `/assets/2/source`. Empty for the root. */
	path: string;
	message: string;
	/** The Ajv keyword that failed (`required`, `pattern`, `additionalProperties`, ...). */
	keyword: string;
}

export interface AssetValidationResult {
	/** True when the document follows the schema exactly: no errors and no unknown fields. */
	valid: boolean;
	/** What makes the document unusable. */
	errors: AssetValidationIssue[];
	/** Unknown fields (the schema forbids them, this package keeps them): the document is still usable. */
	warnings: AssetValidationIssue[];
}

export type ParseAssetLibraryResult =
	| { ok: true; library: AssetLibraryData; warnings: AssetValidationIssue[] }
	| { ok: false; errors: AssetValidationIssue[] };

// ajv-formats is CommonJS: depending on the tool, the default import is the function or the module object.
type AddFormats = (ajv: Ajv2020) => unknown;
const addFormats = ((addFormatsImport as unknown as { default?: AddFormats }).default ??
	(addFormatsImport as unknown)) as AddFormats;

const libraryKey = 'asset-library.schema.json';

let compiled: ValidateFunction | undefined;

// One compiled validator for the process: compiling is the slow part. The schemas are added with their own `$id`s
// so that the `$ref`s between them resolve.
const getValidator = (): ValidateFunction => {
	if (compiled) return compiled;
	const ajv = new Ajv2020({ allErrors: true, strict: false });
	addFormats(ajv);
	for (const schema of assetSchemas) ajv.addSchema(schema);
	const validate = ajv.getSchema(libraryKey);
	if (!validate) throw new Error(`The bundled schema ${libraryKey} is missing.`);
	compiled = validate;
	return validate;
};

const toIssue = (error: ErrorObject): AssetValidationIssue => {
	const extra =
		error.keyword === 'additionalProperties' &&
		typeof error.params['additionalProperty'] === 'string'
			? ` "${error.params['additionalProperty']}"`
			: '';
	return {
		path: error.instancePath,
		message: `${error.message ?? 'is invalid'}${extra}`,
		keyword: error.keyword,
	};
};

/**
 * Checks a value against the bundled asset library schema (JSON Schema 2020-12). Never throws: a bad document gives
 * `valid: false` and the list of problems. Unknown fields are reported as `warnings`, not `errors`, because
 * documents written by newer tools must still load.
 */
export function validateAssetLibrary(data: unknown): AssetValidationResult {
	const validate = getValidator();
	const ok = validate(data);
	if (ok) return { valid: true, errors: [], warnings: [] };
	const errors: AssetValidationIssue[] = [];
	const warnings: AssetValidationIssue[] = [];
	for (const error of validate.errors ?? []) {
		(error.keyword === 'additionalProperties' ? warnings : errors).push(toIssue(error));
	}
	return { valid: false, errors, warnings };
}

/**
 * Reads a library from JSON text or from a value already parsed. Never throws: text that is not JSON, or a document
 * that breaks the schema, gives `{ ok: false, errors }`. A document with only unknown fields is accepted and the
 * fields stay in the returned object.
 */
export function parseAssetLibrary(input: unknown): ParseAssetLibraryResult {
	let data = input;
	if (typeof input === 'string') {
		try {
			data = JSON.parse(input.replace(/^﻿/, ''));
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			return {
				ok: false,
				errors: [{ path: '', message: `not valid JSON: ${message}`, keyword: 'json' }],
			};
		}
	}
	const result = validateAssetLibrary(data);
	if (result.errors.length > 0) return { ok: false, errors: result.errors };
	return { ok: true, library: data as AssetLibraryData, warnings: result.warnings };
}
