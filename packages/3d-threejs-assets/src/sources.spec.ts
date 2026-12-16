import { describe, expect, it } from 'vitest';
import { folderOf, hasScheme, resolveSource } from './sources.js';

describe('resolveSource', () => {
	it.each([
		['/assets/lib/', 'files/crate.glb', '/assets/lib/files/crate.glb'],
		['/assets/lib', 'crate.glb', '/assets/lib/crate.glb'],
		['assets/', './a/../b.png', 'assets/b.png'],
		['./', 'x.glb', './x.glb'],
		[
			'https://cdn.example.com/lib/',
			'files/a b.png',
			'https://cdn.example.com/lib/files/a%20b.png',
		],
		['https://cdn.example.com/lib/', 'a.png?v=2', 'https://cdn.example.com/lib/a.png?v=2'],
		['https://cdn.example.com', 'a.png', 'https://cdn.example.com/a.png'],
		['/assets/', 'sub\\crate.glb', '/assets/sub/crate.glb'],
		['/assets/', 'https://other.example.com/x.glb', 'https://other.example.com/x.glb'],
	])('allows %s + %s', (base, uri, expected) => {
		expect(resolveSource(base, uri)).toEqual({ ok: true, url: expected });
	});

	it.each([
		['', 'empty'],
		['   ', 'empty'],
		['../secret.glb', 'leaves'],
		['a/../../secret.glb', 'leaves'],
		['%2e%2e/secret.glb', 'leaves'],
		['a/%2e%2e/%2e%2e/secret.glb', 'leaves'],
		['a%2f..%2f..%2fsecret.glb', 'leaves'],
		['a%5c..%5csecret.glb', 'leaves'],
		['..\\secret.glb', 'leaves'],
		['/etc/passwd', 'absolute'],
		['C:\\Windows\\x.png', 'absolute'],
		['file:///etc/passwd', 'https'],
		['http://example.com/x.glb', 'https'],
		['//example.com/x.glb', 'https'],
		['data:text/plain,hi', 'absolute'],
		['javascript:alert(1)', 'absolute'],
		['blob:https://example.com/id', 'https'],
		['ftp://example.com/x.glb', 'https'],
		['.', 'leaves'],
	])('blocks %s', (uri, why) => {
		const result = resolveSource('/assets/lib/', uri);
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.reason).toContain(why === 'empty' ? 'empty' : why);
	});

	it('needs a base path for a relative source', () => {
		expect(resolveSource(undefined, 'a.glb').ok).toBe(false);
		expect(resolveSource('', 'a.glb').ok).toBe(false);
		expect(resolveSource(undefined, 'https://example.com/a.glb').ok).toBe(true);
	});

	it('does not let an absolute base escape through the relative path', () => {
		expect(resolveSource('https://cdn.example.com/lib/', '../other/x.glb').ok).toBe(false);
	});
});

describe('hasScheme and folderOf', () => {
	it('tells schemes from drives', () => {
		expect(hasScheme('https://a')).toBe(true);
		expect(hasScheme('jar:file://a')).toBe(true);
		expect(hasScheme('C:\\a')).toBe(false);
		expect(hasScheme('a/b')).toBe(false);
	});

	it('cuts a URL to its folder', () => {
		expect(folderOf('https://a.example.com/x/lib.json?v=1')).toBe('https://a.example.com/x/');
		expect(folderOf('/x/lib.json')).toBe('/x/');
		expect(folderOf('lib.json')).toBe('./');
	});
});
