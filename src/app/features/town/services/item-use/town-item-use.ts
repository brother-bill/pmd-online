import { getItemDef, type ItemDef } from '../../../../shared/config/item-registry';
import type { PmdRosterEntry } from '../../../../core/services/database/database.service';
import type { ItemSpendStep } from '../../../../core/services/save/save.service';
import { logLine, type LogLine } from '../../../../shared/lib/log-line/log-line';
import { tmTargetFact, type TmLearnability } from '../../../../shared/lib/items/item-target';
import { pokemonName } from '../../../../shared/lib/team/pokemon-nickname';
import { planGummiFeed } from '../../../dungeon/lib/gummi-feed';

/**
 * Using a bag or storage item on a Pokémon in town (owner-approved request
 * from the community list, 2026-12-04: "Eat Gummies and use TMs in Town"),
 * and giving one to a Pokémon to hold (owner, 2026-12-06).
 *
 * Three kinds of item, and only three: a Gummi (`iq-gain`), a TM
 * (`teach-move`) and a held item (category `held`). Each changes ONE
 * roster member for good, which is why they mean the same thing in town
 * as on a floor. Everything else in the bag is
 * about a run (HP, PP, belly, status, stages, a floor's room) and has
 * nothing to act on here. A Gummi's belly is the run's too, so in town it
 * only raises IQ.
 *
 * The rules are the dungeon's own: the IQ gain is `SaveService.gummiGainFor`
 * (the math a Gummi eaten mid-run persists through), a TM is
 * `teachMoveFromTm` (what `ItemUseHandler.teachMove` asks), and a row's TM
 * fact is the bag picker's `tmTargetFact`. A give is Chansey's own
 * (`HeldItemService`), and a Gummi feed of any size is `GummiFeedService`,
 * which Chansey's Feed uses too. Pure and Angular-free; the
 * service writes, the dialog draws.
 */

/** Where the copy comes from: the bag, storage, or storage's locked bin. */
export type TownItemSource = ItemSpendStep['from'];

export type TownUseKind = 'gummi' | 'tm' | 'give';

/** What using this item in town means, or null when it has no use here. */
export function townUseKind(def: ItemDef | undefined): TownUseKind | null {
    switch (def?.effect.kind) {
        case 'iq-gain':
            return 'gummi';
        case 'teach-move':
            return 'tm';
        default:
            return def?.category === 'held' ? 'give' : null;
    }
}

/** Can this item be used on (or given to) a Pokémon from the bag or storage in town? */
export function isTownUsable(itemId: string): boolean {
    return townUseKind(getItemDef(itemId)) !== null;
}

/** Is this a held item, which town gives to a Pokémon to hold rather than uses? */
export function isTownGiveable(itemId: string): boolean {
    return townUseKind(getItemDef(itemId)) === 'give';
}

/**
 * The roster in the order the picker lists it: the party first, by slot
 * (leader, then partner), then everyone else by species name and, within a
 * species, highest level first. Alphabetical so the menu's typeahead finds
 * a name in a register of hundreds.
 */
export function townUseOrder(roster: readonly PmdRosterEntry[]): PmdRosterEntry[] {
    const party = roster.filter(entry => entry.partySlot >= 0).sort((a, b) => a.partySlot - b.partySlot);
    const rest = roster
        .filter(entry => entry.partySlot < 0)
        .sort((a, b) => a.species.localeCompare(b.species) || b.level - a.level);
    return [...party, ...rest];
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
    /** The one fact that decides the pick: the IQ gain, the TM's answer, or what it holds. */
    fact: LogLine;
    /**
     * The item cannot apply here: a TM already known or not learnable, or a
     * held item it cannot take (its own is stuck, or it holds this one
     * already). Still listed.
     */
    refused: boolean;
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
 */
export function townUseRows(
    def: ItemDef,
    roster: readonly PmdRosterEntry[],
    gainFor: (entry: PmdRosterEntry) => number,
    learnable: TmLearnability = {},
    qty = 1,
): TownUseRow[] {
    const effect = def.effect;
    return townUseOrder(roster).map(entry => {
        const base = {
            id: entry.id,
            species: entry.species,
            name: pokemonName(entry),
            level: entry.level,
            isLeader: entry.partySlot === 0,
            inParty: entry.partySlot >= 0,
        };
        if (effect.kind === 'teach-move') {
            const { fact, disabled } = tmTargetFact(effect.move, entry.moves, learnable[entry.id]);
            return { ...base, fact, refused: disabled };
        }
        if (townUseKind(def) === 'give') return { ...base, ...holdFact(def, entry) };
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
 * What a held-item row says: what the Pokémon holds now, and whether it can
 * take this one. A stuck item (doc 30 §1.4) does not come off, and a
 * Pokémon already holding this item has nothing to swap.
 */
function holdFact(def: ItemDef, entry: PmdRosterEntry): { fact: LogLine; refused: boolean } {
    const held = entry.heldItem ? (getItemDef(entry.heldItem)?.name ?? entry.heldItem) : null;
    if (!held) return { fact: logLine('story.town_use.fact.holds_nothing'), refused: false };
    if (entry.heldItemSticky === true) return { fact: logLine('story.town_use.fact.stuck', { item: held }), refused: true };
    if (entry.heldItem === def.id) return { fact: logLine('story.town_use.fact.holds_same', { item: held }), refused: true };
    return { fact: logLine('story.town_use.fact.holds', { item: held }), refused: false };
}

/**
 * The roster entry's PP after a TM, parallel to its new moves (`pp` absent
 * stays absent: fully rested). A replaced slot starts at the new move's
 * own PP, as the dungeon's `PPTracker.replaceMove` does; an appended slot is
 * left off the end, which every reader takes as full.
 */
export function ppAfterTm(
    pp: readonly number[] | undefined,
    forgotIndex: number,
    newMovePp: number,
): number[] | undefined {
    if (!pp) return undefined;
    const next = [...pp];
    if (forgotIndex >= 0 && forgotIndex < next.length) next[forgotIndex] = newMovePp;
    return next;
}
