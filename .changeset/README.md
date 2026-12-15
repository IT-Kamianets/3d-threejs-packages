# Changesets

Every pull request that changes what a package ships adds a file here (`.changeset/<topic>.md`). Its
text becomes the changelog entry for app developers. See `CONTRIBUTING.md`.

```md
---
'@wawjs/3d-threejs-core': patch
---

`engineStorage()` now falls back to memory when `localStorage` throws.
```

`patch` for fixes, `minor` for new exports or options. Never `major`: a new three.js minor is released by
hand as `0.<minor>.0` (see `AGENTS.md`). A pull request that only adds a new package needs no changeset.
