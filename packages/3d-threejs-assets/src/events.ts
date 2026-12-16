import type { AssetKind } from './types.js';

/** Why a load did not give an asset. */
export type AssetFailureStatus = 'not-found' | 'blocked-source' | 'failed' | 'cancelled';

export interface AssetLoadedEvent {
	id: string;
	kind: AssetKind;
	/** The location it was read from; absent for a material built from values or a placeholder-only model. */
	url?: string;
}

export interface AssetFailedEvent {
	id: string;
	status: AssetFailureStatus;
	reason: string;
}

export interface AssetUnloadedEvent {
	id: string;
}

export interface AssetLibraryAddedEvent {
	libraryId: string;
	added: number;
	skipped: number;
}

// Merged into the shared event map of core, so `engineEvents.on('assets:loaded', ...)` is typed.
declare module '@wawjs/3d-threejs-core' {
	interface EngineEventMap {
		'assets:loaded': AssetLoadedEvent;
		'assets:failed': AssetFailedEvent;
		'assets:unloaded': AssetUnloadedEvent;
		'assets:library-added': AssetLibraryAddedEvent;
	}
}
