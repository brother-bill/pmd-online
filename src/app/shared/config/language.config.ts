/**
 * The language packs a player can pick (`public/i18n/<code>.json`), in the
 * order Settings → Language lists them. English is the fallback: ngx-translate
 * reads a key the active pack lacks from it, and it is what a first boot
 * gets when the browser prefers none of the others.
 */
export const GAME_LANGUAGES = ['en', 'es', 'ja'] as const;

export type GameLanguage = (typeof GAME_LANGUAGES)[number];

export const DEFAULT_GAME_LANGUAGE: GameLanguage = 'en';

/**
 * Each language's name IN that language (its endonym), never translated:
 * a player stuck in a pack they cannot read has to be able to find their
 * own. The picker marks each one with its `lang` (WCAG 2.2 SC 3.1.2), so a
 * screen reader voices it correctly from inside any other pack.
 */
export const GAME_LANGUAGE_NAMES: Readonly<Record<GameLanguage, string>> = {
    en: 'English',
    es: 'Español',
    ja: '日本語',
};

export function isGameLanguage(value: unknown): value is GameLanguage {
    return typeof value === 'string' && (GAME_LANGUAGES as readonly string[]).includes(value);
}

/**
 * The pack a boot starts in: the player's saved choice when there is one,
 * otherwise the browser's preferred language when the game has it (`'es'`
 * from `es-MX`, the same primary-subtag match ngx-translate's
 * `getBrowserLang()` makes), otherwise English.
 */
export function resolveStartLanguage(
    chosen: GameLanguage | undefined,
    browserLang: string | undefined,
): GameLanguage {
    if (chosen) return chosen;
    const primary = browserLang?.split(/[-_]/)[0]?.toLowerCase();
    return isGameLanguage(primary) ? primary : DEFAULT_GAME_LANGUAGE;
}
