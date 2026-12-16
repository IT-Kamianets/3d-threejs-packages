declare module '@wawjs/3d-threejs-core' {
	interface EngineEventMap {
		'save:saved': { gameId: string; slot: string; payloadVersion: number; savedAt: string };
		'save:loaded': {
			gameId: string;
			slot: string;
			payloadVersion: number;
			/** The payload version found in the file, when a migration ran. */
			migratedFrom?: number;
		};
		'save:corrupt': { gameId: string; slot: string; reason: string };
		'save:failed': { gameId: string; slot: string; reason: string };
		'save:deleted': { gameId: string; slot: string };
	}
}

export {};
