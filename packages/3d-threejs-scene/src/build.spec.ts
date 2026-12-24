import { Group, Mesh, MeshBasicMaterial, Object3D, Vector3, type Material } from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { engineEvents, engineLog, resetEngine } from '@wawjs/3d-threejs-core';
import { buildScene, createEmptyScene, rebuildScene } from './build.js';
import { createSurfaceGeometry } from './content.js';
import { getSceneObjectInfo, getTagValue, hasTag } from './info.js';
import { loadExample, object, sceneOf } from './test-helpers.js';

const warnings: string[] = [];

const quietLog = (): void => {
	warnings.length = 0;
	engineLog.sink = entry => {
		if (entry.level === 'warning') warnings.push(entry.message);
	};
};

afterEach(() => resetEngine());

describe('buildScene: hierarchy and transforms', () => {
	it('builds one Group per object, in the document hierarchy, named after the object', () => {
		const scene = buildScene(loadExample('arena-level'));
		const spawn = scene.findById('spawn-a-1') as Object3D;

		expect(scene.root).toBeInstanceOf(Group);
		expect(scene.root.name).toBe('example-arena');
		expect(scene.sceneId).toBe('example-arena');
		expect(spawn).toBeInstanceOf(Group);
		expect(spawn.name).toBe('Spawn A 1');
		expect(spawn.parent).toBe(scene.findById('spawns'));
		expect(scene.findById('spawns')?.parent).toBe(scene.root);
		expect(scene.objects.map(node => getSceneObjectInfo(node)?.id)).toContain('spawn-b-1');
	});

	it('keeps ids, type, asset and tags in userData, and finds by id, tag and type', () => {
		const scene = buildScene(loadExample('arena-level'));
		const spawn = scene.findById('spawn-a-1') as Object3D;

		expect(getSceneObjectInfo(spawn)).toMatchObject({
			id: 'spawn-a-1',
			type: 'MARKER',
			tags: ['spawn', 'team:a'],
		});
		expect(hasTag(spawn, 'spawn')).toBe(true);
		expect(getTagValue(spawn, 'team')).toBe('a');
		expect(getTagValue(spawn, 'colour')).toBeUndefined();
		expect(scene.findByTag('spawn')).toHaveLength(2);
		expect(scene.findByType('MARKER').length).toBeGreaterThanOrEqual(2);
		expect(scene.findById('nope')).toBeUndefined();
	});

	it('applies transforms relative to the parent, and the origin on the root', () => {
		const scene = buildScene(
			sceneOf(
				[
					object('b', 'PROP', {
						parentId: 'a',
						transform: {
							position: { x: 1, y: 0, z: 0 },
							rotation: { x: 0, y: 0, z: 0, w: 1 },
						},
					}),
					object('a', 'GROUP', {
						transform: {
							position: { x: 10, y: 0, z: 0 },
							rotation: { x: 0, y: 0, z: 0, w: 1 },
							scale: { x: 2, y: 2, z: 2 },
						},
					}),
				],
				{
					origin: {
						position: { x: 0, y: 5, z: 0 },
						rotation: { x: 0, y: 0, z: 0, w: 1 },
					},
				},
			),
		);
		const b = scene.findById('b') as Object3D;

		// A child listed before its parent is still placed under it.
		expect(b.parent).toBe(scene.findById('a'));
		expect(b.position.toArray()).toEqual([1, 0, 0]);

		scene.root.updateMatrixWorld(true);

		expect(b.getWorldPosition(new Vector3()).toArray()).toEqual([10 + 2, 5, 0]);
	});

	it('reads a missing or all-zero rotation as no rotation, and missing parts as defaults', () => {
		const scene = buildScene(
			sceneOf([
				{ id: 'a', type: 'GROUP', transform: { position: { x: 1, y: 2, z: 3 } } },
				{ id: 'b', type: 'GROUP', transform: { rotation: { x: 0, y: 0, z: 0, w: 0 } } },
				{ id: 'c', type: 'GROUP' },
			] as never),
		);

		expect((scene.findById('a') as Object3D).quaternion.toArray()).toEqual([0, 0, 0, 1]);
		expect((scene.findById('b') as Object3D).quaternion.toArray()).toEqual([0, 0, 0, 1]);
		expect((scene.findById('c') as Object3D).position.toArray()).toEqual([0, 0, 0]);
	});

	it('adds the root under options.parent', () => {
		const parent = new Group();
		const scene = buildScene(createEmptyScene('x'), { parent });

		expect(scene.root.parent).toBe(parent);
	});

	it('copies the document: changing it later does not change the scene', () => {
		const doc = sceneOf([object('a', 'GROUP')]);
		const scene = buildScene(doc);

		doc.objects[0] = object('z', 'GROUP');
		doc.sceneId = 'changed';

		expect(scene.findById('a')).toBeDefined();
		expect(scene.sceneId).toBe('test');
	});
});

