import type { PmdRosterEntry } from '../../../../../core/services/database/database.service';
import type { BagRow } from '../../../../../core/services/save/save.service';
import type { PermanentStat } from '../../../../../shared/config/item-registry';
import { logLine, type LogLine } from '../../../../../shared/lib/log-line/log-line';
import { pokemonName } from '../../../../../shared/lib/team/pokemon-nickname';
import { rosterPickerOrder } from '../../../../../shared/lib/team/roster-picker-order';
import { MAX_LEVEL } from '../../../../../shared/types/pokemon';
import { eligibleItems, juiceBarEffect, seedLevel } from '../../../../dungeon/services/stat-item-feed/stat-item-feed';
import type {
    StatItemFeedOutcome,
    StatItemSource,
} from '../../../../dungeon/services/stat-item-feed/stat-item-feed.service';

/**
 * Spinda's Café juice bar (owner 2026-12-09, #6030), the dialog's pure half:
 * which piles it offers, what each roster row says, and the line a feed
 * leaves behind. The rules themselves (what a vitamin, the Life Seed or a
 * raising seed does) are `stat-item-feed.ts`'s, and the writes are
 * `StatItemFeedService`'s; nothing here reads or writes the save.
 */

/** One pile the bar can blend from: an item, where it is kept, and how many can be fed. */
export interface JuiceBarPile {
    itemId: string;
    source: StatItemSource;
    count: number;
}

/** Storage as `SaveService.getStorage` returns it. */
export interface JuiceBarStorageRow {
    itemId: string;
    qty: number;
    lockedQty: number;
}

/** The order the sources of one item are listed in. */
const SOURCE_ORDER: readonly StatItemSource[] = ['bag', 'storage', 'storageLocked'];

/** A source in words, for a pile's second line and the "left" line. */
export const SOURCE_KEYS: Readonly<Record<StatItemSource, string>> = {
    bag: 'story.restaurant.juice_bar.source.bag',
    storage: 'story.restaurant.juice_bar.source.storage',
    storageLocked: 'story.restaurant.juice_bar.source.storageLocked',
};

/** A source as the item pane's heading line ("In your bag"), above the item's name. */
export const SOURCE_WHERE_KEYS: Readonly<Record<StatItemSource, string>> = {
    bag: 'story.restaurant.juice_bar.pane.where.bag',
    storage: 'story.restaurant.juice_bar.pane.where.storage',
    storageLocked: 'story.restaurant.juice_bar.pane.where.storageLocked',
};

/**
 * The source as a glyph on a tile's corner (`PmdItemTileComponent`'s mark),
 * so two piles of one item tell apart at a glance. The words are the
 * tile's label and the pane's, never the glyph alone (WCAG 1.4.1).
 */
export const SOURCE_MARKS: Readonly<Record<StatItemSource, string>> = {
    bag: '🎒',
    storage: '📦',
    storageLocked: '🔒',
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
export function juiceBarPiles(bag: readonly BagRow[], storage: readonly JuiceBarStorageRow[]): JuiceBarPile[] {
    const piles: JuiceBarPile[] = [];
    for (const itemId of eligibleItems) {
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

/** What one copy of a pile's item does, as the line under the pile. */
export function pileEffect(itemId: string): LogLine | null {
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
    const effect = juiceBarEffect(itemId);
    if (!effect) return null;
    if (effect.kind === 'permanent-stat') {
        return logLine('story.restaurant.juice_bar.chip.stat', { stat: logLine(STAT_KEYS[effect.stat]), amount: effect.amount });
    }
    return logLine('story.restaurant.juice_bar.chip.level', { delta: effect.delta });
}

/** Can a press feed more than one copy of this item at once? Vitamins and the Life Seed can; a seed is one at a time. */
export function feedsByTheHandful(itemId: string): boolean {
    return juiceBarEffect(itemId)?.kind === 'permanent-stat';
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
    /** A raising seed for a Pokémon already at `MAX_LEVEL`: still listed, and says why on press. */
    refused: boolean;
}

/**
 * Every roster member as a row, in the picker's order (`rosterPickerOrder`:
 * the party first, then by species name, highest level first).
 *
 * A vitamin or the Life Seed says how far that stat has been boosted so far
 * (`statBoosts`); there is no cap, as there is none in a dungeon, so no row
 * is refused. A Joy or Golden Seed says the level and where it takes it;
 * at `MAX_LEVEL` the row is refused, because the service would spend
 * nothing and do nothing.
 */
export function juiceBarRows(itemId: string, roster: readonly PmdRosterEntry[]): JuiceBarRow[] {
    const effect = juiceBarEffect(itemId);
    return rosterPickerOrder(roster).map(entry => {
        const base = {
            id: entry.id,
            entry,
            name: pokemonName(entry),
            level: entry.level,
            isLeader: entry.partySlot === 0,
            inParty: entry.partySlot >= 0,
        };
        if (effect?.kind === 'permanent-stat') {
            const boost = entry.statBoosts?.[effect.stat] ?? 0;
            const stat = logLine(STAT_KEYS[effect.stat]);
            return {
                ...base,
                fact: logLine('story.restaurant.juice_bar.fact.stat', { stat, boost }),
                chip: logLine('story.restaurant.juice_bar.chip.boost', { stat, boost }),
                refused: false,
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
 * The live-region line a feed leaves: what rose and by how much, and every
 * move a seed's levels taught (into a free slot, through the keep-4 prompt,
 * or turned down). A refusal says why; nothing was spent for one. `who` is
 * the name the row showed, for a refusal (which carries no name of its own).
 */
export function feedLines(outcome: StatItemFeedOutcome, item: string, who: string): LogLine[] {
    switch (outcome.kind) {
        case 'boosted': {
            const stat = logLine(STAT_KEYS[outcome.stat]);
            return [
                outcome.eaten > 1
                    ? logLine('story.restaurant.juice_bar.done.drankMany', { name: outcome.name, item, count: outcome.eaten })
                    : logLine('story.restaurant.juice_bar.done.drank', { name: outcome.name, item }),
                logLine('story.restaurant.juice_bar.done.stat', { stat, amount: outcome.amount }),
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
            return [logLine(REFUSAL_KEYS[outcome.reason], { name: who, item, max: MAX_LEVEL })];
    }
}

const REFUSAL_KEYS: Readonly<Record<Extract<StatItemFeedOutcome, { kind: 'refused' }>['reason'], string>> = {
    unusable: 'story.restaurant.juice_bar.refused.unusable',
    'no-member': 'story.restaurant.juice_bar.refused.noMember',
    missing: 'story.restaurant.juice_bar.refused.missing',
    'level-max': 'story.restaurant.juice_bar.refused.levelMax',
    stale: 'story.restaurant.juice_bar.refused.stale',
};
