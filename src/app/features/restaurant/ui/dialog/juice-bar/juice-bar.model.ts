import type { PmdRosterEntry } from '../../../../../core/services/database/database.service';
import type { BagRow } from '../../../../../core/services/save/save.service';
import { ITEM_REGISTRY, getItemDef, type PermanentStat } from '../../../../../shared/config/item-registry';
import { logLine, type LogLine } from '../../../../../shared/lib/log-line/log-line';
import { pokemonName } from '../../../../../shared/lib/team/pokemon-nickname';
import { rosterPickerOrder } from '../../../../../shared/lib/team/roster-picker-order';
import { boostLimit, boostRoom, countedBoost } from '../../../../../shared/lib/permanent-boosts/boost-limits';
import { MAX_LEVEL } from '../../../../../shared/types/pokemon';
import { isJuiceBarItem, juiceBarEffect, seedLevel } from '../../../../dungeon/services/stat-item-feed/stat-item-feed';
import type {
    StatItemFeedOutcome,
    StatItemSource,
} from '../../../../dungeon/services/stat-item-feed/stat-item-feed.service';
import type { GummiFeedOutcome } from '../../../../dungeon/services/gummi-feed/gummi-feed.service';
import { planGummiFeed } from '../../../../dungeon/lib/gummi-feed';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { MAX_IQ } from '../../../../../shared/lib/pokemon-data';
import { berryCount, planBerryJuice, type BerryPile } from '../../../lib/berry-juice/berry-juice';
import type { BerryJuiceOutcome, BerryJuiceRefusal } from '../../../services/berry-juice/berry-juice.service';

/**
 * Spinda's Café juice bar (owner 2026-12-09, #6030), the dialog's pure half:
 * which piles it offers, what each roster row says, and the line a feed
 * leaves behind. The rules themselves (what a vitamin, the Life Seed or a
 * raising seed does) are `stat-item-feed.ts`'s, and the writes are
 * `StatItemFeedService`'s; nothing here reads or writes the save.
 *
 * Gummis came here from Chansey's register (owner 2026-12-12, #6337): the
 * register's "Feed a Gummi" panel is gone and the bar blends them too. Their
 * rules and writes are `GummiFeedService`'s and `gummi-feed.ts`'s, the same
 * ones the register used, so a Gummi gives the IQ it always gave.
 *
 * Berry juice (owner 2026-12-23, doc 45 §21) is one tile whatever berries it
 * is mixed from. Its rules are `berry-juice.ts`'s and its writes
 * `BerryJuiceService`'s.
 */

/** Is this a Gummi, an item whose effect raises IQ (`iq-gain`)? */
export function isGummi(itemId: string): boolean {
    return getItemDef(itemId)?.effect.kind === 'iq-gain';
}

/**
 * Every item the bar blends, by id, in registry order: the Gummis
 * (`GummiFeedService`) and the vitamins and seeds (`StatItemFeedService`).
 */
export const JUICE_BAR_ITEMS: readonly string[] = Object.keys(ITEM_REGISTRY).filter(
    id => isGummi(id) || isJuiceBarItem(id),
);

/** One pile the bar can blend from: an item, where it is kept, and how many can be fed. */
export interface JuiceBarItemPile {
    itemId: string;
    source: StatItemSource;
    count: number;
}

/**
 * The berry juice: every loose berry on the item shelf, and the mix itself
 * once the player has made one. `itemId` is the berry whose picture it wears.
 */
export interface JuiceBarBerryPile {
    itemId: string;
    source: 'mixed';
    count: number;
}

export type JuiceBarPile = JuiceBarItemPile | JuiceBarBerryPile;

/** Storage as `SaveService.getStorage` returns it. */
export interface JuiceBarStorageRow {
    itemId: string;
    qty: number;
    lockedQty: number;
}

/** The order the sources of one item are listed in. */
const SOURCE_ORDER: readonly StatItemSource[] = ['bag', 'storage', 'storageLocked'];

/** A source in words, for a pile's second line and the "left" line. */
export const SOURCE_KEYS: Readonly<Record<JuiceBarPile['source'], string>> = {
    bag: 'story.restaurant.juice_bar.source.bag',
    storage: 'story.restaurant.juice_bar.source.storage',
    storageLocked: 'story.restaurant.juice_bar.source.storageLocked',
    mixed: 'story.restaurant.juice_bar.berry.source',
};

