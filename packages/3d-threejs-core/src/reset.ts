import { engineEvents } from './events.js';
import { engineLog } from './log.js';
import { engineServices } from './services.js';
import { resetDefaultStorage } from './storage.js';

/**
 * Puts the shared engine state back to how it was at load: no subscribers, no services, the default log level
 * and sink, a fresh default storage. Call it between tests and when a hot reload runs the app again, so nothing
 * leaks (the Unity packages do the same when Play mode starts). Data already in `localStorage` is not touched.
 */
export const resetEngine = (): void => {
	engineEvents.clear();
	engineServices.clear();
	engineLog.reset();
	resetDefaultStorage();
};
