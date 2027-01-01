import { getItemDef, type ItemDef } from '../../../../shared/config/item-registry';
import type { PmdRosterEntry } from '../../../../core/services/database/database.service';
import type { ItemSpendStep } from '../../../../core/services/save/save.service';
import { logLine, type LogLine } from '../../../../shared/lib/log-line/log-line';
import { statLabel } from '../../../../shared/lib/log-line/stat-label';
import { tmTargetFact, type TmLearnability } from '../../../../shared/lib/items/item-target';
import { boostLimit, boostRoom, countedBoost } from '../../../../shared/lib/permanent-boosts/boost-limits';
import { pokemonName } from '../../../../shared/lib/team/pokemon-nickname';
import { rosterPickerOrder } from '../../../../shared/lib/team/roster-picker-order';
import { planGummiFeed } from '../../../dungeon/lib/gummi-feed';
import { LUMINOUS_RIBBON_ID, evolutionFitFor } from '../../../dungeon/lib/progression';
import { fusionLinks } from '../../../../shared/lib/pokemon-data/fusions';
import { baseFact, fusionPartners, partnerFact, type FusionFact, type FusionTeam } from '../../../dungeon/services/fusion/fusion-use';
import { genderFact, type GenderBlocks } from './gender-use';

/**
 * Using a bag or storage item on a Pokémon in town (owner-approved request
 * from the community list, 2026-12-04: "Eat Gummies and use TMs in Town"),
 * and giving one to a Pokémon to hold (owner, 2026-12-06).
 *
 * Six kinds of item, and only six: a Gummi (`iq-gain`), a TM
 * (`teach-move`), a vitamin (a `permanent-stat` drink: Protein, Iron,
 * Calcium, Zinc; owner, 2026-12-22), the Mirror Ribbon (`genderItem`, doc
 * 111; town only), a fusion tool (`formeFusion`, doc 113; town only, and
 * never used up) and any other held item (category `held`). Each
 * changes ONE roster member for good, which is why they mean the same thing
 * in town as on a floor. Almost everything else in the bag is about a run
 * (HP, PP, belly, status, stages, a floor's room) and has nothing to act on
 * here. A Gummi's or a vitamin's belly is the run's too, so in town they
 * only raise IQ or the stat. The Life, Joy and Golden Seeds also last, and
 * outside a dungeon Spinda's Café juice bar is where they are fed.
 *
 * The rules are the dungeon's own: the IQ gain is `SaveService.gummiGainFor`
 * (the math a Gummi eaten mid-run persists through), a TM is
 * `teachMoveFromTm` (what `ItemUseHandler.teachMove` asks), and a row's TM
 * fact is the bag picker's `tmTargetFact`. A give is Chansey's own
 * (`HeldItemService`), a Gummi feed of any size is `GummiFeedService` and a
 * vitamin's is `StatItemFeedService`, which Spinda's Café juice bar uses
 * too. Pure and Angular-free; the service writes, the dialog draws.
 */

/** Where the copy comes from: the bag, storage, or storage's locked bin. */
export type TownItemSource = ItemSpendStep['from'];

export type TownUseKind = 'gummi' | 'tm' | 'vitamin' | 'gender' | 'fuse' | 'give';

/** What using this item in town means, or null when it has no use here. */
export function townUseKind(def: ItemDef | undefined): TownUseKind | null {
    if (def?.genderItem) return 'gender';
    if (def?.formeFusion) return 'fuse';
    switch (def?.effect.kind) {
        case 'iq-gain':
            return 'gummi';
        case 'teach-move':
            return 'tm';
        // The Life Seed raises a stat for good too, but it is a seed, not a vitamin.
        case 'permanent-stat':
            return def.category === 'drink' ? 'vitamin' : null;
        // A lookalike (doc 06 §3.12) acts on a run: a floor's HP, PP, belly,
        // Poké or map. Nothing in town for it to act on, even the Gravelyrock,
        // whose IQ comes with the dungeon's belly.
        case 'lookalike':
            return null;
        default:
            return def?.category === 'held' ? 'give' : null;
    }
}

/** Can this item be used on (or given to) a Pokémon from the bag or storage in town? */
export function isTownUsable(itemId: string): boolean {
    return townUseKind(getItemDef(itemId)) !== null;
}

/** The registry's English name, for a caller with no language to hand. */
function englishItemName(itemId: string): string {
    return getItemDef(itemId)?.name ?? itemId;
}

