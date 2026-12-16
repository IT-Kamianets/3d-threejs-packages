import { Group, Object3D, Vector3 } from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { engineEvents, resetEngine } from '@wawjs/3d-threejs-core';
import { buildScene } from './build.js';
import { captureScene, captureSceneJson } from './capture.js';
import { ASSET_CONTENT_KEY, getSceneObjectInfo } from './info.js';
import type { SceneDocument } from './model.js';
import { loadExample, object, sceneOf } from './test-helpers.js';
import { parseScene, validateScene } from './validate.js';

const now = new Date('2026-12-16T10:20:30.456Z');

afterEach(() => resetEngine());

/** A capture of a freshly built scene is the document again, but for `updatedAt`. */
const roundTrip = (doc: SceneDocument): SceneDocument => captureScene(buildScene(doc), { now });

describe('captureScene: the round trip document -> three -> document', () => {
	it.each(['arena-level', 'room-scan', 'corridor-scan'] as const)(
		'%s keeps ids, hierarchy, transforms, boundaries, metadata and order',
		name => {
			const doc = loadExample(name);
			const saved = roundTrip(doc);

			expect(saved).toEqual({ ...doc, updatedAt: '2026-12-16T10:20:30Z' });
			expect(saved.objects.map(item => item.id)).toEqual(doc.objects.map(item => item.id));
			expect(validateScene(saved)).toEqual({ valid: true });
		},
	);

	it('keeps unknown fields on the scene, the objects, the transforms and the metadata', () => {
		const doc = sceneOf(
			[
				object('a', 'PROP', {
					asset: 'crate',
					castShadow: true,
					transform: {
						position: { x: 1, y: 2, z: 3 },
						rotation: { x: 0, y: 0, z: 0, w: 1 },
						pivot: { x: 0, y: 1 },
					},
					metadata: { tags: ['loot'], properties: { rarity: 3 }, note: 'kept' },
				}),
			],
			{ fog: { near: 5 }, schemaVersion: '1.2.0', metadata: { tags: ['level'], owner: 'x' } },
		);
		const saved = roundTrip(doc);

		expect(saved).toEqual({ ...doc, updatedAt: '2026-12-16T10:20:30Z' });
		expect(saved['fog']).toEqual({ near: 5 });
		expect(saved.schemaVersion).toBe('1.2.0');
		expect(saved.objects[0]?.['castShadow']).toBe(true);
		expect(saved.objects[0]?.transform['pivot']).toEqual({ x: 0, y: 1 });
		expect(saved.objects[0]?.metadata?.['note']).toBe('kept');
		expect(saved.objects[0]?.metadata?.properties).toEqual({ rarity: 3 });
	});

	it('survives JSON text: parse, build, save, parse again', () => {
		const text = JSON.stringify(loadExample('arena-level'));
		const parsed = parseScene(text);

		if (!parsed.ok) throw new Error('not read');

		const saved = parseScene(captureSceneJson(buildScene(parsed.scene), { now }));

		expect(saved.ok && saved.valid).toBe(true);
		expect(saved.ok && saved.scene.objects).toEqual(parsed.scene.objects);
	});

	it('keeps the schema version it was read in and createdAt, and fills updatedAt', () => {
		const doc = sceneOf([], { schemaVersion: '1.0.0', createdAt: '2026-01-01T00:00:00Z' });
		const saved = roundTrip(doc);

		expect(saved.schemaVersion).toBe('1.0.0');
		expect(saved.createdAt).toBe('2026-01-01T00:00:00Z');
		expect(saved.updatedAt).toBe('2026-12-16T10:20:30Z');
		expect(captureScene(buildScene(sceneOf([])), { now }).createdAt).toBeUndefined();
	});

	it('writes the origin from the root, with its scale', () => {
		const scene = buildScene(sceneOf([]));

		scene.root.position.set(0, 3, 0);
		scene.root.scale.set(2, 2, 2);

		const origin = captureScene(scene).origin;

		expect(origin.position).toEqual({ x: 0, y: 3, z: 0 });
		expect(origin.scale).toEqual({ x: 2, y: 2, z: 2 });
	});

	it('keeps ids unique when it had to repair them', () => {
		const saved = roundTrip(sceneOf([object('a', 'GROUP'), object('a', 'GROUP')]));

		expect(saved.objects.map(item => item.id)).toEqual(['a', 'a~2']);
	});

	it('captures from the root Group alone', () => {
		const scene = buildScene(loadExample('room-scan'));
		const viaRoot = captureScene(scene.root, { now });

		expect(viaRoot).toEqual(captureScene(scene, { now }));
		expect(scene.capture({ now })).toEqual(viaRoot);
	});
});

