// Builds every package into packages/<name>/dist in dependency order (a package is built after the packages it
// imports, because TypeScript reads their dist typings). The packages are found by the glob packages/*, so a new
// package needs no edit here. Release order is the same (scripts/release.mjs).
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packagesDir = path.join(rootDir, 'packages');

const readManifest = folder =>
	JSON.parse(
		readFileSync(path.join(packagesDir, folder, 'package.json'), 'utf8').replace(/^﻿/, ''),
	);

// Folder names of packages/*, sorted so that a package comes after every package of this repository it depends on.
export const sortPackages = () => {
	const folders = readdirSync(packagesDir, { withFileTypes: true })
		.filter(
			entry =>
				entry.isDirectory() &&
				existsSync(path.join(packagesDir, entry.name, 'package.json')),
		)
		.map(entry => entry.name)
		.sort();
	const byName = new Map(folders.map(folder => [readManifest(folder).name, folder]));
	const ordered = [];
	const visiting = new Set();

	const visit = folder => {
		if (ordered.includes(folder)) return;
		if (visiting.has(folder)) throw new Error(`Circular dependency through packages/${folder}`);

		visiting.add(folder);

		const manifest = readManifest(folder);
		const dependencies = {
			...manifest.dependencies,
			...manifest.peerDependencies,
			...manifest.optionalDependencies,
		};

		for (const name of Object.keys(dependencies)) {
			const dependency = byName.get(name);

			if (dependency) visit(dependency);
		}

		visiting.delete(folder);
		ordered.push(folder);
	};

	folders.forEach(visit);

	return ordered;
};

export const packages = sortPackages();

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	// TypeScript runs through Node directly, so no shell is needed on any platform.
	const tsc = path.join(rootDir, 'node_modules', 'typescript', 'bin', 'tsc');

	for (const name of packages) {
		const dir = path.join(packagesDir, name);

		rmSync(path.join(dir, 'dist'), { recursive: true, force: true });
		console.log(`Building @wawjs/${name}`);

		const result = spawnSync(process.execPath, [tsc, '-p', 'tsconfig.build.json'], {
			cwd: dir,
			stdio: 'inherit',
		});

		if (result.status !== 0) process.exit(result.status ?? 1);
	}
}
