# 3d-threejs-packages: agent guide

`IT-Kamianets/3d-threejs-packages` is the monorepo of the published `@wawjs/3d-threejs-*` packages: the Three.js
(web) counterpart of the Unity packages `3d-unity-*` of the IT Kamianets 3D Engine (3D ITKP). Packages only: no
game, no demo app.

Rule order: `../../AGENTS.md` (workspace), `../../app/AGENTS.md` section 12 (every `@wawjs` package repository),
`../roadmap.md` (3D family, "Three.js packages"), then this file.

## Packages

Layering, from the bottom. A package imports only the ones above it in this table and never one below it;
`3d-threejs-core` imports nothing of ours and nothing depends upward.

| Package                       | What it holds                                                                  | Depends on                    |
| ----------------------------- | ------------------------------------------------------------------------------ | ----------------------------- |
| `@wawjs/3d-threejs-core`      | event bus, logger, service registry, storage; no `three`                       | nothing of ours               |
| `@wawjs/3d-threejs-scene`     | loads and saves scenes described by `3d-scene-schema`                          | core                          |
| `@wawjs/3d-threejs-assets`    | asset loading and caching by `3d-asset-schema`                                 | core (scene if it needs it)   |
| `@wawjs/3d-threejs-save`      | save data by `3d-save-schema`                                                  | core                          |
| `@wawjs/3d-threejs-input`     | input actions and saved key bindings                                           | core                          |

Later: `ui`, `audio`, `character`, cameras, `inventory`, `xr`, `account`, `firebase`, `net`. `update` and the
Netcode based `net` have no direct twin.

## Source of truth

- **Data:** the JSON Schemas of the family are the source of truth: `3d-scene-schema`, `3d-asset-schema`,
  `3d-save-schema`, `3d-inventory-schema`, `3d-network-schema` (folders next to this repository in `3d/`, GitHub
  `IT-Kamianets`). The TypeScript types follow the schemas, so a scene or save made for Unity loads in Three.js
  and the other way round. Unknown fields are kept. Change the schema first, then the types.
- **Behavior:** the Unity packages are the reference (`../3d-unity-*`). Keep the names and semantics where the idea
  carries over, in TypeScript style: camelCase, no `I` prefix on interfaces, no static classes, no C# naming.
  Say in the package `AI.md` where the web differs.

## Versions follow three.js

Package versions are `0.<three minor>.y`: `0.187.x` supports three `0.187`. Every package has the peer
dependency `"three": "^0.187.0"` (in `0.x` a caret means exactly that minor line) and our own packages are
`dependencies` with the same kind of range (`"@wawjs/3d-threejs-core": "^0.187.0"`). `three` is a peer only for
packages that import it; core needs none.

- Between three minors only `patch` (fixes) and `minor` (features) of a package. Never `major`, never `>=`.
- On a new three minor every package is released together as `0.<minor>.0` (for example `0.188.0`), with a
  `BREAKING.md` section each. The version is set by hand in `package.json` (Changesets cannot do it), the peer
  range moves with it, and the internal ranges move to the same minor. Precedent: `react-prime` 19.0.0 in
  `WebArtWork/react-prime` `AGENTS.md`.
- A change to only `README.md` or `AI.md` is a `patch`.

## Build and test

```text
npm install                                  once, at the root (Node 24)
npm run build                                every package into packages/<name>/dist, in dependency order
npm test                                     every spec (vitest, node environment)
npm run typecheck                            strict, reads the sources, no build needed
npm run format:check                         prettier (tabs, single quotes, width 100)
node scripts/release.mjs --dry-run           what the release would publish
npx vitest run packages/<name>               the specs of one package
npm run build -w @wawjs/<name>               one package (its dependencies must be built first)
```

- A package imports another by name (`import { engineLog } from '@wawjs/3d-threejs-core'`), never by path. In
  tests and in the type check the name resolves to the sources of the sibling (`vitest.config.ts` and the `paths`
  of `tsconfig.json` use the glob `@wawjs/3d-threejs-*`), so no build is needed. In `npm run build` it resolves
  through the workspace link to the built `dist`, so a package is built after the ones it depends on:
  `scripts/build.mjs` finds the packages by the glob `packages/*` and orders them by their `dependencies` and
  `peerDependencies`. A new package needs no edit in the root.