/** A source as the item pane's heading line ("In your bag"), above the item's name. */
export const SOURCE_WHERE_KEYS: Readonly<Record<JuiceBarPile['source'], string>> = {
    bag: 'story.restaurant.juice_bar.pane.where.bag',
    storage: 'story.restaurant.juice_bar.pane.where.storage',
    storageLocked: 'story.restaurant.juice_bar.pane.where.storageLocked',
    mixed: 'story.restaurant.juice_bar.berry.where',
};

/**
 * The source as a glyph on a tile's corner (`PmdItemTileComponent`'s mark),
 * so two piles of one item tell apart at a glance. The words are the
 * tile's label and the pane's, never the glyph alone (WCAG 1.4.1).
 */
export const SOURCE_MARKS: Readonly<Record<JuiceBarPile['source'], string>> = {
    bag: '🎒',
    storage: '📦',
    storageLocked: '🔒',
    mixed: '',
};

/** A boosted stat's name: the dungeon log's own words for it. */
export const STAT_KEYS: Readonly<Record<PermanentStat, string>> = {
    atk: 'dungeon.log.stat.name.atk',
    def: 'dungeon.log.stat.name.def',
    spAtk: 'dungeon.log.stat.name.spAtk',
    spDef: 'dungeon.log.stat.name.spDef',
    speed: 'dungeon.log.stat.name.speed',
    maxHp: 'dungeon.log.stat.name.maxHp',
};

/**
 * Every pile the bar can blend from, in the registry's item order and, for
 * one item, bag, storage, then the locked bin. A pile with nothing to feed
 * is left off: a bag's stuck copies cannot be fed (the service refuses
 * them), so a bag pile counts only the loose ones.
 */
export function juiceBarPiles(bag: readonly BagRow[], storage: readonly JuiceBarStorageRow[]): JuiceBarItemPile[] {
    const piles: JuiceBarItemPile[] = [];
    for (const itemId of JUICE_BAR_ITEMS) {
        const bagRow = bag.find(row => row.itemId === itemId);
        const storageRow = storage.find(row => row.itemId === itemId);
        const counts: Record<StatItemSource, number> = {
            bag: bagRow ? Math.max(0, bagRow.qty - bagRow.stickyQty) : 0,
            storage: storageRow?.qty ?? 0,
            storageLocked: storageRow?.lockedQty ?? 0,
        };
        for (const source of SOURCE_ORDER) {
            if (counts[source] > 0) piles.push({ itemId, source, count: counts[source] });
        }
    }
    return piles;
}

/** The item shelf's one berry tile, over every loose berry; null with none. */
export function berryJuicePile(berries: readonly BerryPile[]): JuiceBarBerryPile | null {
    return berries.length > 0 ? { itemId: berries[0].itemId, source: 'mixed', count: berryCount(berries) } : null;
}

/** What every `berriesPerIq` berries do, in words and as a tile's chip. */
export const BERRY_EFFECT: LogLine = logLine('story.restaurant.juice_bar.berry.effect', { need: BALANCE.berryJuice.berriesPerIq });
export const BERRY_CHIP: LogLine = logLine('story.restaurant.juice_bar.berry.chip', { need: BALANCE.berryJuice.berriesPerIq });

/**
 * A Gummi's fixed IQ (Wonder Gummi, Nectar), or null when it depends on
 * the eater's type (`SaveService.gummiGainFor`).
 */
function flatIq(itemId: string): number | null {
    const effect = getItemDef(itemId)?.effect;
    return effect?.kind === 'iq-gain' && effect.flat !== undefined ? effect.flat : null;
}

/** What one copy of a pile's item does, as the line under the pile. */
export function pileEffect(itemId: string): LogLine | null {
    if (isGummi(itemId)) {
        const flat = flatIq(itemId);
        return flat === null
            ? logLine('story.restaurant.juice_bar.effect.iq')
            : logLine('story.restaurant.juice_bar.effect.iqFlat', { amount: flat });
    }
    const effect = juiceBarEffect(itemId);
    if (!effect) return null;
    if (effect.kind === 'permanent-stat') {
        return logLine('story.restaurant.juice_bar.effect.stat', {
            stat: logLine(STAT_KEYS[effect.stat]),
            amount: effect.amount,
        });
    }
    return logLine('story.restaurant.juice_bar.effect.level', { delta: effect.delta });
}

