/**
 * A language tag `Intl` will take, for anything that formats a number, a date
 * or a list in the player's language.
 *
 * Every formatter here reads the language from `<html lang>`, which
 * `provideDocumentLanguage` keeps equal to the active pack. But the page does
 * not own that attribute alone: a browser's translator or an extension may
 * rewrite it, and one in the field wrote `lang="auto"`. `Intl` throws
 * `RangeError: Invalid language tag: auto` on that, and a formatter in a
 * `computed` or a template took the dialog down with it (PMD-ONLINE-9H,
 * 2026-12-06). So a tag `Intl` refuses becomes the browser's own language,
 * and when that is refused too (or there is none), English.
 */
export function intlLocale(
    tag: string | null | undefined,
    browserLanguage: string | undefined = typeof navigator === 'undefined' ? undefined : navigator.language,
): string {
    return validTag(tag) ?? validTag(browserLanguage) ?? 'en';
}

/** {@link intlLocale} of `<html lang>`: the page's language, as `Intl` will take it. */
export function documentLocale(doc: Document = document): string {
    return intlLocale(doc.documentElement.lang);
}

function validTag(tag: string | null | undefined): string | undefined {
    if (!tag) return undefined;
    try {
        return Intl.getCanonicalLocales(tag)[0];
    } catch {
        return undefined;
    }
}
