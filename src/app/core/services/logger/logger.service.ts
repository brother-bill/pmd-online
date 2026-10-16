import { Injectable, InjectionToken, inject } from '@angular/core';
import { environment } from '../../../../environments/environment';

export enum LogLevel {
    OFF = 0,
    ERROR = 1,
    WARN = 2,
    INFO = 3,
    DEBUG = 4,
}

export interface LoggerConfig {
    level: LogLevel;
    useColors: boolean;
}

/**
 * The most verbose level that prints: errors only in the production build,
 * everything in dev and e2e. A token so a spec can pin either.
 */
export const LOG_LEVEL = new InjectionToken<LogLevel>('LOG_LEVEL', {
    providedIn: 'root',
    factory: () => (environment.production ? LogLevel.ERROR : LogLevel.DEBUG),
});

/** Where each level prints. Debug and info share `console.info`, which devtools shows by default. */
const CONSOLE_METHOD: Record<Exclude<LogLevel, LogLevel.OFF>, 'error' | 'warn' | 'info'> = {
    [LogLevel.ERROR]: 'error',
    [LogLevel.WARN]: 'warn',
    [LogLevel.INFO]: 'info',
    [LogLevel.DEBUG]: 'info',
};

const COLOUR: Record<Exclude<LogLevel, LogLevel.OFF>, string> = {
    [LogLevel.ERROR]: 'color: #e83018',
    [LogLevel.WARN]: 'color: #e8a318',
    [LogLevel.INFO]: 'color: #45b3e0',
    [LogLevel.DEBUG]: 'color: #9880ff',
};

/**
 * Console logging with a level gate. Not a crash reporter: a failure that
 * should reach the error tracker goes through `CrashReportService`.
 *
 * The level is checked before anything else, so a filtered call costs a
 * comparison. That matters because `BaseScene` logs every lifecycle step
 * through here on every scene change, production included, and the caller's
 * name is read off a fresh `Error().stack`, which is not cheap.
 */
@Injectable({
    providedIn: 'root',
})
export class LoggerService {
    private config: LoggerConfig = {
        level: inject(LOG_LEVEL),
        useColors: true,
    };

    debug(message: unknown, ...args: unknown[]): void {
        this.log(LogLevel.DEBUG, message, args);
    }

    info(message: unknown, ...args: unknown[]): void {
        this.log(LogLevel.INFO, message, args);
    }

    warn(message: unknown, ...args: unknown[]): void {
        this.log(LogLevel.WARN, message, args);
    }

    error(message: unknown, ...args: unknown[]): void {
        this.log(LogLevel.ERROR, message, args);
    }

    private log(level: Exclude<LogLevel, LogLevel.OFF>, message: unknown, args: unknown[]): void {
        if (level > this.config.level) return;
        // Frames: [0] "Error", [1] log, [2] debug/info/warn/error, [3] the caller.
        const caller = new Error().stack?.split('\n')[3]?.match(/at\s+(.*?)\s+\(/)?.[1] ?? '';
        const method = CONSOLE_METHOD[level];
        if (this.config.useColors) {
            console[method](`%c[${caller}] ${message}`, COLOUR[level], ...args);
        } else {
            console[method](`[${caller}]`, message, ...args);
        }
    }
}
