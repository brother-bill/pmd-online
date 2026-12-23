import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { enText } from './en-pack';

/**
 * The REAL Spanish pack, for a spec about what a Spanish player reads.
 * `esInstant` is `TranslationService.instant` over it, as the game runs it:
 * a row Spanish lacks reads as its English one.
 */

const ES_PATH = ['public/i18n/es.json', 'apps/pmd-online/public/i18n/es.json']
    .map(path => join(process.cwd(), path))
    .find(existsSync);
if (!ES_PATH) throw new Error(`es.json not found from ${process.cwd()}`);

export const ES_PACK = JSON.parse(readFileSync(ES_PATH, 'utf-8')) as Readonly<Record<string, unknown>>;

/** The Spanish sentence at `key` with `{{ name }}` filled from `params`; throws on a key neither pack has. */
export function esInstant(key: string, params?: Record<string, unknown>): string {
    let node: unknown = ES_PACK;
    for (const part of key.split('.')) {
        node = typeof node === 'object' && node !== null ? (node as Record<string, unknown>)[part] : undefined;
    }
    const text = typeof node === 'string' ? node : enText(key);
    return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_match, name: string) => String(params?.[name] ?? ''));
}