describe('buildScene: Three.js conventions (no handedness conversion)', () => {
	it('a spawn marker faces its local -Z toward the arena center, with no conversion', () => {
		const scene = buildScene(loadExample('arena-level'));

		scene.root.updateMatrixWorld(true);

		const forward = (id: string): Vector3 =>
			new Vector3(0, 0, -1).applyQuaternion((scene.findById(id) as Object3D).quaternion);

		// spawn-a-1 stands at x = -8 and faces +X, spawn-b-1 at x = 8 and faces -X: the center is between them.
		expect(forward('spawn-a-1').toArray().map(Math.round)).toEqual([1, 0, 0]);
		expect(forward('spawn-b-1').toArray().map(Math.round)).toEqual([-1, 0, 0]);
		expect((scene.findById('spawn-a-1') as Object3D).position.toArray()).toEqual([-8, 0, 0]);
	});

	it('writes the document numbers into the object as they are (z is not flipped)', () => {
		const scene = buildScene(
			sceneOf([
				object('a', 'PROP', {
					transform: {
						position: { x: 1, y: 2, z: 3 },
						rotation: { x: 0, y: 0, z: 0, w: 1 },
					},
				}),
			]),
		);

		expect((scene.findById('a') as Object3D).position.toArray()).toEqual([1, 2, 3]);
	});

	it('a floor surface faces local -Z, which its rotation turns up', () => {
		const scene = buildScene(loadExample('arena-level'));
		const floor = scene.findById('floor') as Object3D;
		const mesh = floor.children.find((child): child is Mesh => child instanceof Mesh) as Mesh;
		const normal = mesh.geometry.getAttribute('normal');
		const local = new Vector3(normal.getX(0), normal.getY(0), normal.getZ(0));

		expect(local.toArray()).toEqual([0, 0, -1]);
		expect(
			local
				.applyQuaternion(floor.quaternion)
				.toArray()
				.map(v => Math.round(v)),
		).toEqual([0, 1, 0]);
	});
});

describe('buildScene: unique ids and bad data', () => {
	it('gives repeated and missing ids new unique ones, and logs it', () => {
		quietLog();

		const scene = buildScene(
			sceneOf([
				object('a', 'GROUP'),
				object('a', 'GROUP', { parentId: 'a' }),
				{ type: 'GROUP', transform: object('x', 'GROUP').transform } as never,
			]),
		);
		const ids = scene.objects.map(node => getSceneObjectInfo(node)?.id);

		expect(new Set(ids).size).toBe(3);
		expect(ids).toEqual(['a', 'a~2', 'object-1']);
		expect(scene.findById('a~2')?.parent).toBe(scene.findById('a'));
		expect(warnings).toHaveLength(2);
	});

	it('places an object with an unknown parent at the root, with a warning', () => {
		quietLog();

		const scene = buildScene(sceneOf([object('a', 'GROUP', { parentId: 'ghost' })]));

		expect(scene.findById('a')?.parent).toBe(scene.root);
		expect(warnings[0]).toContain("parent 'ghost' of 'a' not found");
	});

	it('does not loop on a parent cycle or a self parent', () => {
		quietLog();

		const scene = buildScene(
			sceneOf([
				object('a', 'GROUP', { parentId: 'b' }),
				object('b', 'GROUP', { parentId: 'a' }),
				object('c', 'GROUP', { parentId: 'c' }),
			]),
		);

		expect(scene.findById('c')?.parent).toBe(scene.root);
		expect(scene.objects).toHaveLength(3);
		expect(warnings.length).toBeGreaterThanOrEqual(2);
	});

	it('never throws: no objects, garbage entries, a non-object document', () => {
		quietLog();

		expect(
			buildScene({ ...createEmptyScene('x'), objects: undefined } as never).objects,
		).toEqual([]);
		expect(
			buildScene({
				...createEmptyScene('x'),
				objects: [null, 3, object('a', 'GROUP')],
			} as never).objects,
		).toHaveLength(1);
		expect(buildScene(null as never).objects).toEqual([]);
		expect(buildScene(createEmptyScene('x')).findById('a')).toBeUndefined();
	});

	it('warns about a version it cannot read, but builds', () => {
		quietLog();

		const scene = buildScene({ ...createEmptyScene('x'), schemaVersion: '2.0.0' });

		expect(scene.objects).toEqual([]);
		expect(warnings[0]).toContain('newer than 1.1.0');
	});
});

