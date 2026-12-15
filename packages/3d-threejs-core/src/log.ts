/** Severity of a log line, lowest first. `none` switches logging off. */
export type LogLevel = 'debug' | 'info' | 'warning' | 'error' | 'none';

const rank: Record<LogLevel, number> = { debug: 0, info: 1, warning: 2, error: 3, none: 4 };

/** One log line as the sink receives it. */
export interface LogEntry {
	level: Exclude<LogLevel, 'none'>;
	category: string;
	message: string;
	/** `[category] message`, the text the default sink prints. */
	line: string;
	/** What the line is about (an object, a scene, an error), passed through untouched. */
	context?: unknown;
}

/** Receives every line that passes the minimum level. Replace it to send logs somewhere else. */
export type LogSink = (entry: LogEntry) => void;

/** The default sink: the matching `console` method, with the context as a second argument when there is one. */
export const consoleSink: LogSink = entry => {
	const method =
		entry.level === 'error' ? 'error' : entry.level === 'warning' ? 'warn' : entry.level;

	if (entry.context === undefined) console[method](entry.line);
	else console[method](entry.line, entry.context);
};

/**
 * The level used until it is set: `debug` while developing, `info` when `process.env.NODE_ENV` is
 * `'production'` (bundlers that replace it give release builds the quiet default).
 */
export const defaultLogLevel = (): LogLevel => {
	const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
		?.env;

	return env?.['NODE_ENV'] === 'production' ? 'info' : 'debug';
};

/**
 * Logging with a category (`'Network'`, `'Input'`) and a minimum level, so a server or a debug build shows more
 * or less without code changes. Lines look like `[Network] Client 1 joined` and go to a pluggable sink.
 */
export class Logger {
	/** Messages below this level are dropped. Starts at {@link defaultLogLevel}. */
	minimumLevel: LogLevel = defaultLogLevel();

	/** Where lines go. Starts as {@link consoleSink}. */
	sink: LogSink = consoleSink;

	/** Puts the minimum level back to {@link defaultLogLevel} and the sink back to {@link consoleSink}. */
	reset(): void {
		this.minimumLevel = defaultLogLevel();
		this.sink = consoleSink;
	}

	/** True when a line of this level would be written. Check it before building an expensive message. */
	isEnabled(level: LogLevel): boolean {
		return level !== 'none' && rank[level] >= rank[this.minimumLevel];
	}

	debug(category: string, message: string, context?: unknown): void {
		this.write('debug', category, message, context);
	}

	info(category: string, message: string, context?: unknown): void {
		this.write('info', category, message, context);
	}

	warning(category: string, message: string, context?: unknown): void {
		this.write('warning', category, message, context);
	}

	error(category: string, message: string, context?: unknown): void {
		this.write('error', category, message, context);
	}

	private write(
		level: Exclude<LogLevel, 'none'>,
		category: string,
		message: string,
		context: unknown,
	): void {
		if (!this.isEnabled(level)) return;

		const entry: LogEntry = { level, category, message, line: `[${category}] ${message}` };

		if (context !== undefined) entry.context = context;

		this.sink(entry);
	}
}

/** The logger every package uses. */
export const engineLog = new Logger();
