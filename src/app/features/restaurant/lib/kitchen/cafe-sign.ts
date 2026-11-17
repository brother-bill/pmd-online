import { BALANCE } from '../../../../shared/config/balance.config';
import { filterChatText } from '../../../../shared/lib/chat-filter/chat-filter';

/**
 * The café's name on its sign (doc 45 R18) — the one rule for what a name
 * may be, read by every writer and every reader alike: the Sign field before
 * it commits, the reducer's `sign` host input (so a modified host cannot hang
 * a name the others' machines would not), the lobby's dealt run facts and the
 * save record.
 *
 * A name is 1–`signMaxChars` characters once trimmed (inner runs of
 * whitespace fold to one space), carries no control or bidi-override
 * characters, and passes Team Talk's word filter. EMPTY is not a refusal:
 * it means "Spinda's own name" — the default, which is a translated string
 * (`CAFE_NAME_DEFAULT_KEY`) and so is never stored; a café with no name of
 * its own carries no name at all.
 *
 * Pure and deterministic — it runs inside the machine, on every client.
 */

/** The name a café with none of its own shows (D1): Spinda's Café, in the reader's language. */
export const CAFE_NAME_DEFAULT_KEY = 'story.restaurant.title.name';

export type CafeNameRefusal = 'long' | 'control' | 'filtered';

/** Literal keys, so `validate:story-keys` sees every reason. */
export const CAFE_NAME_REFUSAL_KEYS: Readonly<Record<CafeNameRefusal, string>> = {
    long: 'story.restaurant.sign.refusal.long',
    control: 'story.restaurant.sign.refusal.control',
    filtered: 'story.restaurant.sign.refusal.filtered',
};

export type CafeNameCheck = { ok: true; name: string } | { ok: false; reason: CafeNameRefusal };

/**
 * C0/C1 controls, and the Unicode bidi embeddings, overrides and isolates —
 * a name that can flip the text after it is a name that can mislabel a
 * scoreboard. Zero-width joiners stay: emoji sequences are made of them.
 */
const FORBIDDEN = /[\p{Cc}\u202A-\u202E\u2066-\u2069]/u;

/**
 * `raw` as a sign would hang it — `{ ok: true, name: '' }` for the default —
 * or why it would not. Length counts code points, so an emoji is one
 * character, as a player counts it.
 */
export function checkCafeName(raw: string): CafeNameCheck {
    if (FORBIDDEN.test(raw)) return { ok: false, reason: 'control' };
    const name = raw.trim().replace(/\s+/gu, ' ');
    if (Array.from(name).length > BALANCE.restaurant.run.signMaxChars) return { ok: false, reason: 'long' };
    if (filterChatText(name) !== name) return { ok: false, reason: 'filtered' };
    return { ok: true, name };
}

/**
 * A stored or dealt name, read defensively: the name itself when it is one a
 * sign would hang as-is, otherwise undefined (the default). A name that only
 * became unacceptable later — the word list grew — reads as the default
 * rather than failing whatever carried it.
 */
export function cafeNameOf(raw: unknown): string | undefined {
    if (typeof raw !== 'string') return undefined;
    const check = checkCafeName(raw);
    return check.ok && check.name !== '' && check.name === raw ? check.name : undefined;
}
