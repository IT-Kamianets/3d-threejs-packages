import { afterEach, describe, expect, it, vi } from 'vitest';
import { Logger, consoleSink, defaultLogLevel, engineLog, type LogEntry } from './log.js';
import { resetEngine } from './reset.js';

const capture = (logger: Logger): LogEntry[] => {
	const entries: LogEntry[] = [];

	logger.sink = entry => entries.push(entry);

	return entries;
};

afterEach(() => {
	resetEngine();
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
});

describe('Logger', () => {
	it('formats a line as [category] message', () => {
		const logger = new Logger();
		const entries = capture(logger);

		logger.info('Network', 'Client 1 joined');

		expect(entries).toEqual([
			{
				level: 'info',
				category: 'Network',
				message: 'Client 1 joined',
				line: '[Network] Client 1 joined',
			},
		]);
	});

	it('drops messages below the minimum level', () => {
		const logger = new Logger();
		const entries = capture(logger);

		logger.minimumLevel = 'warning';
		logger.debug('A', 'd');
		logger.info('A', 'i');
		logger.warning('A', 'w');
		logger.error('A', 'e');

		expect(entries.map(entry => entry.level)).toEqual(['warning', 'error']);
	});

	it('writes nothing at the none level', () => {
		const logger = new Logger();
		const entries = capture(logger);

		logger.minimumLevel = 'none';
		logger.error('A', 'e');

		expect(entries).toEqual([]);
		expect(logger.isEnabled('error')).toBe(false);
		expect(logger.isEnabled('none')).toBe(false);
	});

	it('reports which levels are enabled', () => {
		const logger = new Logger();

		logger.minimumLevel = 'info';

		expect(logger.isEnabled('debug')).toBe(false);
		expect(logger.isEnabled('info')).toBe(true);
		expect(logger.isEnabled('error')).toBe(true);
	});

	it('passes the context through to the sink', () => {
		const logger = new Logger();
		const entries = capture(logger);
		const context = { scene: 1 };

		logger.warning('Scene', 'odd', context);

		expect(entries[0]?.context).toBe(context);
	});

	it('resets the level and the sink', () => {
		const logger = new Logger();

		logger.minimumLevel = 'error';
		logger.sink = () => {};
		logger.reset();

		expect(logger.minimumLevel).toBe(defaultLogLevel());
		expect(logger.sink).toBe(consoleSink);
	});

	it('resetEngine resets the shared logger', () => {
		engineLog.minimumLevel = 'none';
		resetEngine();

		expect(engineLog.minimumLevel).toBe(defaultLogLevel());
	});
});

describe('defaultLogLevel', () => {
	it('is debug while developing and info in production', () => {
		vi.stubEnv('NODE_ENV', 'development');
		expect(defaultLogLevel()).toBe('debug');

		vi.stubEnv('NODE_ENV', 'production');
		expect(defaultLogLevel()).toBe('info');
	});
});

describe('consoleSink', () => {
	it('uses the console method of the level', () => {
		const spies = {
			debug: vi.spyOn(console, 'debug').mockImplementation(() => {}),
			info: vi.spyOn(console, 'info').mockImplementation(() => {}),
			warn: vi.spyOn(console, 'warn').mockImplementation(() => {}),
			error: vi.spyOn(console, 'error').mockImplementation(() => {}),
		};

		consoleSink({ level: 'debug', category: 'A', message: 'm', line: '[A] m' });
		consoleSink({ level: 'info', category: 'A', message: 'm', line: '[A] m' });
		consoleSink({ level: 'warning', category: 'A', message: 'm', line: '[A] m', context: 1 });
		consoleSink({ level: 'error', category: 'A', message: 'm', line: '[A] m' });

		expect(spies.debug).toHaveBeenCalledWith('[A] m');
		expect(spies.info).toHaveBeenCalledWith('[A] m');
		expect(spies.warn).toHaveBeenCalledWith('[A] m', 1);
		expect(spies.error).toHaveBeenCalledWith('[A] m');
	});
});
