import { describe, expect, it } from 'vitest';
import { assignSceneIds } from './ids.js';

const objects = (...ids: (string | undefined)[]) => ids.map(id => ({ id }));

describe('assignSceneIds', () => {
	it('keeps unique ids', () => {
		expect(assignSceneIds(objects('a', 'b'))).toEqual({ ids: ['a', 'b'], changes: [] });
	});

	it('lets the first holder keep a repeated id and renames the rest', () => {
		const { ids, changes } = assignSceneIds(objects('a', 'a', 'a'));

		expect(ids).toEqual(['a', 'a~2', 'a~3']);
		expect(changes).toEqual([
			{ from: 'a', to: 'a~2' },
			{ from: 'a', to: 'a~3' },
		]);
	});

	it('gives a missing id a generated one, skipping ids that are taken', () => {
		const { ids, changes } = assignSceneIds(
			objects(undefined, 'object-1', '', 'a~2', 'a', 'a'),
		);

		expect(ids).toEqual(['object-2', 'object-1', 'object-3', 'a~2', 'a', 'a~3']);
		expect(changes.map(change => change.from)).toEqual([null, null, 'a']);
	});

	it('copes with no list and with entries that are not objects', () => {
		expect(assignSceneIds(undefined).ids).toEqual([]);
		expect(assignSceneIds([null, 7, { id: 'x' }]).ids).toEqual(['object-1', 'object-2', 'x']);
	});
});