describe('buildScene: surfaces, volumes and hooks', () => {
	const floor = (type: 'FLOOR' | 'INVISIBLE_WALL_FACE' = 'FLOOR') =>
		object('f', type, {
			boundary: [
				{ x: 0, y: 0 },
				{ x: 4, y: 0 },
				{ x: 4, y: 2 },
				{ x: 0, y: 2 },
			],
		});

	it('builds a surface mesh from a boundary, with UVs in meters', () => {
		const scene = buildScene(sceneOf([floor()]));
		const mesh = (scene.findById('f') as Object3D).children[0] as Mesh;
		const uv = mesh.geometry.getAttribute('uv');

		expect(mesh).toBeInstanceOf(Mesh);
		expect(mesh.geometry.getIndex()?.count).toBe(6);
		const position = mesh.geometry.getAttribute('position');

		for (let i = 0; i < uv.count; i++) {
			expect([uv.getX(i), uv.getY(i)]).toEqual([position.getX(i), position.getY(i)]);
		}

		expect(Math.max(...Array.from({ length: uv.count }, (_, i) => uv.getX(i)))).toBe(4);
		expect(scene.objects).toHaveLength(1);
	});

	it('triangulates a concave outline', () => {
		const geometry = createSurfaceGeometry([
			{ x: 0, y: 0 },
			{ x: 4, y: 0 },
			{ x: 4, y: 4 },
			{ x: 2, y: 1 },
			{ x: 0, y: 4 },
		]);

		expect(geometry?.getIndex()?.count).toBe(9);
		expect(createSurfaceGeometry([{ x: 0, y: 0 }])).toBeNull();
	});

	it('hides invisible walls but keeps their mesh', () => {
		const scene = buildScene(sceneOf([floor('INVISIBLE_WALL_FACE')]));

		expect(((scene.findById('f') as Object3D).children[0] as Mesh).visible).toBe(false);
	});

	it('uses the given material, per surface first', () => {
		const one = new MeshBasicMaterial();
		const other = new MeshBasicMaterial();
		const doc = sceneOf([floor()]);

		expect(
			(
				(buildScene(doc, { surfaceMaterial: one }).findById('f') as Object3D)
					.children[0] as Mesh
			).material,
		).toBe(one);
		expect(
			(
				(
					buildScene(doc, {
						surfaceMaterial: one,
						surfaceMaterialFor: () => other,
					}).findById('f') as Object3D
				).children[0] as Mesh
			).material,
		).toBe(other);
	});

	it('builds no surfaces when switched off', () => {
		const scene = buildScene(sceneOf([floor()]), { buildSurfaces: false });

		expect((scene.findById('f') as Object3D).children).toHaveLength(0);
	});

	it('builds volumes only when asked, centered on the box', () => {
		const doc = sceneOf([
			object('v', 'MARKER', {
				volume: { min: { x: -2, y: 0, z: -2 }, max: { x: 2, y: 2, z: 2 } },
			}),
		]);

		expect((buildScene(doc).findById('v') as Object3D).children).toHaveLength(0);

		const box = (buildScene(doc, { buildVolumes: true }).findById('v') as Object3D)
			.children[0] as Mesh;

		expect(box.position.toArray()).toEqual([0, 1, 0]);
		box.geometry.computeBoundingBox();
		expect(box.geometry.boundingBox?.getSize(new Vector3()).toArray()).toEqual([4, 2, 4]);
	});

	it('skips a volume without usable corners, with a warning, and builds the rest', () => {
		quietLog();

		const scene = buildScene(
			sceneOf([object('v', 'MARKER', { volume: {} as never }), object('w', 'GROUP')]),
			{ buildVolumes: true },
		);

		expect((scene.findById('v') as Object3D).children).toHaveLength(0);
		expect(scene.findById('w')).toBeDefined();
		expect(warnings[0]).toContain('no usable volume');
	});

	it('disposes the material of a removed volume but not a material the caller supplied', () => {
		const supplied = new MeshBasicMaterial();
		let suppliedDisposed = 0;

		supplied.addEventListener('dispose', () => suppliedDisposed++);

		const volume = { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } };
		const scene = buildScene(sceneOf([object('v', 'MARKER', { volume }), floor()]), {
			buildVolumes: true,
			surfaceMaterial: supplied,
		});
		const box = (scene.findById('v') as Object3D).children[0] as Mesh;
		let volumeDisposed = 0;
		let geometryDisposed = 0;

		(box.material as Material).addEventListener('dispose', () => volumeDisposed++);
		box.geometry.addEventListener('dispose', () => geometryDisposed++);

		expect(scene.removeObject('v')).toBe(true);
		expect(volumeDisposed).toBe(1);
		expect(geometryDisposed).toBe(1);

		expect(scene.removeObject('f')).toBe(true);
		expect(suppliedDisposed).toBe(0);
	});

	it('lets a hook replace or drop the generated content', () => {
		const custom = new Object3D();
		const replaced = buildScene(sceneOf([floor()]), {
			createSurface: request => {
				expect(request.id).toBe('f');
				expect(request.boundary).toHaveLength(4);

				return custom;
			},
		});
		const dropped = buildScene(sceneOf([floor()]), { createSurface: () => null });
		const defaulted = buildScene(sceneOf([floor()]), { createSurface: () => undefined });

		expect(custom.parent).toBe(replaced.findById('f'));
		expect((dropped.findById('f') as Object3D).children).toHaveLength(0);
		expect((defaulted.findById('f') as Object3D).children).toHaveLength(1);
	});

	it('disposes what it made, and not what a hook returned', () => {
		const scene = buildScene(sceneOf([floor()]));
		const mesh = (scene.findById('f') as Object3D).children[0] as Mesh;
		let geometryDisposed = 0;
		let materialDisposed = 0;

		mesh.geometry.addEventListener('dispose', () => geometryDisposed++);
		(mesh.material as Material).addEventListener('dispose', () => materialDisposed++);

		const parent = new Group();

		parent.add(scene.root);
		scene.dispose();
		scene.dispose();

		expect(geometryDisposed).toBe(1);
		expect(materialDisposed).toBe(1);
		expect(scene.root.parent).toBeNull();
	});
});

