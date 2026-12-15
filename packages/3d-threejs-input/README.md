# @wawjs/3d-threejs-input

One set of input actions for the IT Kamianets 3D Engine on the web, the counterpart of
[`3d-unity-input`](https://github.com/IT-Kamianets/3d-unity-input). Mouse and keyboard, touch, gamepad and WebXR
controllers all drive the same actions (`select`, `move`, `look`, `jump`), so the rest of your game never reads a
device.

It does not import `three` and needs no rendering framework. It builds on
[`@wawjs/3d-threejs-core`](https://github.com/IT-Kamianets/3d-threejs-packages/tree/master/packages/3d-threejs-core)
for events and saved settings.

```sh
npm i @wawjs/3d-threejs-input
```

## Start

```ts
import { Actions, InputManager } from '@wawjs/3d-threejs-input';

const input = new InputManager(); // listens on window, reads navigator.getGamepads()

renderer.setAnimationLoop(() => {
	input.update(clock.getDelta()); // once per frame

	const move = input.getVector(Actions.move); // x right, y forward, length 0..1
	const look = input.getVector(Actions.look); // degrees this frame: x right, y up
	if (input.wasPressed(Actions.jump)) player.jump();
	if (input.isDown(Actions.select)) player.fire();
});

// when the game ends
input.dispose();
```

Defaults (as in the Unity package):

| Action   | Keyboard and mouse   | Gamepad     | XR controller    | Touch           |
| -------- | -------------------- | ----------- | ---------------- | --------------- |
| `select` | Left mouse button    | RT          | Right trigger    | `select` button |
| `move`   | WASD, arrows         | Left stick  | Left thumbstick  | Virtual stick   |
| `look`   | Mouse (pointer lock) | Right stick | Right thumbstick | Look drag       |
| `jump`   | Space                | A           | A (right)        | `jump` button   |

`sprint`, `crouch` and `interact` are there too. Your own actions are one call:
`input.defineAction({ name: 'shop', kind: 'button', bindings: [{ kind: 'key', code: 'KeyB' }] })`.

## Look is in degrees

The `look` action already holds the rotation for this frame in degrees, the same size on every device: a mouse
moves 0.1 degree per pixel, a touch drag is scaled to a 1080 pixel tall screen so every phone turns the same, a
stick turns 180 degrees a second. Apply your own sensitivity on top. Pass `isPointerLocked` so the mouse turns the
view only while the pointer is locked.

## Touch

The package holds the logic, you draw the widgets. Tell it where the fingers are:

```ts
import { attachTouchRegions } from '@wawjs/3d-threejs-input';

const detach = attachTouchRegions(input.touch, {
	stick: leftHalf, // a finger here starts the move stick
	look: rightHalf, // a drag here turns the view
	buttons: { jump: jumpButton, select: fireButton },
});
```

No elements or styles are created. Call `detach()` when the controls go away.

## Which device is in use

`input.scheme` is `keyboard-mouse`, `touch`, `gamepad` or `xr`: use it to show the right prompts (`describeBinding`
gives labels). It follows the last real use. A stick inside its dead zone, a touch that a browser repeats as a
mouse event, and hand tracking poses never switch it. A Quest browser starts in `xr`.

```ts
input.setXrSession(session); // the session you started with navigator.xr; selects xr, and back when it ends
engineEvents.on('input:scheme-changed', ({ scheme }) => showPrompts(scheme));
```

## Rebinding and saving

```ts
const binding = await input.startRebind(Actions.jump, 'keyboard-mouse'); // next key, Esc cancels (null)
input.resetBindings();
```

Changed keys are saved through the core storage under `input.bindings`. Keys the player saved survive a restart, an
action you add in a later version gets the saved keys, and schemes the player never changed keep your defaults.

## Events

`input:action` (an action started or ended), `input:scheme-changed`, `input:bindings-changed`, on the core
`engineEvents`. Every listener the manager added is removed by `dispose()`.

## Versions

`0.<three minor>.y`: `0.187.x` goes with three.js 0.187. See the repository `AGENTS.md`. For coding agents see
[`AI.md`](./AI.md).
