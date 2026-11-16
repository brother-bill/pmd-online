import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
    isEntityRef,
    toLogLine,
    translateLine,
    type LogLine,
    type LogParams,
    type LogParamValue,
} from '../app/features/dungeon/lib/turn-system/log-line';

/**
 * Render a dungeon log line the way the HUD does — through en.json (doc 30
 * §1.7).
 *
 * The engine logs `{ key, params }`, so a spec that asserted on the finished
 * sentence would otherwise have to assert on a key and stop checking the
 * thing it cares about ("did this say the target fainted?"). Resolving here
 * keeps those assertions readable AND makes them stricter: a key with no row
 * in en.json renders as itself and fails the `toContain` it used to pass.
 *
 * Specs run in Node (vitest/jsdom) but are bundled for the browser, so reach
 * `process` through globalThis — a bare `process` fails the bundle step.
 */
const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;

interface Tree {
    [key: string]: Tree | string;
}

let pack: Tree | null = null;
function englishPack(): Tree {
    pack ??= JSON.parse(
        readFileSync(join(nodeProcess?.cwd() ?? '', 'public/i18n/en.json'), 'utf8'),
    ) as Tree;
    return pack;
}

/** ngx-translate's `{{name}}` interpolation, and nothing else. */
function interpolate(template: string, params?: Record<string, string | number>): string {
    return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (whole, name: string) => {
        const value = params?.[name];
        return value === undefined ? whole : String(value);
    });
}

function lookup(key: string): string | null {
    let node: unknown = englishPack();
    for (const part of key.split('.')) {
        if (typeof node !== 'object' || node === null) return null;
        node = (node as Tree)[part];
    }
    return typeof node === 'string' ? node : null;
}

/** One log line as English prose; the key itself when the pack has no row. */
export function logText(key: string | LogLine, params?: LogParams): string {
    return translateLine(toLogLine(key, params), (k, p) => {
        const template = lookup(k);
        return template === null ? k : interpolate(template, p);
    });
}

/** Every line in a collected array, as English prose. */
export function logTexts(lines: readonly LogLine[]): string[] {
    return lines.map(line => logText(line));
}

/**
 * An `AddMessage` sink that appends KEYS to `out` — for the specs whose
 * point is WHICH line was raised, not what it says.
 */
export function pushLogKeys(out: string[]): (key: string | LogLine, params?: LogParams) => void {
    return (key, params) => {
        out.push(toLogLine(key, params).key);
    };
}

/**
 * An `AddMessage` sink that appends English prose to `out`. The spec-side
 * replacement for the old `m => messages.push(m)`.
 */
export function pushLog(out: string[]): (key: string | LogLine, params?: LogParams) => void {
    return (key, params) => {
        out.push(logText(key, params));
    };
}

/**
 * One param as the words it prints: an entity ref (doc 69 §5.1) is its
 * name, anything else itself. For specs that look a line up by WHO it names
 * and do not care which side the name is on.
 */
export function printedParam(value: LogParamValue | undefined): LogParamValue | undefined {
    return value !== undefined && typeof value === 'object' && isEntityRef(value) ? value.name : value;
}

/** A line's param values, each as the words it prints (`printedParam`). */
export function printedParams(line: LogLine): (LogParamValue | undefined)[] {
    return Object.values(line.params ?? {}).map(printedParam);
}

/** A line with every entity ref replaced by its name: the side dropped. */
export function withoutSides(line: LogLine): LogLine {
    if (!line.params) return line;
    const params: LogParams = {};
    for (const [name, value] of Object.entries(line.params)) {
        params[name] = printedParam(value) as LogParamValue;
    }
    return { ...line, params };
}
