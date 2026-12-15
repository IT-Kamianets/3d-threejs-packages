# 3d-threejs-packages

The `@wawjs/3d-threejs-*` packages of the [IT Kamianets 3D Engine](https://3d.itkamianets.com): the Three.js
counterpart of the Unity packages `3d-unity-*`. They read the same JSON Schemas (scene, asset, save, inventory,
network), so a scene or a save made for Unity loads in Three.js and the other way round.

| Package                                              | npm                              | What it does                                          |
| ---------------------------------------------------- | -------------------------------- | ----------------------------------------------------- |
| [`@wawjs/3d-threejs-core`](packages/3d-threejs-core) | `npm i @wawjs/3d-threejs-core`   | Event bus, logger, service registry, storage          |

More packages (`scene`, `assets`, `save`, `input`) follow.

Versions follow three.js: `0.187.x` supports three `0.187`.

Contributing and releases: [CONTRIBUTING.md](CONTRIBUTING.md). Agents: [AGENTS.md](AGENTS.md). License: MIT.
