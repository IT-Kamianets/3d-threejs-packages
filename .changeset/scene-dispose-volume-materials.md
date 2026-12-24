---
'@wawjs/3d-threejs-scene': patch
---

`removeObject()` now disposes the material of a removed volume, not only its geometry. The shared default surface material and materials you supply are left alone.