describe('captureScene: changes made in Three.js', () => {
	it('writes moved objects with their new transforms, and drops removed ones', () => {
		const scene = buildScene(
			sceneOf([
				object('a', 'PROP'),
				object('b', 'PROP'),
				object('c', 'PROP', { parentId: 'b' }),
			]),
		);

		(scene.findById('a') as Object3D).position.set(5, 0, -1);
		(scene.findById('b') as Object3D).removeFromParent();

		const saved = captureScene(scene, { now });

		expect(saved.objects.map(item => item.id)).toEqual(['a']);
		expect(saved.objects[0]?.transform.position).toEqual({ x: 5, y: 0, z: -1 });
	});

	it('includes objects added at runtime, last, with their parent', () => {
		const scene = buildScene(sceneOf([object('room', 'ROOM')]));

		scene.addObject({ type: 'MARKER', name: 'Spawn', metadata: { tags: ['spawn'] } }, 'room');

		const saved = captureScene(scene, { now });

		expect(saved.objects.map(item => item.id)).toEqual(['room', 'object-1']);
		expect(saved.objects[1]).toMatchObject({
			id: 'object-1',
			name: 'Spawn',
			type: 'MARKER',
			parentId: 'room',
			metadata: { tags: ['spawn'] },
		});
		expect(validateScene(saved)).toEqual({ valid: true });
	});

	it('writes changed tags and a changed asset', () => {
		const scene = buildScene(sceneOf([object('a', 'PROP', { metadata: { tags: ['x'] } })]));
		const info = getSceneObjectInfo(scene.findById('a') as Object3D);

		info?.tags.push('y');
		if (info) info.asset = 'barrel';

		const saved = captureScene(scene, { now });

		expect(saved.objects[0]?.metadata?.tags).toEqual(['x', 'y']);
		expect(saved.objects[0]?.asset).toBe('barrel');
	});

	it('keeps an unnamed object unnamed, and a renamed one renamed', () => {
		const scene = buildScene(sceneOf([object('a', 'GROUP'), object('b', 'GROUP')]));

		(scene.findById('b') as Object3D).name = 'Renamed';

		const saved = captureScene(scene, { now });

		expect('name' in (saved.objects[0] as object)).toBe(false);
		expect(saved.objects[1]?.name).toBe('Renamed');
	});

	it('writes transforms relative to the parent scene object, whatever Object3D lies between', () => {
		const scene = buildScene(
			sceneOf([
				object('parent', 'GROUP', {
					transform: {
						position: { x: 10, y: 0, z: 0 },
						rotation: { x: 0, y: 0, z: 0, w: 1 },
						scale: { x: 2, y: 2, z: 2 },
					},
				}),
				object('child', 'PROP', { parentId: 'parent' }),
			]),
		);
		const parent = scene.findById('parent') as Object3D;
		const child = scene.findById('child') as Object3D;
		const holder = new Group();

		// A plain Object3D (an offset a game added) between the scene objects.
		holder.position.set(0, 1, 0);
		parent.add(holder);
		holder.add(child);
		child.position.set(1, 0, 0);

		const saved = captureScene(scene, { now });
		const p = saved.objects[1]?.transform.position as { x: number; y: number; z: number };

		expect(saved.objects[1]?.parentId).toBe('parent');
		expect([p.x, p.y, p.z].map(v => Math.round(v * 1e6) / 1e6)).toEqual([1, 1, 0]);
		// Loading that again puts the child where it is now.
		const again = buildScene(saved);

		again.root.updateMatrixWorld(true);
		scene.root.updateMatrixWorld(true);

		expect(
			(again.findById('child') as Object3D).getWorldPosition(new Vector3()).toArray(),
		).toEqual(child.getWorldPosition(new Vector3()).toArray());
	});

	it('writes an object moved under another scene object relative to its new parent', () => {
		const scene = buildScene(
			sceneOf([
				object('a', 'GROUP', {
					transform: {
						position: { x: 4, y: 0, z: 0 },
						rotation: { x: 0, y: 0, z: 0, w: 1 },
					},
				}),
				object('b', 'PROP', {
					transform: {
						position: { x: 6, y: 0, z: 0 },
						rotation: { x: 0, y: 0, z: 0, w: 1 },
					},
				}),
			]),
		);

		// attach keeps the world position, so the local one changes to 2.
		(scene.findById('a') as Object3D).attach(scene.findById('b') as Object3D);

		const saved = captureScene(scene, { now });

		expect(saved.objects[1]).toMatchObject({
			parentId: 'a',
			transform: { position: { x: 2, y: 0, z: 0 } },
		});
	});

	it('leaves out the scene objects that came inside an asset', () => {
		const scene = buildScene(sceneOf([object('a', 'PROP', { asset: 'crate' })]), {
			resolveAsset: () => {
				const content = new Group();
				const inner = new Group();

				inner.userData['itkpScene'] = { id: 'inner', type: 'MARKER', tags: [] };
				content.add(inner);

				return content;
			},
		});
		const content = (scene.findById('a') as Object3D).children[0] as Object3D;

		expect(content.userData[ASSET_CONTENT_KEY]).toBe(true);
		expect(scene.findById('inner')).toBeUndefined();
		expect(captureScene(scene, { now }).objects.map(item => item.id)).toEqual(['a']);
	});
});

