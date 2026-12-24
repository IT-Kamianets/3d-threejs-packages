# @wawjs/3d-threejs-save

## 0.187.1

### Patch Changes

- [#5](https://github.com/IT-Kamianets/3d-threejs-packages/pull/5) [`91ba308`](https://github.com/IT-Kamianets/3d-threejs-packages/commit/91ba308342c9974dcd968b456f191ade688eac51) Thanks [@CrackerakiUA](https://github.com/CrackerakiUA)! - A slot index that cannot be read is no longer treated as empty. `save()` now returns `write-failed` and `delete()` returns false without removing anything, so the other slots stay listed.
