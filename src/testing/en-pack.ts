import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The REAL English pack, for a spec that renders against the strings that
 * ship — so a renamed or dropped key fails the spec that shows it, not just
 * `i18n-keys.spec.ts`.
 *
 * Thirty-odd spec files each carried their own copy of this: the
 * two-candidate path (`ng test` and `test:dir` run from the app root, a
 * superproject run from the repo root), a 400 KB parse, and the same
 * dotted-key walk. They import it from here now.
 *
 * One parse per worker, shared by every spec file in it (`isolate: false`,
 * CLAUDE.md), which is why it is frozen all the way down: a spec that
 * mutated it would be a different file's failure. A spec that needs a
 * pack with a key missing builds its own object.
 *
 * Interpolation is NOT shared: the copies disagree on whether an unfilled
 * `{{x}}` reads as empty or stays as the placeholder, and specs assert on
 * both, so each file keeps its own `instant`. `enInstant` is the common
 * one (ngx-translate's own `{{ x }}` spacing, unfilled reads empty).
 */

const EN_PATH = ['public/i18n/en.json', 'apps/pmd-online/public/i18n/en.json']
    .map(path => join(process.cwd(), path))
    .find(existsSync);
if (!EN_PATH) throw new Error(`en.json not found from ${process.cwd()}`);

function deepFreeze<T>(value: T): T {
    if (value && typeof value === 'object') {
        for (const child of Object.values(value)) deepFreeze(child);
        Object.freeze(value);
    }
    return value;
}

export const EN_PACK: Readonly<Record<string, unknown>> = deepFreeze(
    JSON.parse(readFileSync(EN_PATH, 'utf-8')) as Record<string, unknown>,
);

let esPack: Readonly<Record<string, unknown>> | null = null;

/** The REAL Spanish sentence at `key`, `{{ name }}` filled from `params`; throws on a key with no string. */
export function esInstant(key: string, params?: Record<string, unknown>): string {
    esPack ??= deepFreeze(JSON.parse(readFileSync(EN_PATH!.replace(/en\.json$/, 'es.json'), 'utf-8')) as Record<string, unknown>);
    const text = key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], esPack);
    if (typeof text !== 'string') throw new Error(`missing es.json key: ${key}`);
    return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_match, name: string) => String(params?.[name] ?? ''));
}

/** Whatever sits at a dotted key — a string, a namespace object, or `undefined`. */
export function enNode(key: string): unknown {
    let node: unknown = EN_PACK;
    for (const part of key.split('.')) {
        // A sentence has no keys under it: never index into the string.
        if (typeof node !== 'object' || node === null) return undefined;
        node = (node as Record<string, unknown>)[part];
    }
    return node;
}

/** The English sentence at `key`, uninterpolated; throws on a key with no string. */
export function enText(key: string): string {
    const node = enNode(key);
    if (typeof node !== 'string') throw new Error(`missing en.json key: ${key}`);
    return node;
}

/** `enText` with `{{ name }}` filled from `params`; an unfilled one reads empty. */
export function enInstant(key: string, params?: Record<string, unknown>): string {
    return enText(key).replace(/\{\{\s*(\w+)\s*\}\}/g, (_match, name: string) => String(params?.[name] ?? ''));
}
