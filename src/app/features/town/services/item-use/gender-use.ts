import type { PmdRosterEntry, PmdRunState } from '../../../../core/services/database/database.service';
import { speciesGenders } from '../../../../shared/lib/pokemon-data';
import { logLine, type LogLine } from '../../../../shared/lib/log-line/log-line';

/**
 * Who a Mirror Ribbon can change, and why not (doc 111 §4). Pure: the picker's
 * rows and `GenderItemService` ask the same questions here.
 */

export type Gender = 'M' | 'F';

/** Why this one cannot change now, though its species has both genders. */
export type GenderBlock =
    /** In the party of a run the player saved and left. */
    | 'away'
    /** Its registration with the Guild is on its way, with the gender it had. */
    | 'waiting'
    /** It has been in brobot or Minecraft, which keep a gender of their own for it. */
    | 'travelled';

/** By member id; a member with none is not in it. */
export type GenderBlocks = Readonly<Record<string, GenderBlock>>;

/** Why a use changed nothing. The ribbon is not spent for any of these. */
export type GenderRefusal =
    | 'no-gender'
    | 'male-only'
    | 'female-only'
    | GenderBlock
    /** It joined with a receipt that says its gender, and the player has not registered it yet. */
    | 'can-register'
    | 'signed-out'
    /** The Guild Register gave no answer. */
    | 'offline'
    /** The register has it somewhere else than on the player's team. */
    | 'not-on-team'
    /** The register said no for a reason this build has no words for. */
    | 'not-accepted'
    /** The Pokémon, the save or the account changed while the player was asked. */
    | 'changed';

/** The reason in words, to stand after the Pokémon's name (`story.bag.target.refused`). */
export const GENDER_REFUSAL_LINES: Readonly<Record<GenderRefusal, LogLine>> = {
    'no-gender': logLine('story.town_use.gender.refused.no-gender'),
    'male-only': logLine('story.town_use.gender.refused.male-only'),
    'female-only': logLine('story.town_use.gender.refused.female-only'),
    away: logLine('story.town_use.gender.refused.away'),
    waiting: logLine('story.town_use.gender.refused.waiting'),
    travelled: logLine('story.town_use.gender.refused.travelled'),
    'can-register': logLine('story.town_use.gender.refused.can-register'),
    'signed-out': logLine('story.town_use.gender.refused.signed-out'),
    offline: logLine('story.town_use.gender.refused.offline'),
    'not-on-team': logLine('story.town_use.gender.refused.not-on-team'),
    'not-accepted': logLine('story.town_use.gender.refused.not-accepted'),
    changed: logLine('story.town_use.gender.refused.changed'),
};

/** "male" or "female", inside a sentence. */
export function genderWord(gender: Gender): LogLine {
    return logLine(gender === 'M' ? 'story.town_use.gender.male' : 'story.town_use.gender.female');
}

/** Its species' own refusal: no gender, or only one. Null when it can be both. */
export function speciesGenderRefusal(species: string): GenderRefusal | null {
    const genders = speciesGenders(species);
    if (genders.length > 1) return null;
    if (genders.length === 0) return 'no-gender';
    return genders[0] === 'M' ? 'male-only' : 'female-only';
}

/**
 * What a ribbon may make of it: the other gender. For one whose gender was
 * never recorded (a save from before genders were kept) either, and the
 * player says which.
 */
export function genderTargets({ gender }: Pick<PmdRosterEntry, 'gender'>): readonly Gender[] {
    if (!gender) return ['F', 'M'];
    return [gender === 'M' ? 'F' : 'M'];
}

/** Has it been in another game, as far as this save can tell? The register knows the rest, and refuses it. */
function cameFromAnotherGame({ origin, arrivedAs }: PmdRosterEntry): boolean {
    return origin === 'brobot' || origin === 'minecraft' || arrivedAs !== undefined;
}

/** Everyone in the party of a saved run, but those sent home from it. */
function membersAway(runs: readonly Pick<PmdRunState, 'party' | 'pitParty' | 'sentHome'>[]): ReadonlySet<string> {
    return new Set(runs.flatMap(({ party = [], pitParty = [], sentHome = [] }) =>
        [...party, ...pitParty].map(({ rosterId }) => rosterId).filter(id => !sentHome.includes(id))));
}

/** The blocks of a whole roster. */
export function genderBlocks(
    roster: readonly PmdRosterEntry[],
    runs: readonly Pick<PmdRunState, 'party' | 'pitParty' | 'sentHome'>[],
    waiting: ReadonlySet<string>,
): GenderBlocks {
    const away = membersAway(runs);
    const blocks: Record<string, GenderBlock> = {};
    for (const entry of roster) {
        if (cameFromAnotherGame(entry)) blocks[entry.id] = 'travelled';
        else if (away.has(entry.id)) blocks[entry.id] = 'away';
        else if (waiting.has(entry.id)) blocks[entry.id] = 'waiting';
    }
    return blocks;
}

/** A picker row: what the ribbon does for it, or why it does nothing. */
export function genderFact(entry: PmdRosterEntry, blocks: GenderBlocks): { fact: LogLine; refused: boolean } {
    const refusal = speciesGenderRefusal(entry.species) ?? blocks[entry.id];
    if (refusal) return { fact: GENDER_REFUSAL_LINES[refusal], refused: true };
    const [target] = genderTargets(entry);
    return {
        fact: entry.gender
            ? logLine('story.town_use.gender.fact.becomes', { now: genderWord(entry.gender), next: genderWord(target) })
            : logLine('story.town_use.gender.fact.unrecorded'),
        refused: false,
    };
}
