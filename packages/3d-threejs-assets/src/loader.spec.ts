import { readFileSync } from 'node:fs';
import { engineEvents, resetEngine } from '@wawjs/3d-threejs-core';
import { BoxGeometry, Group, Material, Mesh, MeshStandardMaterial, Object3D, Texture } from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { BufferGeometry } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeGlb, makeGltfText } from '../test-fixtures/glb.js';
import { fakeFetch, fakeTextureLoader, sampleLibrary } from '../test-fixtures/helpers.js';
import type { FakeFile } from '../test-fixtures/helpers.js';
import { AssetLibrary } from './library.js';
import { AssetLoader } from './loader.js';
import type { AssetLoaderOptions, LoadedAsset, LoadResult } from './loader.js';

// three's FileLoader reports progress with ProgressEvent, which Node does not have (it is only used for data: URLs here).
beforeEach(() => {
	vi.stubGlobal(
		'ProgressEvent',
		class extends Event {
			constructor(type: string) {
				super(type);
			}
		},
	);
});

afterEach(() => {
	resetEngine();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

const CRATE = '/assets/files/crate.glb';

function setup(files: Record<string, FakeFile> = {}, options: AssetLoaderOptions = {}) {
	const library = new AssetLibrary();
	library.add(sampleLibrary(), '/assets/');
	const network = fakeFetch({ [CRATE]: makeGlb({ meshes: 2, materials: 2 }), ...files });
	const textures = fakeTextureLoader();
	const loader = new AssetLoader({
		library,
		fetch: network.fetch,
		textureLoader: textures,
		...options,
	});
	return { library, network, textures, loader };
}

const meshesOf = (root: Object3D): Mesh[] => {
	const found: Mesh[] = [];
	root.traverse(object => {
		if ((object as Mesh).isMesh) found.push(object as Mesh);
	});
	return found;
};

const loaded = (result: LoadResult): LoadedAsset => {
	if (result.status !== 'loaded') {
		throw new Error(`expected loaded, got ${result.status}: ${result.reason}`);
	}
	return result;
};

const acquired = async (loader: AssetLoader, id: string) => {
	const result = await loader.acquire(id);
	if (result.status !== 'loaded') throw new Error(`expected loaded, got ${result.status}`);
	return result.handle;
};

describe('AssetLoader.load', () => {
	it("resolves a model's nested files against the final URL after a redirect", async () => {
		const library = new AssetLibrary();
		library.add(sampleLibrary(), '/assets/');
		const network = fakeFetch({ [CRATE]: makeGlb({ meshes: 1, materials: 1 }) });
		const folders: string[] = [];
		const loader = new AssetLoader({
			library,
			textureLoader: fakeTextureLoader(),
			fetch: async (input, init) => {
				const response = await network.fetch(input, init);

				Object.defineProperty(response, 'url', { value: '/v2/files/crate.glb' });

				return response;
			},
			gltfLoader: {
				parse: (_data, path, onLoad) => {
					folders.push(path);
					onLoad({ scene: new Group(), scenes: [], animations: [] } as unknown as GLTF);
				},
			},
		});

		loaded(await loader.load('props/crate'));
		expect(folders).toEqual(['/v2/files/']);
	});

	it('loads a GLB model by id and caches it', async () => {
		const { loader, network } = setup();
		const first = loaded(await loader.load('props/crate'));
		expect(first).toMatchObject({ kind: 'model', cached: false, url: CRATE });
		expect(meshesOf(first.value as Object3D)).toHaveLength(2);
		const second = loaded(await loader.load('props/crate'));
		expect(second.cached).toBe(true);
		expect(second.value).toBe(first.value);
		expect(network.calls).toEqual([CRATE]);
		expect(loader.isLoaded('props/crate')).toBe(true);
	});

	it('loads a text glTF with an embedded buffer', async () => {
		const library = new AssetLibrary();
		library.add(
			{
				...sampleLibrary(),
				assets: [{ id: 'm', kind: 'model', source: { uri: 'm.gltf', format: 'gltf' } }],
			},
			'/a/',
		);
		const network = fakeFetch({ '/a/m.gltf': makeGltfText() });
		const result = loaded(await new AssetLoader({ library, fetch: network.fetch }).load('m'));
		expect(meshesOf(result.value as Object3D)).toHaveLength(1);
	});

	it('loads the crate of the schema examples', async () => {
		const file = readFileSync(new URL('../test-fixtures/files/crate.glb', import.meta.url));
		const bytes = file.buffer.slice(
			file.byteOffset,
			file.byteOffset + file.byteLength,
		) as ArrayBuffer;
		const library = new AssetLibrary();
		const example = readFileSync(
			new URL('../test-fixtures/props.library.example.json', import.meta.url),
			'utf8',
		);
		library.add(JSON.parse(example), '/lib/');
		const network = fakeFetch({ '/lib/files/crate.glb': bytes });
		const loader = new AssetLoader({
			library,
			fetch: network.fetch,
			textureLoader: fakeTextureLoader(),
		});
		const result = loaded(await loader.load('props/crate-wood'));
		const meshes = meshesOf(result.value as Object3D);
		expect(meshes.length).toBeGreaterThan(0);
		// The library material replaced the model's own, with its texture.
		const material = meshes[0]?.material as MeshStandardMaterial;
		expect(material.name).toBe('Wood');
		expect(material.map).toBeInstanceOf(Texture);
		expect(loaded(await loader.load('props/barrel')).kind).toBe('model');
	});

	it('answers not-found for an unknown id', async () => {
		const { loader } = setup();
		expect(await loader.load('nope')).toMatchObject({ status: 'not-found', id: 'nope' });
	});

	it('answers blocked-source and never fetches it', async () => {
		const library = new AssetLibrary();
		library.add(
			{
				...sampleLibrary(),
				assets: [
					{ id: 'a', kind: 'model', source: { uri: '../../x.glb', format: 'glb' } },
					{
						id: 'b',
						kind: 'model',
						source: { uri: 'http://example.com/x.glb', format: 'glb' },
					},
					{ id: 'c', kind: 'model', source: { uri: 'file:///x.glb', format: 'glb' } },
					{ id: 'd', kind: 'model', source: { uri: '/etc/x.glb', format: 'glb' } },
				],
			},
			'/assets/',
		);
		const network = fakeFetch({});
		const loader = new AssetLoader({ library, fetch: network.fetch });
		for (const id of ['a', 'b', 'c', 'd']) {
			expect(await loader.load(id)).toMatchObject({ status: 'blocked-source' });
		}
		expect(network.calls).toEqual([]);
	});

	it('answers failed for HTTP errors, network errors and bad data', async () => {
		const http = setup({ [CRATE]: { status: 500 } });
		expect(await http.loader.load('props/crate')).toMatchObject({
			status: 'failed',
			reason: expect.stringContaining('500'),
		});

		const offline = setup({ [CRATE]: new Error('offline') });
		expect(await offline.loader.load('props/crate')).toMatchObject({
			status: 'failed',
			reason: 'offline',
		});

		const garbage = new TextEncoder().encode('not a glb at all, really not')
			.buffer as ArrayBuffer;
		const bad = setup({ [CRATE]: garbage });
		expect(await bad.loader.load('props/crate')).toMatchObject({ status: 'failed' });
		// A failed load is not cached: it can be tried again.
		expect(bad.loader.isLoaded('props/crate')).toBe(false);
	});

	it('answers failed for a source format that does not fit the kind', async () => {
		const library = new AssetLibrary();
		library.add(
			{
				...sampleLibrary(),
				assets: [
					{ id: 'wrong-model', kind: 'model', source: { uri: 'a.png', format: 'png' } },
					{
						id: 'wrong-texture',
						kind: 'texture',
						source: { uri: 'a.glb', format: 'glb' },
					},
				],
			},
			'/assets/',
		);
		const loader = new AssetLoader({ library, fetch: fakeFetch({}).fetch });
		expect(await loader.load('wrong-model')).toMatchObject({ status: 'failed' });
		expect(await loader.load('wrong-texture')).toMatchObject({ status: 'failed' });
	});

	it('answers failed for audio and points at the library', async () => {
		const { loader } = setup();
		expect(await loader.load('sounds/step')).toMatchObject({
			status: 'failed',
			reason: expect.stringContaining('library.resolve'),
		});
	});

	it('does not run two requests for one asset', async () => {
		const { loader, network } = setup();
		network.hold();
		const all = Promise.all([
			loader.load('props/crate'),
			loader.load('props/crate'),
			loader.load('props/crate'),
		]);
		network.open();
		const results = (await all).map(loaded);
		expect(network.calls).toHaveLength(1);
		expect(new Set(results.map(result => result.value)).size).toBe(1);
	});

	it('cancels with an AbortSignal, even before the request', async () => {
		const { loader, network } = setup();
		const early = new AbortController();
		early.abort();
		expect(await loader.load('props/crate', { signal: early.signal })).toMatchObject({
			status: 'cancelled',
		});
		expect(network.calls).toEqual([]);

		network.hold();
		const controller = new AbortController();
		const pending = loader.load('props/crate', { signal: controller.signal });
		controller.abort();
		expect(await pending).toMatchObject({ status: 'cancelled' });
		expect(loader.isLoaded('props/crate')).toBe(false);
		network.open();
		// Nothing is left behind: a later load starts again and works.
		expect(loaded(await loader.load('props/crate')).cached).toBe(false);
	});

	it('keeps a shared load alive while another caller still waits', async () => {
		const { loader, network } = setup();
		network.hold();
		const controller = new AbortController();
		const first = loader.load('props/crate', { signal: controller.signal });
		const second = loader.load('props/crate');
		controller.abort();
		expect(await first).toMatchObject({ status: 'cancelled' });
		network.open();
		expect(loaded(await second).kind).toBe('model');
		expect(network.calls).toHaveLength(1);
	});

	it('times out as failed', async () => {
		vi.useFakeTimers();
		const { loader, network } = setup({}, { timeoutMs: 50 });
		network.hold();
		const pending = loader.load('props/crate');
		await vi.advanceTimersByTimeAsync(60);
		expect(await pending).toMatchObject({ status: 'failed', reason: 'timed out after 50 ms' });
		expect(loader.isLoaded('props/crate')).toBe(false);
	});

	it('a per-call timeout overrides the default, and 0 means no limit', async () => {
		vi.useFakeTimers();
		const { loader, network } = setup({}, { timeoutMs: 0 });
		network.hold();
		const pending = loader.load('props/crate', { timeoutMs: 10 });
		await vi.advanceTimersByTimeAsync(20);
		expect(await pending).toMatchObject({ status: 'failed' });
	});

	it('loads a texture through the texture loader', async () => {
		const { loader, textures } = setup();
		const result = loaded(await loader.load('textures/wood'));
		expect(result).toMatchObject({ kind: 'texture', url: '/assets/files/wood.png' });
		expect(textures.calls).toEqual(['/assets/files/wood.png']);
		expect((result.value as Texture).colorSpace).toBe('srgb');
		expect(loaded(await loader.load('textures/wood')).cached).toBe(true);
		expect(textures.calls).toHaveLength(1);
	});

	it('answers failed when a texture cannot be read', async () => {
		const { loader, textures } = setup();
		textures.fail = true;
		expect(await loader.load('textures/wood')).toMatchObject({ status: 'failed' });
	});

	it('builds a material from its values, with its texture', async () => {
		const { loader } = setup();
		const result = loaded(await loader.load('materials/wood'));
		expect(result.kind).toBe('material');
		const material = result.value as MeshStandardMaterial;
		expect(material.roughness).toBe(0.8);
		expect(material.metalness).toBe(0);
		expect(material.map).toBeInstanceOf(Texture);
	});

	it('builds a transparent emissive material and defaults the rest', async () => {
		const library = new AssetLibrary();
		library.add(
			{
				...sampleLibrary(),
				assets: [
					{
						id: 'glass',
						kind: 'material',
						material: {
							baseColor: { r: 0, g: 0, b: 1, a: 0.25 },
							transparent: true,
							emission: { r: 1, g: 1, b: 0 },
						},
					},
					{ id: 'plain', kind: 'material', material: {} },
					{
						id: 'untextured',
						kind: 'material',
						material: { baseColorTexture: 'missing/texture' },
					},
				],
			},
			'/a/',
		);
		const loader = new AssetLoader({ library });
		const glass = loaded(await loader.load('glass')).value as MeshStandardMaterial;
		expect(glass.transparent).toBe(true);
		expect(glass.opacity).toBe(0.25);
		expect(glass.emissive.g).toBeGreaterThan(0);
		const plain = loaded(await loader.load('plain')).value as MeshStandardMaterial;
		expect(plain.roughness).toBe(0.5);
		const untextured = loaded(await loader.load('untextured')).value as MeshStandardMaterial;
		expect(untextured.map).toBeNull();
	});

	it('replaces the model materials with the library materials, per slot', async () => {
		const library = new AssetLibrary();
		const data = sampleLibrary();
		const crate = data.assets[0];
		if (crate) crate.materials = ['materials/wood'];
		library.add(data, '/assets/');
		const loader = new AssetLoader({
			library,
			fetch: fakeFetch({ [CRATE]: makeGlb({ meshes: 2, materials: 2 }) }).fetch,
			textureLoader: fakeTextureLoader(),
		});
		const model = loaded(await loader.load('props/crate')).value as Object3D;
		const materials = meshesOf(model).map(mesh => mesh.material as Material);
		expect(materials.every(material => material.name === 'materials/wood')).toBe(true);
		expect(new Set(materials).size).toBe(1);
	});

	it('gives a placeholder-only model its placeholder', async () => {
		const { loader, network } = setup();
		const result = loaded(await loader.load('props/barrel'));
		expect(result.kind).toBe('model');
		const [mesh] = meshesOf(result.value as Object3D);
		expect(mesh?.name).toBe('Placeholder');
		expect(network.calls).toEqual([]);
	});

	it('refuses nested files of a glTF that leave the model folder', async () => {
		const library = new AssetLibrary();
		library.add(
			{
				...sampleLibrary(),
				assets: [{ id: 'm', kind: 'model', source: { uri: 'm.gltf', format: 'gltf' } }],
			},
			'/a/',
		);
		const outside = vi.fn(async (_request: RequestInfo | URL): Promise<Response> => {
			throw new TypeError('blocked');
		});
		vi.stubGlobal('fetch', outside);
		const network = fakeFetch({
			'/a/m.gltf': makeGltfText({ externalBuffer: '../secret/leak.bin' }),
		});
		const loader = new AssetLoader({ library, fetch: network.fetch });
		expect(await loader.load('m')).toMatchObject({ status: 'failed' });
		expect(
			outside.mock.calls
				.map(([request]) => (request instanceof Request ? request.url : String(request)))
				.join(),
		).not.toContain('secret');
	});

	it('uses the glTF loader it is given (the Draco and KTX2 hook)', async () => {
		const parse = vi.fn(
			(_data: unknown, _path: string, _ok: unknown, onError?: (error: unknown) => void) =>
				onError?.(new Error('decoder missing')),
		);
		const { loader } = setup({}, { gltfLoader: { parse } });
		expect(await loader.load('props/crate')).toMatchObject({
			status: 'failed',
			reason: 'decoder missing',
		});
		expect(parse).toHaveBeenCalledWith(
			expect.any(ArrayBuffer),
			'/assets/files/',
			expect.any(Function),
			expect.any(Function),
		);
	});

	it('lets the app configure the default glTF loader', async () => {
		const configure = vi.fn();
		const { loader } = setup({}, { configureGltfLoader: configure });
		loaded(await loader.load('props/crate'));
		expect(configure).toHaveBeenCalledTimes(1);
	});

	it('publishes assets:loaded and assets:failed', async () => {
		const ok = vi.fn();
		const bad = vi.fn();
		engineEvents.on('assets:loaded', ok);
		engineEvents.on('assets:failed', bad);
		const { loader } = setup();
		await loader.load('props/crate');
		await loader.load('props/crate');
		await loader.load('nope');
		expect(ok).toHaveBeenCalledTimes(1);
		expect(ok).toHaveBeenCalledWith({ id: 'props/crate', kind: 'model', url: CRATE });
		expect(bad).toHaveBeenCalledWith({
			id: 'nope',
			status: 'not-found',
			reason: expect.any(String),
		});
	});

	it('forgets what was loaded when the library redefines the asset', async () => {
		const { loader, library } = setup();
		const first = loaded(await loader.load('textures/wood'));
		library.add(
			{
				...sampleLibrary(),
				libraryId: 'two',
				assets: [
					{
						id: 'textures/wood',
						kind: 'texture',
						source: { uri: 'other.png', format: 'png' },
					},
				],
			},
			'/b/',
		);
		expect(loader.isLoaded('textures/wood')).toBe(false);
		const second = loaded(await loader.load('textures/wood'));
		expect(second.url).toBe('/b/other.png');
		expect(second.value).not.toBe(first.value);
	});

	it('dispose frees everything and later loads answer failed', async () => {
		const { loader } = setup();
		const texture = loaded(await loader.load('textures/wood')).value as Texture;
		const spy = vi.spyOn(texture, 'dispose');
		loader.dispose();
		expect(spy).toHaveBeenCalled();
		expect(loader.isLoaded('textures/wood')).toBe(false);
		expect(await loader.load('textures/wood')).toMatchObject({ status: 'failed' });
	});

	it('cancels loads that are running when it is disposed', async () => {
		const { loader, network } = setup();
		network.hold();
		const pending = loader.load('props/crate');
		loader.dispose();
		expect(await pending).toMatchObject({ status: 'cancelled' });
	});
});

describe('AssetLoader.acquire and release', () => {
	// Spies on dispose of the geometries and materials of a cached model prototype.
	async function watch(loader: AssetLoader, id: string) {
		const prototype = loaded(await loader.load(id)).value as Object3D;
		const geometries: BufferGeometry[] = [];
		const materials: Material[] = [];
		for (const mesh of meshesOf(prototype)) {
			geometries.push(mesh.geometry);
			materials.push(mesh.material as Material);
		}
		const calls = (spies: { mock: { calls: unknown[] } }[]) =>
			spies.map(spy => spy.mock.calls.length);
		const geometry = geometries.map(item => vi.spyOn(item, 'dispose'));
		const material = materials.map(item => vi.spyOn(item, 'dispose'));
		return { geometry: () => calls(geometry), material: () => calls(material) };
	}

	it('gives clones that share geometry and material with the prototype', async () => {
		const { loader } = setup();
		const a = await acquired(loader, 'props/crate');
		const b = await acquired(loader, 'props/crate');
		expect(a.object).not.toBe(b.object);
		expect(meshesOf(a.object)[0]?.geometry).toBe(meshesOf(b.object)[0]?.geometry);
		expect(a.placeholder).toBe(false);
		expect(loader.referenceCount('props/crate')).toBe(2);
	});

	it('disposes geometries and materials only when the last reference goes away', async () => {
		const { loader } = setup();
		const a = await acquired(loader, 'props/crate');
		const b = await acquired(loader, 'props/crate');
		const spies = await watch(loader, 'props/crate');

		expect(loader.release(a)).toBe(true);
		expect(loader.referenceCount('props/crate')).toBe(1);
		expect(spies.geometry()).toEqual([0, 0]);
		expect(spies.material()).toEqual([0, 0]);
		expect(loader.isLoaded('props/crate')).toBe(true);

		expect(loader.release(b)).toBe(true);
		expect(spies.geometry()).toEqual([1, 1]);
		expect(spies.material()).toEqual([1, 1]);
		expect(loader.isLoaded('props/crate')).toBe(false);
		expect(loader.referenceCount('props/crate')).toBe(0);
	});

	it('release is safe twice, works by object, and removes the object from its parent', async () => {
		const { loader } = setup();
		const handle = await acquired(loader, 'props/crate');
		const parent = new Object3D();
		parent.add(handle.object);
		expect(loader.release(handle.object)).toBe(true);
		expect(handle.released).toBe(true);
		expect(parent.children).toHaveLength(0);
		expect(loader.release(handle)).toBe(false);
		expect(loader.release(new Object3D())).toBe(false);
	});

	it('loads again after the last release', async () => {
		const { loader, network } = setup();
		loader.release(await acquired(loader, 'props/crate'));
		expect((await loader.acquire('props/crate')).status).toBe('loaded');
		expect(network.calls).toHaveLength(2);
	});

	it('keeps the model when unloadWhenUnused is false, until unload', async () => {
		const { loader } = setup({}, { unloadWhenUnused: false });
		loader.release(await acquired(loader, 'props/crate'));
		expect(loader.isLoaded('props/crate')).toBe(true);
		expect(loader.unload('props/crate')).toBe(true);
		expect(loader.unload('props/crate')).toBe(false);
	});

	it('does not free a model while another acquire is still waiting for it', async () => {
		const { loader, network } = setup();
		const first = await acquired(loader, 'props/crate');
		const spies = await watch(loader, 'props/crate');
		const second = loader.acquire('props/crate');
		loader.release(first);
		expect(spies.geometry()).toEqual([0, 0]);
		const result = await second;
		expect(result.status).toBe('loaded');
		expect(network.calls).toHaveLength(1);
		expect(loader.isLoaded('props/crate')).toBe(true);
		expect(loader.referenceCount('props/crate')).toBe(1);
	});

	it('does not dispose materials and textures that are assets of their own', async () => {
		const library = new AssetLibrary();
		const data = sampleLibrary();
		const crate = data.assets[0];
		if (crate) crate.materials = ['materials/wood'];
		library.add(data, '/assets/');
		const loader = new AssetLoader({
			library,
			fetch: fakeFetch({ [CRATE]: makeGlb() }).fetch,
			textureLoader: fakeTextureLoader(),
		});
		const material = loaded(await loader.load('materials/wood')).value as MeshStandardMaterial;
		const materialSpy = vi.spyOn(material, 'dispose');
		const textureSpy = vi.spyOn(material.map as Texture, 'dispose');
		loader.release(await acquired(loader, 'props/crate'));
		expect(materialSpy).not.toHaveBeenCalled();
		expect(textureSpy).not.toHaveBeenCalled();
		loader.unload('materials/wood');
		expect(materialSpy).toHaveBeenCalledTimes(1);
	});

	it('answers like load for failures and refuses non-models', async () => {
		const { loader } = setup();
		expect(await loader.acquire('nope')).toMatchObject({ status: 'not-found' });
		expect(await loader.acquire('textures/wood')).toMatchObject({ status: 'failed' });
		const controller = new AbortController();
		controller.abort();
		expect(await loader.acquire('props/crate', { signal: controller.signal })).toMatchObject({
			status: 'cancelled',
		});
		expect(loader.referenceCount('props/crate')).toBe(0);
	});

	it('acquires a placeholder-only model', async () => {
		const { loader } = setup();
		const handle = await acquired(loader, 'props/barrel');
		expect(meshesOf(handle.object)).toHaveLength(1);
		loader.release(handle);
		expect(loader.isLoaded('props/barrel')).toBe(false);
	});

	it('acquirePlaceholder never fails, and release disposes it', () => {
		const { loader } = setup();
		const known = loader.acquirePlaceholder('props/crate');
		expect(known.placeholder).toBe(true);
		const mesh = known.object as Mesh;
		expect(mesh.name).toBe('Placeholder');
		expect((loader.acquirePlaceholder('nope').object as Mesh).name).toBe('Missing asset');
		const geometrySpy = vi.spyOn(mesh.geometry, 'dispose');
		const materialSpy = vi.spyOn(mesh.material as Material, 'dispose');
		expect(loader.release(known)).toBe(true);
		expect(geometrySpy).toHaveBeenCalledTimes(1);
		expect(materialSpy).toHaveBeenCalledTimes(1);
		expect(loader.referenceCount('props/crate')).toBe(0);
	});

	it('unload frees a model even with live handles, and they release safely', async () => {
		const { loader } = setup();
		const handle = await acquired(loader, 'props/crate');
		const unloaded = vi.fn();
		engineEvents.on('assets:unloaded', unloaded);
		expect(loader.unload('props/crate')).toBe(true);
		expect(unloaded).toHaveBeenCalledWith({ id: 'props/crate' });
		expect(loader.referenceCount('props/crate')).toBe(0);
		expect(loader.release(handle)).toBe(true);
	});
});

describe('AssetLoader and custom glTF loaders', () => {
	const scene = () => {
		const root = new Group();
		const mesh = new Mesh(new BoxGeometry(), new MeshStandardMaterial());
		root.add(mesh);
		return { root, mesh };
	};
	const answerWith = (root: Group, delay?: Promise<void>) => ({
		parse: (_data: unknown, _path: string, onLoad: (gltf: GLTF) => void): void => {
			const done = () => onLoad({ scene: root, animations: [] } as unknown as GLTF);
			if (delay) void delay.then(done);
			else done();
		},
	});

	it('does not dispose what it loaded successfully', async () => {
		const { root, mesh } = scene();
		const geometry = vi.spyOn(mesh.geometry, 'dispose');
		const material = vi.spyOn(mesh.material as Material, 'dispose');
		const { loader } = setup({}, { gltfLoader: answerWith(root) });
		const result = loaded(await loader.load('props/crate'));
		expect(result.value).toBe(root);
		expect(geometry).not.toHaveBeenCalled();
		expect(material).not.toHaveBeenCalled();
	});

	it('frees a model that finishes parsing after the request was given up', async () => {
		const { root, mesh } = scene();
		const geometry = vi.spyOn(mesh.geometry, 'dispose');
		let finish: () => void = () => undefined;
		const late = new Promise<void>(resolve => {
			finish = resolve;
		});
		const { loader } = setup({}, { gltfLoader: answerWith(root, late) });
		const controller = new AbortController();
		const pending = loader.load('props/crate', { signal: controller.signal });
		await new Promise(resolve => setTimeout(resolve, 10));
		controller.abort();
		expect(await pending).toMatchObject({ status: 'cancelled' });
		finish();
		await new Promise(resolve => setTimeout(resolve, 10));
		expect(geometry).toHaveBeenCalledTimes(1);
		expect(loader.isLoaded('props/crate')).toBe(false);
	});

	it('publishes assets:failed for HTTP, network, decode and texture failures', async () => {
		const failed = vi.fn();
		engineEvents.on('assets:failed', failed);
		const http = setup({ [CRATE]: { status: 404 } });
		await http.loader.load('props/crate');
		const garbage = new TextEncoder().encode('not a glb at all, really not')
			.buffer as ArrayBuffer;
		const decode = setup({ [CRATE]: garbage });
		await decode.loader.load('props/crate');
		const texture = setup();
		texture.textures.fail = true;
		await texture.loader.load('textures/wood');
		expect(failed).toHaveBeenCalledTimes(3);
		expect(failed.mock.calls.map(([event]) => event.status)).toEqual([
			'failed',
			'failed',
			'failed',
		]);
		// One failed request is one event, however many callers wait for it.
		failed.mockClear();
		const shared = setup({ [CRATE]: new Error('offline') });
		await Promise.all([shared.loader.load('props/crate'), shared.loader.load('props/crate')]);
		expect(failed).toHaveBeenCalledTimes(1);
	});
});
