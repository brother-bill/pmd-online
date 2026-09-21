/**
 * The dungeon log speaks the player's language (doc 30 §1.7).
 *
 * Every line the turn system produces is a `dungeon.log.*` i18n KEY plus its
 * parameters — never a finished English sentence. The store keeps the pair,
 * and the HUD (chat widget, defeat dialog) resolves it at RENDER time, which
 * is what makes a language switch re-translate scrollback that was written
 * turns ago rather than freezing it in whatever language it was logged in.
 *
 * `shared/` stays Angular-free, so nothing in here can reach ngx-translate:
 * the engine carries an optional `translate` hook for the few places that
 * genuinely need a resolved string in `shared/` (a Phaser floor banner), and
 * everything else hands the key onwards untouched.
 */

/**
 * One interpolation value.
 *
 * Numbers are allowed and are what `{{damage}}`/`{{amount}}` should carry —
 * ngx-translate formats them, so keeping them numeric leaves the door open
 * for locale-aware number formatting without rewriting every call site.
 *
 * A nested `LogLine` is how a line whose parameter is ITSELF translated
 * stays translatable — "{{name}} is now {{tactic}}", where the tactic label
 * is `story.party.tactics.*`. Pre-translating that param at log time would
 * freeze half the sentence in the language it was logged in, which is the
 * exact bug this whole file exists to kill. It is the SAME mechanism, not a
 * second one: nested lines resolve through ngx-translate like any other.
 */
export type LogParamValue = string | number | LogLine;

/** Interpolation values for a log line. */
export type LogParams = Record<string, LogParamValue>;

/** One log line, before translation. */
export interface LogLine {
    readonly key: string;
    readonly params?: LogParams;
}

/** A key resolver — `TranslationService.instant` on the UI side. */
export type Translate = (key: string, params?: Record<string, string | number>) => string;

/**
 * Resolve a line to prose. Nested `LogLine` params resolve first, innermost
 * out, so the whole sentence is in one language. Shared by every renderer
 * (chat log, defeat dialog, test API) and by the engine's own `tr`.
 */
export function translateLine(line: LogLine, translate: Translate): string {
    if (!line.params) return translate(line.key);
    const flat: Record<string, string | number> = {};
    for (const [name, value] of Object.entries(line.params)) {
        flat[name] =
            typeof value === 'object' ? translateLine(value, translate) : value;
    }
    return translate(line.key, flat);
}

/**
 * Build a log line. The params object is dropped when empty so that two
 * lines with the same key compare (and serialise) identically.
 */
export function logLine(key: string, params?: LogParams): LogLine {
    return params && Object.keys(params).length > 0 ? { key, params } : { key };
}

/**
 * Normalise the two shapes `addMessage` accepts — a prebuilt line, or a key
 * and its params — into one line.
 */
export function toLogLine(keyOrLine: string | LogLine, params?: LogParams): LogLine {
    return typeof keyOrLine === 'string' ? logLine(keyOrLine, params) : keyOrLine;
}

/** A sink for log lines. Mirrors `TurnEngineContext.addMessage`. */
export type AddMessage = (key: string | LogLine, params?: LogParams) => void;
