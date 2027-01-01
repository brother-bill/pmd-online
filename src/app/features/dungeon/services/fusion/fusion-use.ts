import type { PmdRosterEntry, PmdRunState } from '../../../../core/services/database/database.service';
import { logLine, type LogLine } from '../../../../shared/lib/log-line/log-line';
import { fusionBetween, fusionLinks, fusionsByItem, sameSpecies, type FusionLinks } from '../../../../shared/lib/pokemon-data/fusions';
import { membersAway } from '../../../../shared/lib/team/members-away';
import { pokemonName } from '../../../../shared/lib/team/pokemon-nickname';

/**
 * Who may fuse with whom, and why not (doc 113 §3). Pure: the picker's rows
 * and `FusionService` ask the same questions here, over the same roster.
 */

/** What the questions are asked of. */
export interface FusionTeam {
    readonly roster: readonly PmdRosterEntry[];
    readonly links: FusionLinks<PmdRosterEntry>;
    /** In the party of a run the player saved and left. */
    readonly away: ReadonlySet<string>;
    /** Its registration with the Guild is on its way, under the id it has here. */
    readonly waiting: ReadonlySet<string>;
}

export function fusionTeam(
    roster: readonly PmdRosterEntry[],
    runs: readonly Pick<PmdRunState, 'party' | 'pitParty' | 'sentHome'>[],
    waiting: ReadonlySet<string>,
): FusionTeam {
    return { roster, links: fusionLinks(roster), away: membersAway(runs), waiting };
}

/** A row of the picker: what the item does for this Pokémon, or why it does nothing. */
export interface FusionFact {
    readonly fact: LogLine;
    readonly refused: boolean;
}

/** It changed, or the save did, while the player was asked. */
export const FUSION_CHANGED: LogLine = logLine('story.fusion.refused.changed');

/** Why neither of a pair can be fused now, wherever it stands. */
function busy({ id }: PmdRosterEntry, { away, waiting }: FusionTeam): LogLine | null {
    if (away.has(id)) return logLine('story.fusion.refused.away');
    return waiting.has(id) ? logLine('story.fusion.refused.waiting') : null;
}

/** The species `itemId` fuses `base` with, in the table's order. */
function partnerSpecies(itemId: string, base: PmdRosterEntry): string[] {
    return fusionsByItem(itemId).filter(row => sameSpecies(row.base, base.species)).map(row => row.partner);
}

/** Everyone `itemId` could ever fuse `base` with, whether or not it can now. */
export function fusionPartners(itemId: string, base: PmdRosterEntry, roster: readonly PmdRosterEntry[]): PmdRosterEntry[] {
    const species = partnerSpecies(itemId, base);
    return roster.filter(entry => species.some(name => sameSpecies(name, entry.species)));
}

/** Why `itemId` can neither fuse nor separate `entry` now, or null. */
export function baseRefusal(itemId: string, entry: PmdRosterEntry, team: FusionTeam): LogLine | null {
    const rows = fusionsByItem(itemId);
    if (rows.some(row => sameSpecies(row.forme, entry.species))) return logLine('story.fusion.refused.is-form');
    const species = partnerSpecies(itemId, entry);
    if (species.length === 0) return logLine('story.fusion.refused.not-base', { species: rows[0]?.base ?? '' });
    const partner = team.links.partnerOf.get(entry.id);
    if (partner) {
        if (fusionBetween(entry.species, partner.species)?.itemId !== itemId) {
            return logLine('story.fusion.refused.other-item', { name: pokemonName(partner) });
        }
        return separateRefusal(entry, team);
    }
    const why = busy(entry, team);
    if (why) return why;
    return fusionPartners(itemId, entry, team.roster).length > 0
        ? null
        : logLine('story.fusion.refused.no-partner', { partners: species.join(', ') });
}

/** Why `partner` cannot be taken in now, or null. */
export function partnerRefusal(partner: PmdRosterEntry, team: FusionTeam): LogLine | null {
    const into = team.links.insideOf.get(partner.id);
    if (into) return logLine('story.fusion.refused.taken', { name: pokemonName(into) });
    return busy(partner, team) ?? (partner.partySlot >= 0 ? logLine('story.fusion.refused.in-party') : null);
}

/**
 * Why a fused Pokémon cannot be separated now, or null. Out on a saved run is
 * the one reason there is: never the item, its switch, or a registration.
 */
export function separateRefusal({ id }: Pick<PmdRosterEntry, 'id'>, { away }: FusionTeam): LogLine | null {
    return away.has(id) ? logLine('story.fusion.refused.away') : null;
}

/** The first list's row: who uses the item. */
export function baseFact(itemId: string, entry: PmdRosterEntry, team: FusionTeam): FusionFact {
    const why = baseRefusal(itemId, entry, team);
    if (why) return { fact: why, refused: true };
    const partner = team.links.partnerOf.get(entry.id);
    if (partner) return { fact: logLine('story.fusion.fact.fused', { name: pokemonName(partner) }), refused: false };
    const here = fusionPartners(itemId, entry, team.roster);
    const partners = partnerSpecies(itemId, entry).filter(name => here.some(({ species }) => sameSpecies(species, name)));
    return { fact: logLine('story.fusion.fact.ready', { partners: partners.join(', ') }), refused: false };
}

/** The second list's row: who it fuses with. */
export function partnerFact(base: PmdRosterEntry, partner: PmdRosterEntry, team: FusionTeam): FusionFact {
    const why = partnerRefusal(partner, team);
    if (why) return { fact: why, refused: true };
    return {
        fact: logLine('story.fusion.fact.makes', { form: fusionBetween(base.species, partner.species)?.displayName ?? '' }),
        refused: false,
    };
}
