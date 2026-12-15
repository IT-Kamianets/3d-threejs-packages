import { engineServices, resetEngine } from '@wawjs/3d-threejs-core';
import { Object3D } from 'three';
import type { Mesh } from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { makeGlb } from '../test-fixtures/glb.js';
import { fakeFetch, sampleLibrary } from '../test-fixtures/helpers.js';
import { AssetLibrary } from './library.js';
import { AssetLoader } from './loader.js';
import { assetLoaderKey, createAssetResolver, resolveAsset } from './resolver.js';
import type { AssetResolver } from './resolver.js';

afterEach(() => resetEngine());

function setup(crate: ArrayBuffer | Error = makeGlb()) {
	const library = new AssetLibrary();
	library.add(sampleLibrary(), '/assets/');
	const network = fakeFetch({ '/assets/files/crate.glb': crate });
	return new AssetLoader({ library, fetch: network.fetch });
}

describe('createAssetResolver', () => {
	it('matches the hook shape of the scene package', async () => {
		const loader = setup();
		const hook: AssetResolver = createAssetResolver(loader);
		const object: Object3D = await hook('props/crate');
		expect(object).toBeInstanceOf(Object3D);
		expect(loader.referenceCount('props/crate')).toBe(1);
		expect(loader.release(object)).toBe(true);
		expect(loader.isLoaded('props/crate')).toBe(false);
	});

	it('gives the placeholder when a model cannot load, and a stand-in for an unknown id', async () => {
		const loader = setup(new Error('offline'));
		const resolve = createAssetResolver(loader);
		expect(((await resolve('props/crate')) as Mesh).name).toBe('Placeholder');
		const unknown = (await resolve('nope')) as Mesh;
		expect(unknown.name).toBe('Missing asset');
		expect(loader.release(unknown)).toBe(true);
	});

	it('never rejects', async () => {
		const loader = setup();
		const resolve = createAssetResolver(loader);
		loader.dispose();
		await expect(resolve('props/crate')).resolves.toBeInstanceOf(Object3D);
	});
});

describe('resolveAsset', () => {
	it('uses the loader registered under assetLoaderKey', async () => {
		const loader = setup();
		engineServices.register(assetLoaderKey, loader);
		const object = await resolveAsset('props/crate');
		expect(loader.referenceCount('props/crate')).toBe(1);
		expect(loader.release(object)).toBe(true);
	});

	it('gives a stand-in when no loader is registered', async () => {
		const object = (await resolveAsset('props/crate')) as Mesh;
		expect(object.name).toBe('Missing asset');
	});
});
