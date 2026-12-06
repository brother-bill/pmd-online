import { checkNameText } from './team-name';

/**
 * A team Pokémon's nickname (`PmdRosterEntry.nickname`, schema v12): what the
 * player calls it, the Explorers of Sky way (owner, 2026-12-06).
 *
 * The rule is the team name's (`checkNameText`): trimmed, inner whitespace
 * folded to one space, no control or bidi-override characters, and nothing
 * Team Talk's word filter would bleep. Only the length differs, 1 to
 * `NICKNAME_MAX_LENGTH`. An EMPTY field is not a refusal here: it clears the
 * nickname, and the Pokémon is called by its species again.
 *
 * The species stays the Pokémon's identity. Sprites, stats, evolution, the
 * register and every species fact read `species`; only the words that NAME
 * this one Pokémon read `pokemonName`. Evolving keeps the nickname, as it
 * does in the mainline games.
 */

/** The longest nickname, in UTF-16 units (the units an input's `maxlength` counts). */
export const NICKNAME_MAX_LENGTH = 10;

export type NicknameRefusal = 'long' | 'control' | 'filtered';

/** Literal keys, so `validate:story-keys` sees every reason. */
export const NICKNAME_REFUSAL_KEYS: Readonly<Record<NicknameRefusal, string>> = {
    long: 'story.nickname.refusal.long',
    control: 'story.nickname.refusal.control',
    filtered: 'story.nickname.refusal.filtered',
};

/** `nickname: null` means "no nickname": the field was left empty. */
export type NicknameCheck = { ok: true; nickname: string | null } | { ok: false; reason: NicknameRefusal };

/** `raw` as the Pokémon would be called, null for no nickname, or why not. */
export function checkNickname(raw: string): NicknameCheck {
    const check = checkNameText(raw, NICKNAME_MAX_LENGTH);
    if (check.ok) return { ok: true, nickname: check.name };
    if (check.reason === 'empty') return { ok: true, nickname: null };
    return { ok: false, reason: check.reason };
}

/** What a nickname-carrying Pokémon is called. */
export interface Nicknamed {
    readonly species: string;
    readonly nickname?: string | null;
}

/**
 * The name to show for one of the player's own Pokémon: its nickname, else
 * its species. A stored nickname that no longer passes the rule (a save
 * edited by hand, a word added to the filter since) is not shown; the
 * species is.
 */
export function pokemonName(entry: Nicknamed): string {
    return validNickname(entry.nickname) ?? entry.species;
}

/**
 * Verdicts already reached, by nickname. `pokemonName` runs in templates and
 * on every combat log line, and the word filter is a pass over a list; the
 * answer for a given string never changes within a build, so it is asked once.
 * Bounded, and pure, so sharing it across spec files is harmless.
 */
const verdicts = new Map<string, boolean>();
const VERDICTS_MAX = 256;

/** The nickname if it is one the rule would accept as it stands, else null. */
export function validNickname(nickname: string | null | undefined): string | null {
    if (!nickname) return null;
    let valid = verdicts.get(nickname);
    if (valid === undefined) {
        const check = checkNickname(nickname);
        valid = check.ok && check.nickname === nickname;
        if (verdicts.size >= VERDICTS_MAX) verdicts.clear();
        verdicts.set(nickname, valid);
    }
    return valid ? nickname : null;
}
