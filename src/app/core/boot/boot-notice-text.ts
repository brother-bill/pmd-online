import type { GameLanguage } from '../../shared/config/language.config';
import { isRecord } from '../../shared/lib/util/is-record';

/** The `boot_notice` rows `index.html` carries inline (`boot-watch.spec.ts` holds them equal to the packs'). */
export type BootNoticeRow = 'slow' | 'stuck' | 'retry' | 'reload' | 'status_link' | 'step_download' | 'step_start';

/**
 * The words the page itself brought, in `lang`: all there is to say anything
 * with when no language pack came. Null on a page without them (a unit
 * spec, another shell).
 */
export function pageBootText(document: Document, lang: GameLanguage): Readonly<Record<BootNoticeRow, string>> | null {
    const json = document.getElementById('pmd-boot-notice-text')?.textContent;
    if (!json) return null;
    try {
        const table: unknown = JSON.parse(json);
        const rows = isRecord(table) ? table[lang] : null;
        return isRecord(rows) ? (rows as Record<BootNoticeRow, string>) : null;
    } catch {
        return null;
    }
}