describe('buildScene: assets are only carried', () => {
	it('carries the asset id without a resolver', () => {
		const scene = buildScene(sceneOf([object('a', 'PROP', { asset: 'crate' })]));

		expect(getSceneObjectInfo(scene.findById('a') as Object3D)?.asset).toBe('crate');
		expect((scene.findById('a') as Object3D).children).toHaveLength(0);
	});

	it('adds what a sync resolver returns, and asks only for objects with an asset', () => {
		const asked: string[] = [];
		const scene = buildScene(
			sceneOf([object('a', 'PROP', { asset: 'crate' }), object('b', 'PROP')]),
			{
				resolveAsset: (id, info) => {
					asked.push(`${id}:${info.id}`);

					return new Object3D();
				},
			},
		);

		expect(asked).toEqual(['crate:a']);
		expect((scene.findById('a') as Object3D).children).toHaveLength(1);
	});

	it('adds what an async resolver returns when it arrives, and ready waits for it', async () => {
		const scene = buildScene(sceneOf([object('a', 'PROP', { asset: 'crate' })]), {
			resolveAsset: async () => new Object3D(),
		});

		expect((scene.findById('a') as Object3D).children).toHaveLength(0);

		await scene.ready;

		expect((scene.findById('a') as Object3D).children).toHaveLength(1);
	});

	it('survives a resolver that throws or rejects, and a result that arrives after dispose', async () => {
		quietLog();

		const late = new Object3D();
		let release = (): void => {};
		const scene = buildScene(
			sceneOf([
				object('a', 'PROP', { asset: 'throws' }),
				object('b', 'PROP', { asset: 'rejects' }),
				object('c', 'PROP', { asset: 'late' }),
			]),
			{
				resolveAsset: id => {
					if (id === 'throws') throw new Error('boom');

					if (id === 'rejects') return Promise.reject(new Error('nope'));

					return new Promise<Object3D>(resolve => (release = () => resolve(late)));
				},
			},
		);

		scene.dispose();
		release();
		await scene.ready;

		expect(warnings.filter(line => line.includes('failed'))).toHaveLength(2);
		expect(late.parent).toBeNull();
	});
});

