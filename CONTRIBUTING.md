# Contributing

## Local setup

1. Fork and clone the repository.
2. `npm install` (Node.js 24). The packages are npm workspaces, so they use each other from this checkout.

## Scripts

- `npm run build`: every package into `packages/<name>/dist`, in dependency order.
- `npm test`: the Vitest specs (node; a spec starts with `// @vitest-environment jsdom` when it needs the DOM).
- `npm run typecheck`, `npm run format`, `npm run format:check`.
- `npm run changeset`: add a changeset interactively.

## From pull request to release

1. **Branch** from `master` (`fix/<package>-<topic>`, `feat/<package>-<topic>`).
2. **Change and test.** Add specs next to the code.
3. **Add a changeset** (`.changeset/<package>-<topic>.md`): the packages, the bump and a summary for app
   developers. A pull request that releases nothing but touches package files gets `npx changeset --empty`. A
   pull request that only adds a new package needs none: its first version is set by hand.
4. **Open the pull request** and fill in the template. The title is a conventional commit (`fix(core): ...`).
5. **CI** checks the format and types, builds, tests, checks the changeset and publishes pkg.pr.new previews.
6. **Review and merge** (squash). The changesets wait on `master`.
7. **Release pull request.** The Release workflow opens or updates "chore(release): publish" with the version
   bumps and each package's `CHANGELOG.md`.
8. **Release.** Merging it publishes the changed packages (npm trusted publishing, with provenance), tags them
   (`@wawjs/3d-threejs-core@0.187.1`) and creates a GitHub release per package.

## Versions

Every package is `0.<three minor>.y`: `0.187.x` supports three.js 0.187. Between three minors there are no
breaking releases; `minor` and `patch` are per package. When three.js releases a new minor, all packages are
released together as `0.<minor>.0`, set by hand, with the changes in each package's `BREAKING.md`.

Packages that use each other declare it in `dependencies` with a caret range
(`"@wawjs/3d-threejs-core": "^0.187.0"`). When a package needs a newer feature of another one, change both in the
same pull request with a changeset for each: the release pull request raises the range by itself.
