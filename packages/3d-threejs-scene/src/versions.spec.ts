import { describe, expect, it } from 'vitest';
import { SCHEMA_VERSION, schemaMajor, schemaVersionProblem } from './versions.js';

describe('schemaMajor', () => {
	it('reads the major of a version', () => {
		expect(schemaMajor('1.1.0')).toBe(1);
		expect(schemaMajor('v2.0')).toBe(2);
		expect(schemaMajor(' 3 ')).toBe(3);
	});

	it('is -1 for what is not a version', () => {
		for (const value of [undefined, null, 1, '', 'abc', '.1', 'x.1'])
			expect(schemaMajor(value)).toBe(-1);
	});
});

describe('schemaVersionProblem', () => {
	it('accepts the known version, older ones and newer minors', () => {
		expect(SCHEMA_VERSION).toBe('1.1.0');
		expect(schemaVersionProblem('1.0.0')).toBeNull();
		expect(schemaVersionProblem('1.1.0')).toBeNull();
		expect(schemaVersionProblem('1.9.3')).toBeNull();
	});

	it('explains a missing, unreadable or newer-major version', () => {
		expect(schemaVersionProblem(undefined)).toBe('it has no schemaVersion');
		expect(schemaVersionProblem('  ')).toBe('it has no schemaVersion');
		expect(schemaVersionProblem('soon')).toBe("its schemaVersion 'soon' cannot be read");
		expect(schemaVersionProblem('2.0.0')).toBe('it uses schema 2.0.0, newer than 1.1.0');
	});
});
