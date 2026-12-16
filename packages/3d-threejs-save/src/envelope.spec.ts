import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { isPayload, isValidGameId, isValidSlot, saveSchema, validateSave } from './index.js';

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));
const readJson = (path: string): Record<string, unknown> =>
	JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
const lf = (text: string): string => text.replace(/\r\n/g, '\n');

const example = (): Record<string, unknown> =>
	readJson(here('../test-fixtures/hippodrome-default.json'));

describe('the bundled schema', () => {
	it('equals schemas/save.schema.json', () => {
		expect(saveSchema).toEqual(readJson(here('../schemas/save.schema.json')));
	});

	// The schema repository sits next to this repository in the workspace (3d/3d-save-schema). Elsewhere (CI) the
	// check is skipped; SAVE_SCHEMA_DIR points at another copy.
	const sibling = process.env['SAVE_SCHEMA_DIR'] ?? here('../../../../3d-save-schema');
	const siblingSchema = `${sibling}/save.schema.json`;

	it.skipIf(!existsSync(siblingSchema))('is identical to 3d-save-schema/save.schema.json', () => {
		expect(lf(readFileSync(here('../schemas/save.schema.json'), 'utf8'))).toBe(
			lf(readFileSync(siblingSchema, 'utf8')),
		);
	});

	it.skipIf(!existsSync(`${sibling}/examples/hippodrome-default.json`))(
		'has the same example as 3d-save-schema/examples',
		() => {
			expect(lf(readFileSync(here('../test-fixtures/hippodrome-default.json'), 'utf8'))).toBe(
				lf(readFileSync(`${sibling}/examples/hippodrome-default.json`, 'utf8')),
			);
		},
	);
});

describe('validateSave', () => {
	it('accepts the example of the schema repository', () => {
		expect(validateSave(example())).toEqual({ valid: true });
	});

	it.each([
		['not an object', 'text'],
		[
			'a missing field',
			(() => {
				const value = example();
				delete value['slotId'];
				return value;
			})(),
		],
		['a wrong schemaVersion', { ...example(), schemaVersion: 2 }],
		['a bad game id', { ...example(), gameId: 'Hippodrome' }],
		['an empty slot', { ...example(), slotId: '' }],
		['a bad date', { ...example(), savedAt: 'yesterday' }],
		['a payload version of 0', { ...example(), payloadVersion: 0 }],
		['an array payload', { ...example(), payload: [] }],
		['an unknown field (the schema is strict)', { ...example(), extra: 1 }],
	])('refuses %s', (_name, value) => {
		const result = validateSave(value);

		expect(result.valid).toBe(false);
		expect(result.valid === false && result.errors.length).toBeGreaterThan(0);
	});
});

describe('ids', () => {
	it('checks game ids like the schema', () => {
		expect(isValidGameId('hippodrome')).toBe(true);
		expect(isValidGameId('a-1')).toBe(true);
		for (const bad of ['', 'Hippo', '-a', 'a_b', 'a/b', 'x'.repeat(65), 1, undefined])
			expect(isValidGameId(bad)).toBe(false);
	});

	it('refuses slots that could leave the key namespace', () => {
		for (const good of ['default', 'slot-1', 'auto_save', 'a.b', 'Slot2'])
			expect(isValidSlot(good)).toBe(true);
		for (const bad of [
			'',
			'../x',
			'a/b',
			'a\\b',
			'..',
			'a..b',
			'.hidden',
			'-x',
			' a',
			'a b',
			'é',
			'x'.repeat(65),
			3,
			null,
		])
			expect(isValidSlot(bad)).toBe(false);
	});

	it('knows a payload object', () => {
		expect(isPayload({})).toBe(true);
		for (const bad of [null, [], 'x', 1, undefined]) expect(isPayload(bad)).toBe(false);
	});
});
