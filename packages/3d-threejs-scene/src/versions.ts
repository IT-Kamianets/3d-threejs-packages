/** The schema version this package writes into a new document and understands in full. */
export const SCHEMA_VERSION = '1.1.0';

/** The schema versions of the bundled schema (`schemas/v1`). */
export const SUPPORTED_SCHEMA_VERSIONS: readonly string[] = ['1.0.0', '1.1.0'];

/** The major number of a version such as `1.1.0` (a leading `v` is allowed), or -1 when it cannot be read. */
export const schemaMajor = (version: unknown): number => {
	if (typeof version !== 'string') return -1;

	const match = /^\s*[vV]?(\d+)(?:\.|\s*$)/.exec(version);

	return match ? Number(match[1]) : -1;
};

/**
 * Null when a document of `version` can be read by code that knows `known`; otherwise why not: no version, an
 * unreadable one, or a newer major. A newer minor or patch only adds optional fields, which are kept.
 */
export const schemaVersionProblem = (
	version: unknown,
	known: string = SCHEMA_VERSION,
): string | null => {
	const major = schemaMajor(version);

	if (major < 0) {
		return typeof version === 'string' && version.trim() !== ''
			? `its schemaVersion '${version}' cannot be read`
			: 'it has no schemaVersion';
	}

	return major > schemaMajor(known)
		? `it uses schema ${String(version)}, newer than ${known}`
		: null;
};