/** Is this a held item, which town gives to a Pokémon to hold rather than uses? */
export function isTownGiveable(itemId: string): boolean {
    return townUseKind(getItemDef(itemId)) === 'give';
}

/**
 * The roster in the order the picker lists it (`rosterPickerOrder`, which
 * Spinda's Café juice bar shares): the party first, by slot, then everyone
 * else by species name and, within a species, highest level first.
 */
export function townUseOrder(roster: readonly PmdRosterEntry[]): PmdRosterEntry[] {
    return rosterPickerOrder(roster);
}

/** One row of the "Use it on…" picker. */
export interface TownUseRow {
    id: string;
    species: string;
    /** What the team calls it: its nickname, else its species (`pokemonName`). */
    name: string;
    level: number;
    isLeader: boolean;
    inParty: boolean;
    /** The one fact that decides the pick: the IQ gain, the TM's answer, the stat's boost so far, its gender, or what it holds. */
    fact: LogLine;
    /**
     * The item cannot apply here: a TM already known or not learnable, a
     * vitamin for a stat at its limit, a Mirror Ribbon for one that cannot
     * change (`genderFact`), a fusion tool for one that cannot fuse now
     * (`baseFact`, `partnerFact`), or a held item it cannot take (its own is
     * stuck, it holds this one already, or it is the partner inside a
     * fusion). Still listed.
     */
    refused: boolean;
    /**
     * An evolution item or the Luminous Ribbon only: what it does for this
     * Pokémon's evolution at the Luminous Spring (`evolutionNotes`). Empty
     * when it has nothing to say.
     */
    evolution: readonly LogLine[];
}

/** What every row says, whatever the item. */
function rowOf(entry: PmdRosterEntry): Omit<TownUseRow, 'fact' | 'refused'> {
    return {
        id: entry.id,
        species: entry.species,
        name: pokemonName(entry),
        level: entry.level,
        isLeader: entry.partySlot === 0,
        inParty: entry.partySlot >= 0,
        evolution: [],
    };
}

/**
 * A fusion tool's two lists (doc 113 §3). Without `base`, who uses it: every
 * roster member, those it can do something for first, or a player would look
 * for one Kyurem among a thousand. With `base`, everyone of a species it
 * could fuse with, each with why it cannot be that one now.
 */
export function fusionRows(itemId: string, team: FusionTeam, base?: PmdRosterEntry): TownUseRow[] {
    const row = (entry: PmdRosterEntry, fact: FusionFact): TownUseRow => ({ ...rowOf(entry), ...fact });
    if (base) return townUseOrder(fusionPartners(itemId, base, team.roster)).map(entry => row(entry, partnerFact(base, entry, team)));
    const rows = townUseOrder(team.roster).map(entry => row(entry, baseFact(itemId, entry, team)));
    return [...rows.filter(({ refused }) => !refused), ...rows.filter(({ refused }) => refused)];
}

/**
 * Every roster member as a row, in `townUseOrder`. `gainFor` is the IQ a
 * Gummi grants the member (`SaveService.gummiGainFor`); `learnable` the TM
 * learnset answers loaded so far, an absent id reading as "checking".
 *
 * A Gummi is never refused, at any IQ: a dungeon lets a Pokémon eat one at
 * the cap too, and the rule is the same here. `qty` is how many a press
 * feeds; above one, a Gummi row says where that many takes the IQ (and a
 * feed stops at the cap, `planGummiFeed`).
 *
 * A vitamin is refused once the stat is at its limit (`boost-limits.ts`), as
 * it is in a dungeon; before that the row says how far it is.
 *
 * `itemName` names the items `evolutionNotes` lists. `blocks` says who a
 * Mirror Ribbon cannot change now (`GenderItemService.blocks`).
 */
