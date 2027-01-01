import { inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { PAGE_LANGUAGE } from './page-language';

/** The words for a key. A missing key, or one that names a group, gives the key itself. */
export type TextLookup = (key: string, params?: object) => string;

/**
 * The one translation helper, for a component, directive or service whose
 * template or code needs the words themselves:
 *
 *     protected readonly t = injectText();
 *
 * Declare it as the FIRST field of the class. Fields initialize in order, so
 * one above it that calls `this.t()` while it initializes finds nothing.
 *
 * It looks the key up again on every call, but a call alone repaints nothing
 * when the player switches language. `{ live: true }` also reads
 * `PAGE_LANGUAGE`, so a template, a `computed` or an `effect` that calls it
 * runs again on a switch.
 */
export function injectText({ live = false }: { readonly live?: boolean } = {}): TextLookup {
    const translation = inject(TranslationService);
    const language = live ? inject(PAGE_LANGUAGE) : undefined;
    return (key, params) => {
        language?.();
        const value: unknown = translation.instant(key, params);
        return typeof value === 'string' ? value : key;
    };
}