- A test file runs in node. A spec that needs the DOM starts with `// @vitest-environment jsdom` (jsdom is
  installed). `three` and `@types/three` 0.187.0 are root devDependencies.
- Specs live next to the code (`src/*.spec.ts`) and are excluded from the build.
- Call `resetEngine()` from core in `afterEach` of specs that touch the shared events, services, log or storage.

## A new package

1. Folder `packages/3d-threejs-<name>/` with `package.json`, `tsconfig.build.json`, `src/index.ts`, `README.md`,
   `AI.md`, `BREAKING.md`, `LICENSE`: copy them from `packages/3d-threejs-core` and change the names. Do not add
   `CHANGELOG.md` (Changesets writes it on the first release).
2. `package.json`: version `0.187.0`, `type: module`, `exports` with `types` and `import`, `sideEffects: false`,
   `files` (`dist`, `README.md`, `AI.md`, `BREAKING.md`, `LICENSE`), `repository` with `directory`,
   `publishConfig.access: public`, `homepage: https://3d.itkamianets.com/packages/<name>`, `engines.node: ">=24"`,
   exact versions for third-party dependencies (`.npmrc` has `save-exact`).
3. Dependencies: `"@wawjs/3d-threejs-core": "^0.187.0"` in `dependencies`, `"three": "^0.187.0"` in
   `peerDependencies` when `three` is imported. Run `npm install` so the lockfile and the workspace link update.
4. The pull request that only adds the new package needs no changeset (CI checks that `packages/<name>/package.json`
   is a new file). The first version is set by hand and published by the owner; then the owner runs
   `npx -y npm@latest trust github @wawjs/<name> --repository IT-Kamianets/3d-threejs-packages --file release.yml
   --allow-publish`.

## Pull requests and releases (agents open them, the owner merges)

1. `git switch master && git pull`, then `git switch -c <type>/<package>-<topic>`.
2. Change, add specs, update `README.md` and `AI.md`. Run `npm run format:check`, `npm run typecheck`,
   `npm run build` and `npm test`.
3. Write `.changeset/<package>-<topic>.md` by hand (see `.changeset/README.md`) for each package whose shipped
   files changed (not for a pull request that only adds a new package).
4. Plain conventional commit (`fix(core): ...`), push, `gh pr create --base master` with the template filled in.
   Commit messages carry no AI trailer.
5. When the pull request is ready, ask Codex to review it by commenting `@codex review` on it. Fix each comment
   or reply with a one-line reason for skipping it.
6. Watch CI to the end (`gh pr checks <n> --watch`). The Preview job publishes pkg.pr.new builds.
7. The owner merges. The Release workflow then opens "chore(release): publish"; merging it publishes the changed
   packages with npm trusted publishing (OIDC, provenance, no token), tags `@wawjs/<name>@<version>` and creates
   a GitHub release. Agents never merge, publish or tag.

Only the first commit of the repository (the bootstrap) went straight to `master`.

## Rules

- TypeScript `strict` with `noUncheckedIndexedAccess`, ESM only with `.js` import specifiers (`NodeNext`), no
  `any`. Prettier: tabs, single quotes, width 100.
- Every export has specs. Public API only through `src/index.ts`.
- Nothing at module load touches `window`, `document` or storage, so packages import safely in Node and tests.
- Writing: plain short sentences. Never the em dash, in code, docs, comments, commit messages or pull requests.
- Never commit secrets, `node_modules`, `dist` or local tool settings.
- One GitHub topic family: `3d-itkp`, `threejs`.

## Layout

```text
packages/<name>/src/        sources and specs
packages/<name>/dist/       build output (tsc), published
scripts/build.mjs           builds every package in dependency order (glob packages/*)
scripts/release.mjs         publishes the versions npm does not have, tags them (run by release.yml)
```
