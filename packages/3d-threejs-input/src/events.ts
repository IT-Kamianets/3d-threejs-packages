import type { ActionKind, InputScheme, Vec2 } from './types.js';

/** Published as `input:action` when an action starts or ends (a button goes down or up, a stick leaves or returns to zero). */
export interface InputActionEvent {
	action: string;
	kind: ActionKind;
	phase: 'started' | 'ended';
	/** Buttons: 1 or 0. Axes: the number. Vectors: the value. */
	value: number | Vec2;
}

/** Published as `input:scheme-changed` when the player starts using another kind of device. */
export interface InputSchemeChangedEvent {
	scheme: InputScheme;
	previous: InputScheme;
}

/** Published as `input:bindings-changed` after a rebind, a reset or a load. `action` is null when every action changed. */
export interface InputBindingsChangedEvent {
	action: string | null;
}

declare module '@wawjs/3d-threejs-core' {
	interface EngineEventMap {
		'input:action': InputActionEvent;
		'input:scheme-changed': InputSchemeChangedEvent;
		'input:bindings-changed': InputBindingsChangedEvent;
	}
}
