import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const root = fileURLToPath(new URL('.', import.meta.url));

// `@wawjs/3d-threejs-<name>` resolves to packages/3d-threejs-<name>/src/index.ts, so the specs of one package
// import a sibling by its name without a build, and a new package needs no edit here.
const alias = readdirSync(new URL('./packages', import.meta.url), { withFileTypes: true })
	.filter(entry => entry.isDirectory())
	.map(entry => ({
		find: new RegExp(`^@wawjs/${entry.name}$`),
		replacement: `${root}packages/${entry.name}/src/index.ts`,
	}));

export default defineConfig({
	resolve: { alias },
	test: {
		// Node by default. A spec that needs the DOM starts with `// @vitest-environment jsdom`.
		environment: 'node',
		globals: true,
		include: ['packages/*/src/**/*.spec.ts'],
	},
});