/**
 * What one copy does, short enough for a tile's line under the name
 * ("▲ Attack +1", "▲ Lv. +5"). The pane says it in a sentence (`pileEffect`).
 */
export function pileChip(itemId: string): LogLine | null {
    if (isGummi(itemId)) {
        const flat = flatIq(itemId);
        return flat === null
            ? logLine('story.restaurant.juice_bar.chip.iqItem')
            : logLine('story.restaurant.juice_bar.chip.iqFlat', { amount: flat });
    }
    const effect = juiceBarEffect(itemId);
    if (!effect) return null;
    if (effect.kind === 'permanent-stat') {
        return logLine('story.restaurant.juice_bar.chip.stat', { stat: logLine(STAT_KEYS[effect.stat]), amount: effect.amount });
    }
    return logLine('story.restaurant.juice_bar.chip.level', { delta: effect.delta });
}

/**
 * Can a press feed more than one copy of this item at once? Gummis,
 * vitamins and the Life Seed can (a Gummi feed stops at the IQ cap,
 * `planGummiFeed`); a raising seed is one at a time.
 */
export function feedsByTheHandful(itemId: string): boolean {
    return isGummi(itemId) || juiceBarEffect(itemId)?.kind === 'permanent-stat';
}

/** One row of the "who drinks it?" list. */
export interface JuiceBarRow {
    id: string;
    /** The roster entry itself, for the tile's face (portrait, coat, star, held item). */
    entry: PmdRosterEntry;
    /** What the team calls it (`pokemonName`). */
    name: string;
    level: number;
    isLeader: boolean;
    inParty: boolean;
    /** The one fact that decides the pick: the stat's boost so far, or the level. */
    fact: LogLine;
    /** The same fact, short enough for the tile's line under the name. */
    chip: LogLine;
    /**
     * Still listed, and says why on press: a raising seed for a Pokémon
     * already at `MAX_LEVEL`, a vitamin or Life Seed for a stat at its limit,
     * or a Gummi that gives this Pokémon no IQ.
     */
    refused: boolean;
}

/** What the bar needs to know about a Gummi and one Pokémon: `GummiFeedService.gainFor`. */
export type GummiGainFor = (entry: PmdRosterEntry, itemId: string) => number;

/**
 * Every roster member as a row, in the picker's order (`rosterPickerOrder`:
 * the party first, then by species name, highest level first).
 *
 * A vitamin or the Life Seed says how far that stat has been boosted, out of
 * the most this species takes (`boost-limits.ts`); at that limit the row is
 * refused. A Joy or Golden Seed says the level and where it takes it;
 * at `MAX_LEVEL` the row is refused, because the service would spend
 * nothing and do nothing.
 *
 * A Gummi says the IQ now and where `qty` of them takes it (`planGummiFeed`,
 * which stops at the cap), with the gain one gives this Pokémon
 * (`gainFor`). It is never refused at any IQ, as the register's feed never
 * was: a dungeon lets a Pokémon eat one at the cap too. Only a Gummi that
 * gives nothing at all (no species data) is refused.
 */
