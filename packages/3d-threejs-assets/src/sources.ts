// Where an asset's file may come from. Library files can come from anywhere (a download, a mod), so their source
// paths are not trusted: a relative path must stay inside the library's base path, and an absolute one must be
// `https:`. Everything else (`file:`, `data:`, `blob:`, `javascript:`, `http:`, `../` escapes, rooted paths) is blocked.
// Port of `AssetUris` of 3d-unity-assets.

export type ResolveSourceResult = { ok: true; url: string } | { ok: false; reason: string };

/** True for `scheme://...` and `jar:file://...`, not for a Windows drive such as `C:\`. */
export function hasScheme(text: string): boolean {
	const colon = text.indexOf(':');
	return colon > 1 && text.indexOf('://') >= colon;
}

const blocked = (reason: string): ResolveSourceResult => ({ ok: false, reason });

// Splits a base into the part that stays as it is (`https://host`, or '') and its path.
const splitBase = (base: string): { origin: string; path: string } => {
	const match = /^([a-z][a-z0-9+.-]*:\/\/[^/?#]*)([^?#]*)/i.exec(base);
	if (match) return { origin: match[1] ?? '', path: match[2] ?? '' };
	return { origin: '', path: base.replace(/[?#].*$/, '') };
};

// Joins the base folder and the relative path, resolving `.` and `..` and refusing to climb above the base.
const joinInside = (base: string, relative: string): string | undefined => {
	const queryAt = relative.search(/[?#]/);
	const path = queryAt >= 0 ? relative.slice(0, queryAt) : relative;
	const tail = queryAt >= 0 ? relative.slice(queryAt) : '';
	const kept: string[] = [];
	for (const raw of path.split('/')) {
		if (raw === '' || raw === '.') continue;
		let part: string;
		try {
			part = decodeURIComponent(raw);
		} catch {
			return undefined;
		}
		// A decoded separator or a backslash would smuggle a second path segment.
		if (part.includes('/') || part.includes('\\')) return undefined;
		if (part === '..') {
			if (kept.length === 0) return undefined;
			kept.pop();
			continue;
		}
		if (part === '.') continue;
		kept.push(encodeURIComponent(part));
	}
	if (kept.length === 0) return undefined;
	const { origin, path: basePath } = splitBase(base);
	const folder =
		basePath === ''
			? origin === ''
				? ''
				: '/'
			: basePath.endsWith('/')
				? basePath
				: `${basePath}/`;
	return `${origin}${folder}${kept.join('/')}${tail}`;
};

/**
 * The full location of `uri` for a library at `baseUrl` (a folder path such as `/assets/level1/` or `assets/`, or an
 * absolute URL), or `{ ok: false, reason }` when the source is not allowed.
 */
export function resolveSource(baseUrl: string | undefined, uri: string): ResolveSourceResult {
	if (typeof uri !== 'string' || uri.trim() === '') return blocked('the source uri is empty');
	const text = uri.trim().replace(/\\/g, '/');

	if (text.startsWith('//')) return blocked('only https addresses are allowed');
	if (hasScheme(text)) {
		try {
			const url = new URL(text);
			if (url.protocol === 'https:') return { ok: true, url: url.href };
		} catch {
			// falls through to the refusal
		}
		return blocked('only https addresses are allowed');
	}
	if (text.startsWith('/') || text.includes(':')) {
		return blocked('absolute paths and other schemes are not allowed');
	}
	if (baseUrl === undefined || baseUrl.trim() === '') {
		return blocked("a relative source needs the library's base path");
	}
	const url = joinInside(baseUrl.trim().replace(/\\/g, '/'), text);
	if (url === undefined) return blocked("the path leaves the library's folder");
	return { ok: true, url };
}

/** The folder of a library file location: `https://host/a/lib.json` gives `https://host/a/`. */
export function folderOf(url: string): string {
	const cut = url.search(/[?#]/);
	const clean = cut >= 0 ? url.slice(0, cut) : url;
	const slash = clean.lastIndexOf('/');
	return slash >= 0 ? clean.slice(0, slash + 1) : './';
}
