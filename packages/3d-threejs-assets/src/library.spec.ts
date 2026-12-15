import { engineEvents, resetEngine } from '@wawjs/3d-threejs-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeFetch, sampleLibrary } from '../test-fixtures/helpers.js';
import { AssetLibrary } from './library.js';

afterEach(() => resetEngine());

describe('AssetLibrary', () => {
	it('resolves an id to its definition and checked source', () => {
		const library = new AssetLibrary();
		const result = library.add(sampleLibrary(), '/assets/');
		expect(result.added).toHaveLength(5);
		expect(library.size).toBe(5);
		expect(library.has('props/crate')).toBe(true);
		expect(library.get('props/crate')?.kind).toBe('model');
		expect(library.libraryOf('props/crate')).toBe('sample');
		expect(library.resolve('props/crate')).toMatchObject({
			ok: true,
			url: '/assets/files/crate.glb',
		});
		expect(library.resolve('props/barrel')).toMatchObject({ ok: true, url: undefined });
		expect(library.ids('texture')).toEqual(['textures/wood']);
	});

	it('answers not-found and blocked-source', () => {
		const library = new AssetLibrary();
		const data = sampleLibrary();
		data.assets.push({
			id: 'evil',
			kind: 'texture',
			source: { uri: '../../etc/x.png', format: 'png' },
		});
		const result = library.add(data, '/assets/');
		expect(result.blockedSources.map(item => item.id)).toEqual(['evil']);
		expect(library.resolve('nope')).toMatchObject({ ok: false, status: 'not-found' });
		expect(library.resolve('evil')).toMatchObject({ ok: false, status: 'blocked-source' });
	});

	it('skips assets that cannot be used and keeps the rest', () => {
		const library = new AssetLibrary();
		const data = sampleLibrary();
		data.assets.push(
			{ id: 'bad-texture', kind: 'texture' },
			{ id: 'bad-material', kind: 'material' },
			{ id: 'bad-kind', kind: 'light' as 'model' },
			{ id: '', kind: 'model' },
			null as never,
		);
		const result = library.add(data, '/assets/');
		expect(result.skipped.map(item => item.id)).toEqual([
			'bad-texture',
			'bad-material',
			'bad-kind',
			'(no id)',
			'(no id)',
		]);
		expect(library.size).toBe(5);
	});

	it('replaces an id defined again and tells the listeners', () => {
		const library = new AssetLibrary();
		const changed = vi.fn();
		library.onChange(changed);
		library.add(sampleLibrary(), '/a/');
		expect(changed).not.toHaveBeenCalled();
		const second = library.add(
			{
				...sampleLibrary(),
				libraryId: 'second',
				assets: [
					{
						id: 'textures/wood',
						kind: 'texture',
						source: { uri: 'w.png', format: 'png' },
					},
				],
			},
			'/b/',
		);
		expect(second.replaced).toEqual(['textures/wood']);
		expect(changed).toHaveBeenCalledWith(['textures/wood']);
		expect(library.resolve('textures/wood')).toMatchObject({ url: '/b/w.png' });
		expect(library.removeLibrary('second')).toEqual(['textures/wood']);
		expect(library.has('textures/wood')).toBe(false);
	});

	it('publishes assets:library-added', () => {
		const handler = vi.fn();
		engineEvents.on('assets:library-added', handler);
		new AssetLibrary().add(sampleLibrary(), '/assets/');
		expect(handler).toHaveBeenCalledWith({ libraryId: 'sample', added: 5, skipped: 0 });
	});

	it('survives a subscriber that throws', () => {
		const library = new AssetLibrary();
		library.add(sampleLibrary(), '/a/');
		library.onChange(() => {
			throw new Error('boom');
		});
		const second = vi.fn();
		library.onChange(second);
		library.clear();
		expect(second).toHaveBeenCalled();
		expect(library.size).toBe(0);
	});
});

describe('AssetLibrary.addFromUrl', () => {
	const text = JSON.stringify(sampleLibrary());

	it('reads a library and resolves sources against its folder', async () => {
		const library = new AssetLibrary();
		const files = fakeFetch({ 'https://cdn.example.com/lib/sample.json': text });
		const result = await library.addFromUrl('https://cdn.example.com/lib/sample.json', {
			fetch: files.fetch,
		});
		expect(result.status).toBe('loaded');
		expect(library.resolve('textures/wood')).toMatchObject({
			url: 'https://cdn.example.com/lib/files/wood.png',
		});
	});

	it('resolves sources against the final URL after a redirect', async () => {
		const library = new AssetLibrary();
		const redirected = (async () => {
			const response = new Response(text);
			Object.defineProperty(response, 'url', {
				value: 'https://cdn.example.com/v2/sample.json',
			});
			return response;
		}) as typeof fetch;
		await library.addFromUrl('https://cdn.example.com/latest/sample.json', {
			fetch: redirected,
		});
		expect(library.resolve('textures/wood')).toMatchObject({
			url: 'https://cdn.example.com/v2/files/wood.png',
		});
	});

	it('answers invalid, failed and cancelled and never throws', async () => {
		const library = new AssetLibrary();
		const files = fakeFetch({
			'/bad.json': '{"libraryId": 3}',
			'/text.json': 'not json',
			'/boom.json': new Error('offline'),
			'/err.json': { status: 500 },
		});
		const read = (url: string) => library.addFromUrl(url, { fetch: files.fetch });
		expect(await read('/bad.json')).toMatchObject({ status: 'invalid' });
		expect(await read('/text.json')).toMatchObject({ status: 'invalid' });
		expect(await read('/boom.json')).toEqual({ status: 'failed', reason: 'offline' });
		expect(await read('/err.json')).toEqual({ status: 'failed', reason: 'HTTP 500' });
		expect(await read('/missing.json')).toEqual({ status: 'failed', reason: 'HTTP 404' });

		const held = fakeFetch({ '/slow.json': text });
		held.hold();
		const controller = new AbortController();
		const pending = library.addFromUrl('/slow.json', {
			fetch: held.fetch,
			signal: controller.signal,
		});
		controller.abort();
		expect(await pending).toEqual({ status: 'cancelled' });
		expect(library.size).toBe(0);
	});
});