export function juiceBarRows(
    itemId: string,
    roster: readonly PmdRosterEntry[],
    gainFor: GummiGainFor = () => 0,
    qty = 1,
): JuiceBarRow[] {
    const effect = juiceBarEffect(itemId);
    const gummi = isGummi(itemId);
    return rosterPickerOrder(roster).map(entry => {
        const base = {
            id: entry.id,
            entry,
            name: pokemonName(entry),
            level: entry.level,
            isLeader: entry.partySlot === 0,
            inParty: entry.partySlot >= 0,
        };
        if (gummi) {
            const iq = entry.iq ?? 0;
            const gain = gainFor(entry, itemId);
            if (gain <= 0) {
                const fact = logLine('story.restaurant.juice_bar.fact.unusable');
                return { ...base, fact, chip: fact, refused: true };
            }
            const plan = planGummiFeed(iq, gain, qty);
            return {
                ...base,
                fact: logLine('story.restaurant.juice_bar.fact.iq', { iq, after: plan.iqAfter, gain }),
                chip: logLine('story.restaurant.juice_bar.chip.iq', { iq, gain }),
                refused: false,
            };
        }
        if (effect?.kind === 'permanent-stat') {
            const saved = entry.statBoosts?.[effect.stat];
            const boost = countedBoost(entry.species, effect.stat, saved);
            const most = boostLimit(entry.species, effect.stat);
            const stat = logLine(STAT_KEYS[effect.stat]);
            const refused = boostRoom(entry.species, effect.stat, saved) <= 0;
            return {
                ...base,
                fact: logLine(
                    refused ? 'story.restaurant.juice_bar.fact.statMax' : 'story.restaurant.juice_bar.fact.stat',
                    { stat, boost, most },
                ),
                chip: logLine('story.restaurant.juice_bar.chip.boost', { stat, boost, most }),
                refused,
            };
        }
        if (effect?.kind === 'level-change') {
            if (entry.level >= MAX_LEVEL) {
                const fact = logLine('story.restaurant.juice_bar.fact.levelMax', { max: MAX_LEVEL });
                return { ...base, fact, chip: fact, refused: true };
            }
            const fact = logLine('story.restaurant.juice_bar.fact.level', {
                level: entry.level,
                after: seedLevel(entry.level, effect.delta),
            });
            return { ...base, fact, chip: fact, refused: false };
        }
        const fact = logLine('story.restaurant.juice_bar.fact.unusable');
        return { ...base, fact, chip: fact, refused: true };
    });
}

/**
 * Every roster member as a row for a juice of `berries` berries: the IQ now
 * and where the juice takes it. At the IQ cap the row is refused, because it
 * would do nothing.
 */
export function berryJuiceRows(berries: number, roster: readonly PmdRosterEntry[]): JuiceBarRow[] {
    return rosterPickerOrder(roster).map(entry => {
        const iq = entry.iq ?? 0;
        const { gain } = planBerryJuice(iq, berries);
        const refused = iq >= MAX_IQ;
        const max = logLine('story.restaurant.juice_bar.berry.member.max', { max: MAX_IQ });
        return {
            id: entry.id,
            entry,
            name: pokemonName(entry),
            level: entry.level,
            isLeader: entry.partySlot === 0,
            inParty: entry.partySlot >= 0,
            fact: refused ? max : logLine('story.restaurant.juice_bar.berry.member.fact', { iq, after: iq + gain }),
            chip: refused ? max : logLine('story.restaurant.juice_bar.chip.iq', { iq, gain }),
            refused,
        };
    });
}

/** The live-region line a berry juice leaves, or why it was not drunk. */
export function berryJuiceLines(outcome: BerryJuiceOutcome, who: string): LogLine[] {
    if (outcome.kind === 'refused') {
        const { berriesPerIq: need, berriesPerDay: max } = BALANCE.berryJuice;
        return [logLine(BERRY_REFUSAL_KEYS[outcome.reason], { name: who, need, max })];
    }
    const { name, used, gain, iq, skills } = outcome;
    return [
        logLine('story.restaurant.juice_bar.berry.drank', { name }),
        logLine('story.restaurant.juice_bar.done.iq', { gain, iq }),
        ...skillLine(skills),
        logLine('story.restaurant.juice_bar.berry.used', { count: used }),
    ];
}

const BERRY_REFUSAL_KEYS: Readonly<Record<BerryJuiceRefusal, string>> = {
    'too-few': 'story.restaurant.juice_bar.berry.refused.few',
    'no-member': 'story.restaurant.juice_bar.refused.noMember',
    'iq-max': 'story.restaurant.juice_bar.berry.refused.iqMax',
    'day-limit': 'story.restaurant.juice_bar.berry.refused.day',
    missing: 'story.restaurant.juice_bar.berry.refused.missing',
    stale: 'story.restaurant.juice_bar.berry.refused.stale',
};

/** The IQ skills a feed unlocked, when it did. */
function skillLine(skills: readonly string[]): LogLine[] {
    if (skills.length === 0) return [];
    const key = skills.length === 1 ? 'story.gummi_feed.skill_one' : 'story.gummi_feed.skill_many';
    return [logLine(key, { skills: skills.join(', ') })];
}

/**
 * The live-region line a feed leaves: what rose and by how much, and every
 * move a seed's levels taught (into a free slot, through the keep-4 prompt,
 * or turned down). A refusal says why; nothing was spent for one. `who` is
 * the name the row showed, for a refusal (which carries no name of its own).
 */
