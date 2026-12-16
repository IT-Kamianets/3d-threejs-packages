import { readFileSync } from 'node:fs';

// The root settings, plus: the bundled schemas and examples are byte copies of the 3d-scene-schema repository (two
// spaces, its own number style), so Prettier must leave them alone. An empty range formats nothing, in `--check`
// and in `--write`.
const root = JSON.parse(readFileSync(new URL('../../.prettierrc', import.meta.url), 'utf8'));

export default {
	...root,
	overrides: [
		{
			files: ['schemas/**/*.json', 'test-fixtures/*.json'],
			options: { rangeStart: 0, rangeEnd: 0 },
		},
	],
};
