## What changes for apps

<!--
Written for the developers of games and apps that use the packages: what they get, what they need to do.
The changeset repeats it in one or two sentences; that text goes into CHANGELOG.md and the GitHub release.
-->

## Packages

<!-- For example `@wawjs/3d-threejs-core`. -->

## Migration

<!-- Steps apps must take, or "None". A breaking change waits for the next three.js minor and updates BREAKING.md. -->

None.

## How it was tested

<!-- Specs, the pkg.pr.new preview build installed in a game, checks in the browser. -->

## Checklist

- [ ] A changeset describes the change for apps (`.changeset/<topic>.md`), or this pull request releases nothing or only adds a new package.
- [ ] `npm run build`, `npm test` and `npm run typecheck` pass.
- [ ] The package `README.md` and `AI.md` are updated where the API or the setup changed, and `BREAKING.md` for a breaking change.