describe('captureScene: events and bare roots', () => {
	it('publishes scene:saved', () => {
		const saved: SceneDocument[] = [];

		engineEvents.on('scene:saved', ({ document }) => saved.push(document));

		const document = captureScene(buildScene(sceneOf([])), { now });

		expect(saved).toEqual([document]);
	});

	it('writes an empty scene for a Group that was not built from a document', () => {
		const root = new Group();

		root.name = 'mine';

		const saved = captureScene(root, { now });

		expect(saved).toMatchObject({ sceneId: 'mine', schemaVersion: '1.1.0', objects: [] });
		expect(validateScene(saved)).toEqual({ valid: true });
	});
});

describe('captureScene: unknown fields inside the transform parts', () => {
	it('keeps them on position, rotation, scale and the origin, while the numbers follow the object', () => {
		const transform = {
			position: { x: 1, y: 2, z: 3, unit: 'm' },
			rotation: { x: 0, y: 0, z: 0, w: 1, order: 'quat' },
			scale: { x: 1, y: 1, z: 1, uniform: true },
			pivot: { x: 0 },
		};
		const doc = sceneOf([object('a', 'PROP', { transform } as never)], {
			origin: structuredClone(transform) as never,
		});
		const scene = buildScene(doc);

		expect(captureScene(scene, { now })).toEqual({ ...doc, updatedAt: '2026-12-16T10:20:30Z' });

		(scene.findById('a') as Object3D).position.x = 9;

		const moved = captureScene(scene, { now }).objects[0]?.transform;

		expect(moved?.position).toEqual({ x: 9, y: 2, z: 3, unit: 'm' });
	});
});
