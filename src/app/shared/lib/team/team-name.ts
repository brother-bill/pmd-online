import { DEFAULT_TEAM_NAME } from '@singularity/pmd-contracts';
import { filterChatText } from '../chat-filter/chat-filter';

/**
 * The rescue team's name (`PmdProfile.teamName`) — the one rule for what a
 * name may be, read by the rename dialog before it commits and by the
 * service that writes it.
 *
 * Every save has carried a name since the M3a save layer, but there was
 * never a step that asked for one: `readOrCreateProfile` stamps
 * `DEFAULT_TEAM_NAME`, and until the rename dialog nothing else ever wrote
 * the field, which is why every player was "Rescue Team" (owner,
 * 2026-10-05). The name leaves this device in four ways, all of them
 * reading the profile: the synced save blob (api-time reads it for the
 * market, the audit and the player card), the published home snapshot,
 * party/world presence, and an SOS posted to the rescue board.
 *
 * A name is 1–`TEAM_NAME_MAX_LENGTH` characters once trimmed (inner runs of
 * whitespace fold to one space), carries no control or bidi-override
 * characters, and passes Team Talk's word filter. Length counts UTF-16
 * units, not code points, on purpose: the home snapshot's sanitiser caps the
 * same field with `slice(0, MAX_NAME_LENGTH)` — which is this constant — and
 * a name the rule accepted must never reach a visitor cut through the middle
 * of an emoji. The input's own `maxlength` counts the same units, so the
 * counter, the field and the rule agree.
 */

/**
 * The longest name, in UTF-16 units. The home snapshot's `MAX_NAME_LENGTH`
 * is defined as this, so the rule and the wire cap cannot drift apart; it
 * lives here rather than there so this module stays free of the furniture
 * and terrain registries the snapshot pulls in.
 */
export const TEAM_NAME_MAX_LENGTH = 32;

/**
 * What `readOrCreateProfile` stamps, what a surface shows for a blank name,
 * and what other players read in place of a name api-time finds unfit.
 */
export { DEFAULT_TEAM_NAME };

/**
 * The story flag the one-time naming prompt leaves behind, whether the
 * player named the team or kept the default. A flag rather than "the name
 * is still the default": a player may keep "Rescue Team" on purpose, and
 * being asked again on every visit to the square would be a nag.
 */
export const TEAM_NAMED_FLAG = 'team-named';

export type TeamNameRefusal = 'empty' | 'long' | 'control' | 'filtered';

/** Literal keys, so `validate:story-keys` sees every reason. */
export const TEAM_NAME_REFUSAL_KEYS: Readonly<Record<TeamNameRefusal, string>> = {
    empty: 'story.team_name.refusal.empty',
    long: 'story.team_name.refusal.long',
    control: 'story.team_name.refusal.control',
    filtered: 'story.team_name.refusal.filtered',
};

export type TeamNameCheck = { ok: true; name: string } | { ok: false; reason: TeamNameRefusal };

/**
 * C0/C1 controls, and the Unicode bidi embeddings, overrides and isolates —
 * a name that can flip the text after it is a name that can mislabel a
 * rescue board. Zero-width joiners stay: emoji sequences are made of them.
 * The same set the café sign refuses (`cafe-sign.ts`).
 */
const FORBIDDEN = /[\p{Cc}\u202A-\u202E\u2066-\u2069]/u;

/** `raw` as the team would be called, or why it would not. */
export function checkTeamName(raw: string): TeamNameCheck {
    return checkNameText(raw, TEAM_NAME_MAX_LENGTH);
}

/**
 * The one name rule, at a given length: the team's name above and a
 * Pokémon's nickname (`pokemon-nickname.ts`) are both this, so a name the
 * Guild refuses for a team it refuses for a Pokémon too. `max` counts UTF-16
 * units, the same units an input's `maxlength` counts.
 */
export function checkNameText(raw: string, max: number): TeamNameCheck {
    if (FORBIDDEN.test(raw)) return { ok: false, reason: 'control' };
    const name = raw.trim().replace(/\s+/gu, ' ');
    if (name === '') return { ok: false, reason: 'empty' };
    if (name.length > max) return { ok: false, reason: 'long' };
    if (filterChatText(name) !== name) return { ok: false, reason: 'filtered' };
    return { ok: true, name };
}

/**
 * Does this save still owe the one-time naming prompt? Only a save that has
 * never been asked AND still answers to the default (or to nothing) — a team
 * that already has a name of its own, from a cloud restore or a previous
 * device, is never asked to pick one.
 */
export function needsTeamNamePrompt(profile: {
    teamName?: string | null;
    storyFlags?: Record<string, boolean> | null;
}): boolean {
    if (profile.storyFlags?.[TEAM_NAMED_FLAG] === true) return false;
    const name = (profile.teamName ?? '').trim();
    return name === '' || name === DEFAULT_TEAM_NAME;
}
