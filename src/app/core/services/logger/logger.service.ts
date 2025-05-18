import { Injectable } from '@angular/core';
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

@Injectable({
    providedIn: 'root',
})
export class LoggerService {
    private config: LoggerConfig = {
        level: environment.production ? LogLevel.ERROR : LogLevel.DEBUG,
        useColors: true,
    };

    debug(message: any, ...args: any[]): void {
        // Get the name of the class that called debug()
        const caller =
            new Error().stack?.split('\n')[2]?.match(/at\s+(.*?)\s+\(/)?.[1] ??
            '';
        this.log(LogLevel.DEBUG, message, 'color: #9880ff', args, caller);
    }

    info(message: any, ...args: any[]): void {
        const caller =
            new Error().stack?.split('\n')[2]?.match(/at\s+(.*?)\s+\(/)?.[1] ??
            '';
        this.log(LogLevel.INFO, message, 'color: #45b3e0', args, caller);
    }

    warn(message: any, ...args: any[]): void {
        const caller =
            new Error().stack?.split('\n')[2]?.match(/at\s+(.*?)\s+\(/)?.[1] ??
            '';
        this.log(LogLevel.WARN, message, 'color: #e8a318', args, caller);
    }

    error(message: any, ...args: any[]): void {
        const caller =
            new Error().stack?.split('\n')[2]?.match(/at\s+(.*?)\s+\(/)?.[1] ??
            '';
        this.log(LogLevel.ERROR, message, 'color: #e83018', args, caller);
    }

    private log(
        level: LogLevel,
        message: any,
        color: string,
        args: any[] = [],
        caller: string,
    ): void {
        if (level <= this.config.level) {
            // const timestamp = new Date().toISOString();
            if (this.config.useColors) {
                console.log(`%c[${caller}] ${message}`, color, ...args);
            } else {
                console.log(`[${caller}]`, message, ...args);
            }
        }
    }
}