export function townUseRows(
    def: ItemDef,
    roster: readonly PmdRosterEntry[],
    gainFor: (entry: PmdRosterEntry) => number,
    learnable: TmLearnability = {},
    qty = 1,
    itemName: (itemId: string) => string = englishItemName,
    blocks: GenderBlocks = {},
): TownUseRow[] {
    const effect = def.effect;
    const { insideOf } = fusionLinks(roster);
    return townUseOrder(roster).map(entry => {
        const base = rowOf(entry);
        if (effect.kind === 'teach-move') {
            const { fact, disabled } = tmTargetFact(effect.move, entry.moves, learnable[entry.id]);
            return { ...base, fact, refused: disabled };
        }
        if (def.genderItem) return { ...base, ...genderFact(entry, blocks) };
        if (townUseKind(def) === 'give') {
            return { ...base, ...holdFact(def, entry, insideOf.get(entry.id)), evolution: evolutionNotes(def, entry, itemName) };
        }
        if (effect.kind === 'permanent-stat') {
            const saved = entry.statBoosts?.[effect.stat];
            const refused = boostRoom(entry.species, effect.stat, saved) <= 0;
            // The juice bar's own fact for the same item.
            const fact = logLine(
                refused ? 'story.restaurant.juice_bar.fact.statMax' : 'story.restaurant.juice_bar.fact.stat',
                {
                    stat: statLabel(effect.stat),
                    boost: countedBoost(entry.species, effect.stat, saved),
                    most: boostLimit(entry.species, effect.stat),
                },
            );
            return { ...base, fact, refused };
        }
        const iq = entry.iq ?? 0;
        const gain = gainFor(entry);
        if (qty > 1) {
            const plan = planGummiFeed(iq, gain, qty);
            return {
                ...base,
                fact: logLine('story.town_use.fact.iq_many', { iq, gain, count: plan.eaten, after: plan.iqAfter }),
                refused: false,
            };
        }
        return { ...base, fact: logLine('story.town_use.fact.iq', { iq, gain }), refused: false };
    });
}

/**
 * What an evolution item or the Luminous Ribbon means for this Pokémon's
 * evolution (player reports 2026-12-04: tapping the Ribbon did nothing for
 * an Eevee or a Gligar, and nothing said why). Held, it counts at the
 * Luminous Spring as a copy in the bag does (`spendableHeldItem`), so the
 * row says which evolutions it opens now and which once the IQ is there
 * (an Eevee given the Ribbon: Sylveon now, Espeon and Umbreon at IQ 100),
 * or, when it opens none, the items this Pokémon does evolve with. Nothing
 * for a Pokémon whose evolutions take no item at all, or for any other item.
 *
 * Those items go into the line as one joined string, which nothing can
 * translate afterwards, so the caller passes `itemName` in the player's
 * language (the dialog does).
 */
export function evolutionNotes(
    def: ItemDef,
    entry: PmdRosterEntry,
    itemName: (itemId: string) => string = englishItemName,
): LogLine[] {
    if (!def.evolutionItem && def.id !== LUMINOUS_RIBBON_ID) return [];
    const iq = entry.iq ?? 0;
    const fit = evolutionFitFor(entry.species, def.id, entry.level, iq, entry.moves, entry.gender);
    const notes: LogLine[] = [];
    if (fit.ready.length > 0) notes.push(logLine('story.town_use.fact.evolves', { into: fit.ready.join(', ') }));
    if (fit.iq.length > 0) {
        notes.push(
            logLine('story.town_use.fact.evolves_iq', {
                into: fit.iq.map(evo => evo.toSpecies).join(', '),
                need: Math.min(...fit.iq.map(evo => evo.iqReq)),
                iq,
            }),
        );
    }
    if (notes.length === 0 && fit.otherItems.length > 0) {
        const items = fit.otherItems.map(itemName).join(', ');
        notes.push(logLine('story.town_use.fact.not_its_item', { items }));
    }
    return notes;
}

/**
 * What a held-item row says: what the Pokémon holds now, and whether it can
 * take this one. A stuck item (doc 30 §1.4) does not come off, and a
 * Pokémon already holding this item has nothing to swap. What the partner
 * inside a fusion holds stays in its hands (doc 113 §3).
 */
function holdFact(def: ItemDef, entry: PmdRosterEntry, fusedInto?: PmdRosterEntry): { fact: LogLine; refused: boolean } {
    if (fusedInto) return { fact: logLine('story.fusion.refused.taken', { name: pokemonName(fusedInto) }), refused: true };
    const held = entry.heldItem ? (getItemDef(entry.heldItem)?.name ?? entry.heldItem) : null;
    if (!held) return { fact: logLine('story.town_use.fact.holds_nothing'), refused: false };
    if (entry.heldItemSticky === true) return { fact: logLine('story.town_use.fact.stuck', { item: held }), refused: true };
    if (entry.heldItem === def.id) return { fact: logLine('story.town_use.fact.holds_same', { item: held }), refused: true };
    return { fact: logLine('story.town_use.fact.holds', { item: held }), refused: false };
}