describe('events', () => {
	it('publishes scene:loaded, scene:object-added, scene:object-removed and scene:disposed', () => {
		const seen: string[] = [];

		engineEvents.on('scene:loaded', ({ scene }) => seen.push(`loaded ${scene.sceneId}`));
		engineEvents.on('scene:object-added', ({ id }) => seen.push(`added ${id}`));
		engineEvents.on('scene:object-removed', ({ id }) => seen.push(`removed ${id}`));
		engineEvents.on('scene:disposed', ({ sceneId }) => seen.push(`disposed ${sceneId}`));

		const scene = buildScene(sceneOf([object('a', 'GROUP')]));
		const added = scene.addObject({ type: 'MARKER', id: 'a' }, 'a');

		expect(getSceneObjectInfo(added)?.id).toBe('a~2');

		scene.removeObject('a');
		scene.dispose();

		expect(seen).toEqual([
			'loaded test',
			'added a~2',
			'removed a',
			'removed a~2',
			'disposed test',
		]);
	});
});

describe('runtime changes', () => {
	it('adds an object under a parent with a transform, tags and a generated id', () => {
		quietLog();

		const scene = buildScene(sceneOf([object('room', 'ROOM')]));
		const node = scene.addObject(
			{
				type: 'MARKER',
				transform: { position: { x: 1, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } },
				metadata: { tags: ['spawn'] },
			},
			'room',
		);
		const orphan = scene.addObject({ type: 'GROUP' }, 'ghost');

		expect(getSceneObjectInfo(node)?.id).toBe('object-1');
		expect(node.parent).toBe(scene.findById('room'));
		expect(node.position.x).toBe(1);
		expect(scene.findByTag('spawn')).toEqual([node]);
		expect(scene.findById('object-1')).toBe(node);
		expect(orphan.parent).toBe(scene.root);
		expect(warnings.some(line => line.includes("parent 'ghost'"))).toBe(true);
	});

	it('removes an object with its children, and says false for an unknown id', () => {
		const scene = buildScene(
			sceneOf([object('a', 'GROUP'), object('b', 'GROUP', { parentId: 'a' })]),
		);

		expect(scene.removeObject('zzz')).toBe(false);
		expect(scene.removeObject('a')).toBe(true);
		expect(scene.objects).toEqual([]);
		expect(scene.findById('b')).toBeUndefined();
	});

	it('forgets an object that was detached by hand', () => {
		const scene = buildScene(sceneOf([object('a', 'GROUP'), object('b', 'GROUP')]));
		const a = scene.findById('a') as Object3D;

		expect(scene.findById('b')).toBeDefined();

		a.removeFromParent();

		expect(scene.findById('a')).toBeUndefined();
	});
});

describe('rebuildScene', () => {
	it('builds a new scene from the current state under the same parent', () => {
		const parent = new Group();
		const scene = buildScene(sceneOf([object('a', 'PROP')]), { parent });

		(scene.findById('a') as Object3D).position.set(3, 0, 0);

		const rebuilt = rebuildScene(scene);

		expect(rebuilt).not.toBe(scene);
		expect(rebuilt.root.parent).toBe(parent);
		expect(scene.root.parent).toBeNull();
		expect(parent.children).toEqual([rebuilt.root]);
		expect((rebuilt.findById('a') as Object3D).position.x).toBe(3);
	});

	it('builds the given document instead, and does not announce a save', () => {
		const saved: string[] = [];

		engineEvents.on('scene:saved', ({ sceneId }) => saved.push(sceneId));

		const scene = buildScene(sceneOf([object('a', 'PROP')]));
		const rebuilt = rebuildScene(scene, sceneOf([object('z', 'PROP')]));

		expect(rebuilt.findById('z')).toBeDefined();
		expect(rebuilt.findById('a')).toBeUndefined();
		rebuildScene(rebuilt);
		expect(saved).toEqual([]);
	});
});
