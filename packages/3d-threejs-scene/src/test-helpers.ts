import { readFileSync } from 'node:fs';
import type { SceneDocument, SceneObjectData } from './model.js';

/** An example document of the schema repository (`test-fixtures/<name>.example.json`). */
export const loadExample = (name: 'arena-level' | 'room-scan' | 'corridor-scan'): SceneDocument =>
	JSON.parse(
		readFileSync(new URL(`../test-fixtures/${name}.example.json`, import.meta.url), 'utf8'),
	) as SceneDocument;

export const object = (
	id: string,
	type: SceneObjectData['type'],
	extra: Partial<SceneObjectData> = {},
): SceneObjectData => ({
	id,
	type,
	transform: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } },
	...extra,
});

export const sceneOf = (
	objects: SceneObjectData[],
	extra: Partial<SceneDocument> = {},
): SceneDocument => ({
	schemaVersion: '1.1.0',
	sceneId: 'test',
	units: 'meters',
	coordinateSystem: 'right-handed-y-up',
	origin: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } },
	objects,
	...extra,
});
