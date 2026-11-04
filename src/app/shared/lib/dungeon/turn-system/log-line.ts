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
export type LogParamValue = string | number | LogLine | LogEntityRef;

/**
 * Which side a named Pokémon is on, from the reader's point of view (doc 69
 * §5.1). The HUD colours an entity segment by it: `self` is the local
 * player's own Pokémon (the leader), `ally` a teammate on this client, `foe`
 * a wild or hostile Pokémon, `peer` another player's Pokémon in a party run,
 * `neutral` anyone else (a shopkeeper, a client to escort).
 */
export type LogSide = 'self' | 'ally' | 'foe' | 'peer' | 'neutral';

export const LOG_SIDES: readonly LogSide[] = ['self', 'ally', 'foe', 'peer', 'neutral'];

/**
 * A named entity as a param (doc 69 §5.1): the name it prints and the side
 * it is on. Additive: a call site that still passes the bare name string
 * renders the same words, just without the side colour. Like a number, it is
 * not translated (species names come from the registries).
 */
export interface LogEntityRef {
    readonly ref: LogSide;
    readonly name: string;
}

/**
 * What kind of moment a line reports (doc 69 §5.1): `hit` (someone struck a
 * foe), `hurt` (your side took damage), `heal`, `status`, `levelUp`,
 * `reward` (an item, money, a recruit), `danger` (hunger, a teammate down, a
 * trap) and `info`. Derived from the key by `toneOf` (`log-tone.ts`); lives
 * here only so `LogLine.tone` can name it without an import cycle.
 */
export type LogTone = 'hit' | 'hurt' | 'heal' | 'status' | 'levelUp' | 'reward' | 'danger' | 'info';

export const LOG_TONE_NAMES: readonly LogTone[] = [
    'hit',
    'hurt',
    'heal',
    'status',
    'levelUp',
    'reward',
    'danger',
    'info',
];

/** Build an entity ref param. */
export function entityRef(ref: LogSide, name: string): LogEntityRef {
    return { ref, name };
}

/** True for the entity-ref variant of a param (as opposed to a nested line). */
export function isEntityRef(value: LogParamValue): value is LogEntityRef {
    return typeof value === 'object' && 'ref' in value;
}

/** Interpolation values for a log line. */
export type LogParams = Record<string, LogParamValue>;

/** One log line, before translation. */
export interface LogLine {
    readonly key: string;
    readonly params?: LogParams;
    /**
     * An explicit tone for this line (doc 69 §5.1), overriding the one
     * `toneOf` derives from the key family. Almost every call site leaves it
     * out.
     */
    readonly tone?: LogTone;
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
        flat[name] = paramText(value, translate);
    }
    return translate(line.key, flat);
}

/** One param as the text it prints: a ref prints its name, a line resolves. */
export function paramText(value: LogParamValue, translate: Translate): string | number {
    if (typeof value !== 'object') return value;
    return isEntityRef(value) ? value.name : translateLine(value, translate);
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
