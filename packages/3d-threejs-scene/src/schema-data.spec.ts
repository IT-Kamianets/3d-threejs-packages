import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { sceneSchemaFiles } from './schema-data.js';
import { validateScene } from './validate.js';

const packageDir = fileURLToPath(new URL('..', import.meta.url));
const read = (relative: string): string => readFileSync(`${packageDir}${relative}`, 'utf8');
const lf = (text: string): string => text.replace(/\r\n/g, '\n');

// The schema repository sits next to this repository in the 3D workspace (3d/3d-scene-schema). In CI it is absent.
// SCENE_SCHEMA_REPO (with a trailing slash) points to it from another place, such as a git worktree.
const sibling =
	process.env['SCENE_SCHEMA_REPO'] ??
	fileURLToPath(new URL('../../../../3d-scene-schema/', import.meta.url));
const schemaNames = ['common', 'transform', 'scene-object', 'scene'].map(n => `${n}.schema.json`);

describe('bundled schemas', () => {
	it('are the schema files of schema v1, with their $ids', () => {
		expect(sceneSchemaFiles.map(schema => schema['$id'])).toEqual(schemaNames);
	});

	it('src/schema-data.ts equals schemas/v1/*.json', () => {
		const files = readdirSync(`${packageDir}schemas/v1`).sort();

		expect(files).toEqual([...schemaNames].sort());

		for (const [index, name] of schemaNames.entries()) {
			expect(sceneSchemaFiles[index], name).toEqual(JSON.parse(read(`schemas/v1/${name}`)));
		}
	});

	// Line endings are compared as LF: a Windows checkout of the sibling may have CRLF.
	it.skipIf(!existsSync(`${sibling}schema/v1`))(
		'are identical to the sibling 3d-scene-schema repository',
		() => {
			for (const name of schemaNames) {
				expect(lf(read(`schemas/v1/${name}`)), name).toBe(
					lf(readFileSync(`${sibling}schema/v1/${name}`, 'utf8')),
				);
			}

			for (const name of readdirSync(`${sibling}examples`)) {
				expect(lf(read(`test-fixtures/${name}`)), name).toBe(
					lf(readFileSync(`${sibling}examples/${name}`, 'utf8')),
				);
			}
		},
	);
});

describe('the examples of the schema repository', () => {
	const fixtures = readdirSync(`${packageDir}test-fixtures`).filter(n => n.endsWith('.json'));

	it('has the three examples', () => {
		expect(fixtures).toEqual([
			'arena-level.example.json',
			'corridor-scan.example.json',
			'room-scan.example.json',
		]);
	});

	it.each(fixtures)('%s validates', name => {
		const result = validateScene(JSON.parse(read(`test-fixtures/${name}`)));

		expect(result).toEqual({ valid: true });
	});
});
