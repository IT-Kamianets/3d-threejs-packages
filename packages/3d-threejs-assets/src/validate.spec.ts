import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { assetSchemas } from './schemas.js';
import { parseAssetLibrary, validateAssetLibrary } from './validate.js';

const packageDir = new URL('../', import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, packageDir), 'utf8');
const readJson = (path: string): Record<string, any> => JSON.parse(read(path)); // eslint-disable-line

const schemaFiles = ['common.schema.json', 'asset.schema.json', 'asset-library.schema.json'];

// Sibling repository of the schema: 3d/3d-asset-schema next to 3d/3d-threejs-packages. Absent in CI.
const siblingDir = new URL('../../../../3d-asset-schema/', import.meta.url);
const sibling = existsSync(fileURLToPath(siblingDir));
const lf = (text: string): string => text.replace(/\r\n/g, '\n');

describe('bundled schemas', () => {
	it('src/schemas.ts is generated from schemas/*.json (run `npm run schemas`)', () => {
		expect(assetSchemas).toEqual(schemaFiles.map(file => readJson(`schemas/${file}`)));
	});

	it('keep the $ids that the $refs use', () => {
		expect(assetSchemas.map(schema => schema['$id'])).toEqual(schemaFiles);
	});

	it.skipIf(!sibling)(
		'are identical to the schemas of 3d-asset-schema (line endings aside)',
		() => {
			for (const file of schemaFiles) {
				const original = readFileSync(new URL(`schema/v1/${file}`, siblingDir), 'utf8');
				expect(lf(read(`schemas/${file}`)), file).toBe(lf(original));
			}
		},
	);

	it.skipIf(!sibling)('test-fixtures hold every example of 3d-asset-schema', () => {
		for (const file of readdirSync(new URL('examples/', siblingDir)).filter(name =>
			name.endsWith('.json'),
		)) {
			const original = readFileSync(new URL(`examples/${file}`, siblingDir), 'utf8');
			expect(lf(read(`test-fixtures/${file}`)), file).toBe(lf(original));
		}
		for (const file of readdirSync(new URL('examples/files/', siblingDir))) {
			const original = readFileSync(new URL(`examples/files/${file}`, siblingDir));
			const copy = readFileSync(new URL(`test-fixtures/files/${file}`, packageDir));
			expect(copy.equals(original), file).toBe(true);
		}
	});
});

describe('the examples of 3d-asset-schema', () => {
	const examples = readdirSync(new URL('test-fixtures/', packageDir)).filter(name =>
		name.endsWith('.json'),
	);

	it('are there', () => {
		expect(examples).toContain('props.library.example.json');
	});

	it.each(examples)('%s is valid', name => {
		const result = validateAssetLibrary(readJson(`test-fixtures/${name}`));
		expect(result).toEqual({ valid: true, errors: [], warnings: [] });
		expect(parseAssetLibrary(read(`test-fixtures/${name}`)).ok).toBe(true);
	});
});

describe('validateAssetLibrary', () => {
	const library = (assets: unknown[]): unknown => ({
		schemaVersion: '1.0.0',
		libraryId: 'x',
		units: 'meters',
		assets,
	});

	it.each([
		[
			'an id with spaces',
			{ id: 'has space', kind: 'texture', source: { uri: 'a.png', format: 'png' } },
		],
		[
			'an uppercase id',
			{ id: 'Props/Crate', kind: 'texture', source: { uri: 'a.png', format: 'png' } },
		],
		['a material without values', { id: 'm', kind: 'material' }],
		['a texture without a source', { id: 't', kind: 'texture' }],
		['a sound without a source', { id: 's', kind: 'audio' }],
		['a model with neither source nor placeholder', { id: 'mo', kind: 'model' }],
		['an unknown kind', { id: 'k', kind: 'light' }],
		[
			'an unknown format',
			{ id: 'f', kind: 'texture', source: { uri: 'a.bmp', format: 'bmp' } },
		],
		[
			'a color above 1',
			{ id: 'c', kind: 'material', material: { baseColor: { r: 2, g: 0, b: 0 } } },
		],
	])('rejects %s', (_name, asset) => {
		const result = validateAssetLibrary(library([asset]));
		expect(result.valid).toBe(false);
		expect(result.errors.length).toBeGreaterThan(0);
		expect(parseAssetLibrary(library([asset])).ok).toBe(false);
	});

	it('reports where the problem is', () => {
		const result = validateAssetLibrary(
			library([
				{ id: 'ok', kind: 'model', placeholder: { shape: 'box' } },
				{ id: 'T', kind: 'audio' },
			]),
		);
		expect(result.errors.some(error => error.path.startsWith('/assets/1'))).toBe(true);
	});

	it('gives a result, not an exception, for anything', () => {
		for (const value of [
			undefined,
			null,
			5,
			'text',
			[],
			{},
			{ assets: 3 },
			library([null, 4, 'x']),
		]) {
			expect(() => validateAssetLibrary(value)).not.toThrow();
			expect(validateAssetLibrary(value).valid).toBe(false);
		}
	});

	it('treats unknown fields as warnings and keeps them', () => {
		const text = JSON.stringify({
			schemaVersion: '1.0.0',
			libraryId: 'x',
			units: 'meters',
			futureField: { a: 1 },
			assets: [
				{ id: 'a', kind: 'model', placeholder: { shape: 'box', glow: true }, lod: [1, 2] },
			],
		});
		const result = validateAssetLibrary(JSON.parse(text));
		expect(result.valid).toBe(false);
		expect(result.errors).toEqual([]);
		expect(result.warnings.map(warning => warning.message).join()).toContain('futureField');
		const parsed = parseAssetLibrary(text);
		expect(parsed.ok).toBe(true);
		if (parsed.ok) {
			expect(parsed.warnings).toHaveLength(3);
			expect(parsed.library).toMatchObject({
				futureField: { a: 1 },
				assets: [{ lod: [1, 2] }],
			});
		}
	});
});

describe('parseAssetLibrary', () => {
	it('answers text that is not JSON', () => {
		const result = parseAssetLibrary('{ nope');
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.errors[0]?.keyword).toBe('json');
	});

	it('accepts a byte order mark and an already parsed value', () => {
		const text = read('test-fixtures/props.library.example.json');
		expect(parseAssetLibrary(`\uFEFF${text}`).ok).toBe(true);
		expect(parseAssetLibrary(JSON.parse(text)).ok).toBe(true);
	});
});