export function feedLines(outcome: StatItemFeedOutcome, item: string, who: string, itemId = ''): LogLine[] {
    switch (outcome.kind) {
        case 'boosted': {
            const stat = logLine(STAT_KEYS[outcome.stat]);
            return [
                outcome.eaten > 1
                    ? logLine('story.restaurant.juice_bar.done.drankMany', { name: outcome.name, item, count: outcome.eaten })
                    : logLine('story.restaurant.juice_bar.done.drank', { name: outcome.name, item }),
                logLine('story.restaurant.juice_bar.done.stat', { stat, amount: outcome.amount }),
                ...(outcome.eaten < outcome.asked
                    ? [logLine('story.restaurant.juice_bar.done.statStopped', { stat, count: outcome.eaten })]
                    : []),
            ];
        }
        case 'leveled':
            return [
                logLine('story.restaurant.juice_bar.done.drank', { name: outcome.name, item }),
                logLine('story.restaurant.juice_bar.done.level', { before: outcome.levelBefore, after: outcome.levelAfter }),
                ...outcome.learned.map(move => logLine('story.restaurant.juice_bar.done.learned', { name: outcome.name, move })),
                ...outcome.replaced.map(({ forgot, move }) =>
                    logLine('story.restaurant.juice_bar.done.replaced', { name: outcome.name, forgot, move }),
                ),
                ...outcome.kept.map(move => logLine('story.restaurant.juice_bar.done.kept', { name: outcome.name, move })),
            ];
        case 'refused':
            return [logLine(REFUSAL_KEYS[outcome.reason], { name: who, item, max: MAX_LEVEL, ...statParam(itemId) })];
    }
}

/**
 * The live-region line a Gummi feed leaves, in the bar's words: who drank
 * how many, the IQ it rose by and came to, then the IQ skills learned and
 * why it stopped short or that the cap is reached (the register's summary,
 * `describeGummiFeed`, owner 2026-12-06: one summary, never a line per Gummi).
 */
export function gummiFeedLines(outcome: GummiFeedOutcome, item: string, who: string): LogLine[] {
    if (outcome.kind === 'refused') {
        return [logLine(GUMMI_REFUSAL_KEYS[outcome.reason], { name: who, item, max: MAX_LEVEL })];
    }
    const { name, eaten, gain, iq, skills } = outcome;
    const lines = [
        eaten > 1
            ? logLine('story.restaurant.juice_bar.done.drankMany', { name, item, count: eaten })
            : logLine('story.restaurant.juice_bar.done.drank', { name, item }),
        logLine('story.restaurant.juice_bar.done.iq', { gain, iq }),
        ...skillLine(skills),
    ];
    if (eaten < outcome.asked) lines.push(logLine('story.gummi_feed.stopped', { count: eaten }));
    else if (outcome.atCap) lines.push(logLine('story.gummi_feed.at_cap'));
    return lines;
}

/** The stat a vitamin or the Life Seed raises, for the lines that name it. */
export function statParam(itemId: string): { stat?: LogLine } {
    const effect = juiceBarEffect(itemId);
    return effect?.kind === 'permanent-stat' ? { stat: logLine(STAT_KEYS[effect.stat]) } : {};
}

const GUMMI_REFUSAL_KEYS: Readonly<Record<Extract<GummiFeedOutcome, { kind: 'refused' }>['reason'], string>> = {
    unusable: 'story.restaurant.juice_bar.refused.noIq',
    'no-member': 'story.restaurant.juice_bar.refused.noMember',
    missing: 'story.restaurant.juice_bar.refused.missing',
};

const REFUSAL_KEYS: Readonly<Record<Extract<StatItemFeedOutcome, { kind: 'refused' }>['reason'], string>> = {
    unusable: 'story.restaurant.juice_bar.refused.unusable',
    'no-member': 'story.restaurant.juice_bar.refused.noMember',
    missing: 'story.restaurant.juice_bar.refused.missing',
    'level-max': 'story.restaurant.juice_bar.refused.levelMax',
    'stat-max': 'story.restaurant.juice_bar.refused.statMax',
    stale: 'story.restaurant.juice_bar.refused.stale',
};
