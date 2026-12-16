import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { engineLog, resetEngine } from '@wawjs/3d-threejs-core';
import { createEmptyScene } from './build.js';
import { parseScene, validateScene } from './validate.js';

const arena = readFileSync(
	new URL('../test-fixtures/arena-level.example.json', import.meta.url),
	'utf8',
);

afterEach(() => resetEngine());

describe('validateScene', () => {
	it('accepts an empty scene', () => {
		expect(validateScene(createEmptyScene('x'))).toEqual({ valid: true });
	});

	it('lists every violation with its place, and never throws', () => {
		const result = validateScene({ schemaVersion: '1.1.0', objects: [{ id: 3 }] });

		expect(result.valid).toBe(false);

		if (result.valid) return;

		const keywords = result.errors.map(error => `${error.path}|${error.keyword}`);

		expect(keywords).toContain('|required');
		expect(keywords).toContain('/objects/0/id|type');
		expect(validateScene(null).valid).toBe(false);
		expect(validateScene(undefined).valid).toBe(false);
		expect(validateScene('text').valid).toBe(false);
	});

	it('names an unknown field', () => {
		const scene = { ...createEmptyScene('x'), extra: 1 };
		const result = validateScene(scene);

		expect(result.valid).toBe(false);
		expect(!result.valid && result.errors[0]?.message).toBe(
			'must NOT have additional properties "extra"',
		);
	});

	it('checks formats and constants', () => {
		const bad = { ...createEmptyScene('x'), createdAt: 'yesterday', units: 'feet' };
		const result = validateScene(bad);

		expect(!result.valid && result.errors.map(error => error.keyword).sort()).toEqual([
			'const',
			'format',
		]);
	});

	it('requires the object fields and the polygon size', () => {
		const scene = createEmptyScene('x');

		scene.objects.push({
			id: 'a',
			type: 'FLOOR',
			transform: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } },
			boundary: [
				{ x: 0, y: 0 },
				{ x: 1, y: 0 },
			],
		});

		const result = validateScene(scene);

		expect(!result.valid && result.errors.map(error => error.path)).toEqual([
			'/objects/0/boundary',
		]);
	});
});

describe('parseScene', () => {
	it('reads JSON text and a parsed value', () => {
		const fromText = parseScene(arena);
		const fromValue = parseScene(JSON.parse(arena));

		expect(fromText.ok && fromText.valid).toBe(true);
		expect(fromText.ok && fromText.scene.sceneId).toBe('example-arena');
		expect(fromValue).toEqual(fromText);
	});

	it('returns a result for text that is not JSON or not an object', () => {
		const text = parseScene('{ nope');

		expect(text.ok).toBe(false);
		expect(!text.ok && text.reason).toBe('invalid-json');

		for (const value of ['[]', '3', 'null', 'true']) {
			const result = parseScene(value);

			expect(!result.ok && result.reason).toBe('not-an-object');
		}

		expect(parseScene(undefined).ok).toBe(false);
	});

	it('refuses a newer major with a clear reason', () => {
		const result = parseScene({ ...createEmptyScene('x'), schemaVersion: '2.0.0' });

		expect(result.ok).toBe(false);
		expect(!result.ok && result.reason).toBe('unsupported-version');
		expect(!result.ok && result.message).toContain('newer than 1.1.0');
	});

	it('reads a newer minor, keeps its unknown fields and says so', () => {
		const result = parseScene({
			...createEmptyScene('x'),
			schemaVersion: '1.2.0',
			fog: { near: 5 },
		});

		expect(result.ok).toBe(true);

		if (!result.ok) return;

		expect(result.valid).toBe(false);
		expect(result.scene['fog']).toEqual({ near: 5 });
		expect(result.warnings[0]).toContain('newer than 1.1.0');
		expect(result.issues.map(issue => issue.keyword)).toContain('enum');
	});

	it('reads a document with no version, as a warning', () => {
		const scene: Record<string, unknown> = { ...createEmptyScene('x') };

		delete scene['schemaVersion'];

		const result = parseScene(scene);
		const warnings: string[] = [];

		engineLog.sink = entry => warnings.push(entry.line);
		parseScene(scene);

		expect(result.ok && result.valid).toBe(false);
		expect(result.ok && result.warnings[0]).toContain('has no schemaVersion');
		expect(warnings[0]).toContain('[Scene]');
	});

	it('reads a document that breaks the schema, with the issues', () => {
		const result = parseScene({ schemaVersion: '1.1.0', sceneId: 's' });

		expect(result.ok).toBe(true);
		expect(result.ok && result.valid).toBe(false);
		expect(result.ok && result.issues.length).toBeGreaterThan(0);
	});
});
