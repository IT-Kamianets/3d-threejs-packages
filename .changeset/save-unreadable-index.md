---
'@wawjs/3d-threejs-save': patch
---

A slot index that cannot be read is no longer treated as empty. `save()` now returns `write-failed` and `delete()` returns false without removing anything, so the other slots stay listed.
