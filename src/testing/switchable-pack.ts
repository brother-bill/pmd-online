import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { signal, untracked, type Provider } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { PAGE_LANGUAGE } from '../app/core/services/i18n/page-language';

/**
 * The three REAL packs behind one language a spec can switch, for "the text
 * follows a language switch with the screen open".
 *
 * `instant` reads the language `untracked`, as ngx-translate's plain call
 * does: a component repaints on a switch only because it reads
 * `PAGE_LANGUAGE`, so a spec fails when it stops doing that.
 */
export type PackLanguage = 'en' | 'es' | 'ja';

const ROOT = (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '';
const packs = new Map<PackLanguage, unknown>();

function row(lang: PackLanguage, key: string): string | undefined {
    if (!packs.has(lang)) packs.set(lang, JSON.parse(readFileSync(join(ROOT, `public/i18n/${lang}.json`), 'utf8')));
    let node = packs.get(lang);
    for (const part of key.split('.')) {
        if (typeof node !== 'object' || node === null) return undefined;
        node = (node as Record<string, unknown>)[part];
    }
    return typeof node === 'string' ? node : undefined;
}

/** ngx-translate's `instant` over the real pack: English for a missing row, then the key itself. */
export function packText(lang: PackLanguage, key: string, params?: object): string {
    return (row(lang, key) ?? row('en', key) ?? key).replace(/\{\{\s*(\w+)\s*\}\}/g, (hole, name: string) =>
        String((params as Record<string, unknown> | undefined)?.[name] ?? hole),
    );
}

export function switchablePack(start: PackLanguage) {
    const language = signal<PackLanguage>(start);
    const instant = (key: string, params?: object) => packText(untracked(language), key, params);
    const providers: Provider[] = [
        { provide: TranslationService, useValue: { instant, getCurrentLang: () => untracked(language) } },
        { provide: PAGE_LANGUAGE, useValue: language.asReadonly() },
    ];
    return { language, instant, providers };
}
