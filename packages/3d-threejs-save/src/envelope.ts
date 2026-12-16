import { Ajv2020, type ValidateFunction } from 'ajv/dist/2020.js';
import formatsModule, { type FormatsPlugin } from 'ajv-formats';
import { saveSchema } from './saveSchema.js';

/** The version of the save envelope this package writes (`schemaVersion` of 3d-save-schema). */
export const SAVE_SCHEMA_VERSION = 1;

/** Game-owned data. Always an object; this package never looks inside it. */
export type SavePayload = Record<string, unknown>;

/**
 * The envelope around one save slot, as `3d-save-schema` describes it. Fields this package does not know are kept
 * when a save is read.
 */
export interface SaveEnvelope<TPayload extends object = SavePayload> {
	schemaVersion: number;
	gameId: string;
	slotId: string;
	/** UTC time of writing, ISO 8601. */
	savedAt: string;
	payloadVersion: number;
	payload: TPayload;
	[unknown: string]: unknown;
}

export type SaveValidation = { valid: true } | { valid: false; errors: string[] };

// ajv-formats is CommonJS with `module.exports = plugin`: Node gives the plugin as the default import, while the
// types (and some bundlers) wrap it as `{ default: plugin }`. Accept both.
const addFormats: FormatsPlugin =
	typeof formatsModule === 'function'
		? (formatsModule as FormatsPlugin)
		: (formatsModule as unknown as { default: FormatsPlugin }).default;

let validator: ValidateFunction | undefined;

const getValidator = (): ValidateFunction => {
	if (!validator) {
		const ajv = new Ajv2020({ allErrors: true, strict: true });

		addFormats(ajv);
		validator = ajv.compile(saveSchema);
	}

	return validator;
};

/**
 * Checks a value against the bundled `save.schema.json` (JSON Schema 2020-12, Ajv). Strict: an unknown envelope
 * field is an error here, while {@link SaveStore.load} keeps unknown fields instead of refusing the save.
 */
export const validateSave = (value: unknown): SaveValidation => {
	const check = getValidator();

	if (check(value)) return { valid: true };

	return {
		valid: false,
		errors: (check.errors ?? []).map(
			error => `${error.instancePath || '/'} ${error.message ?? 'is invalid'}`,
		),
	};
};

/** The game id pattern of the schema: lowercase letters, digits and dashes, starting with a letter or digit. */
export const isValidGameId = (gameId: unknown): gameId is string =>
	typeof gameId === 'string' && gameId.length <= 64 && /^[a-z0-9][a-z0-9-]*$/.test(gameId);

/**
 * A slot name that can never leave its key namespace: letters, digits, `.`, `_` and `-`, starting with a letter or
 * digit, at most 64 characters, no `..`. Same rule as the Unity package, which needs it for file names.
 */
export const isValidSlot = (slot: unknown): slot is string =>
	typeof slot === 'string' &&
	slot.length <= 64 &&
	!slot.includes('..') &&
	/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(slot);

/** An object that JSON can hold as a payload: not null, not an array. */
export const isPayload = (value: unknown): value is SavePayload =>
	typeof value === 'object' && value !== null && !Array.isArray(value);
