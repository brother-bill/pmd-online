import { getItemDef, isFormeItem, type ItemCategoryId, type ItemDef } from '../../../../shared/config/item-registry';
import { logLine, type LogEntityRef, type LogLine } from '../../../../shared/lib/log-line/log-line';
import { isEnemy } from './entity-queries';
import type { DungeonEntity } from './entity-types';

/**
 * Take (ticket #3111): a party member's held item goes back into the bag,
 * the mirror of Give (doc 06 §3.5). The owner gave an item by accident in a
 * playtest (2026-10-27) and had no way to undo it.
 *
 * The rules live here, as one pure function, so the engine's take, the
 * queued-action drop check and the ground menu's greyed-out row all refuse
 * on the same thing (the same pattern as `leaderSwitchRefusal`).
 */
export type HeldTakeRefusal = 'nothing-held' | 'stuck' | 'bag-full';

export interface HeldTakeRequest {
    /** The holder's live held item; null or absent when its hands are empty. */
    heldItem: string | null | undefined;
    /** Glued on by a Sticky Trap (doc 30 §1.4): it does not come off. */
    sticky: boolean | undefined;
    /** `DungeonTurnStore.hasRoomFor(heldItem)`: would the bag take one more? */
    bagHasRoom: boolean;
}

/** Why a take cannot happen, or null when it can. */
export function heldTakeRefusal(req: HeldTakeRequest): HeldTakeRefusal | null {
    if (!req.heldItem) return 'nothing-held';
    if (req.sticky) return 'stuck';
    if (!req.bagHasRoom) return 'bag-full';
    return null;
}

/** What a refusal's log line names: the holder and the bag's slot count. */
export interface HeldTakeLineContext {
    /** The holder's species name, or its side-tagged ref (doc 69 §5.1). */
    name: string | LogEntityRef;
    /** The held item's registry id (absent for 'nothing-held'). */
    heldItem?: string | null;
    /** Bag slots in use (`DungeonTurnStore.inventorySlots`). */
    used: number;
    /** The bag's slot cap (`DungeonTurnStore.bagCap`). */
    max: number;
}

/**
 * The combat log's line for a refusal. A stuck item says what Give already
 * says about one (`dungeon.log.item.stuck-held`), so the two verbs agree.
 */
export function heldTakeRefusalLogLine(refusal: HeldTakeRefusal, ctx: HeldTakeLineContext): LogLine {
    const item = ctx.heldItem ? (getItemDef(ctx.heldItem)?.name ?? ctx.heldItem) : '';
    switch (refusal) {
        case 'nothing-held':
            return logLine('dungeon.log.item.take-nothing', { name: ctx.name });
        case 'stuck':
            return logLine('dungeon.log.item.stuck-held', { item, name: ctx.name });
        case 'bag-full':
            return logLine('dungeon.log.item.take-bag-full', {
                item,
                name: ctx.name,
                used: ctx.used,
                max: ctx.max,
            });
    }
}

/**
 * Why Magician or Pickpocket (#6486, part 13) cannot move `loser`'s held
 * item into `taker`'s hands, or null when it can. The ability's half of
 * the Take rule above: the item has to be there and come off, and the
 * taker's hands have to be empty. Pure, so the turn engine's door
 * (`TurnEngine.takeItemByAbility`) and its specs read one rule.
 *
 * - `taker-down`: the taker has fainted.
 * - `taker-holds`: the taker already holds something.
 * - `nothing-held`: the loser holds nothing.
 * - `stuck`: a Sticky Trap glued it on (doc 30 §1.4).
 * - `anchored`: the loser's Sticky Hold holds on (`abilityAnchorsItem`).
 * - `same-side`: the two are on the same side; the abilities take from a foe.
 * - `not-ours`: one of the two is a party member's body (`isRemotePeer`),
 *   whose held item is its owner's save, or this game is not the floor's
 *   authority (a party floor's puppet).
 * - `its-own`: it gives a Pokémon another forme (`isFormeItem`, doc 109),
 *   which no foe takes, as in the main series.
 */
export type AbilityTheftRefusal = 'taker-down' | 'taker-holds' | 'nothing-held' | 'stuck' | 'its-own' | 'anchored' | 'same-side' | 'not-ours';

export interface AbilityTheftRequest {
    taker: Pick<DungeonEntity, 'heldItem' | 'isPlayer' | 'isAlly' | 'isRemotePeer' | 'isDecoy' | 'stats'>;
    loser: Pick<DungeonEntity, 'heldItem' | 'heldItemSticky' | 'isPlayer' | 'isAlly' | 'isRemotePeer' | 'isDecoy' | 'stats'>;
    /** True on a party floor's non-host game (`TurnEngine.isPuppet`). */
    puppet: boolean;
    /**
     * A move's theft, not an ability's: a teammate player's body may be the
     * taker, because the floor host hands it the item as a caught drop
     * (`HostStrikeDrop.catcher`), which reaches one bag exactly once.
     */
    peerTakes?: boolean;
    /** The loser's Sticky Hold (`abilityAnchorsItem`), read by the caller. */
    anchored: boolean;
}

export function abilityTheftRefusal(req: AbilityTheftRequest): AbilityTheftRefusal | null {
    const { taker, loser } = req;
    if (req.puppet || (taker.isRemotePeer && !req.peerTakes) || loser.isRemotePeer || taker.isDecoy || loser.isDecoy) return 'not-ours';
    if (isEnemy(taker) === isEnemy(loser)) return 'same-side';
    if (taker.stats.hp <= 0) return 'taker-down';
    if (taker.heldItem) return 'taker-holds';
    if (!loser.heldItem) return 'nothing-held';
    if (loser.heldItemSticky) return 'stuck';
    if (isFormeItem(loser.heldItem)) return 'its-own';
    if (req.anchored) return 'anchored';
    return null;
}

/**
 * Why Knock Off cannot knock `holder`'s item to the floor, or null when it
 * can (Explorers of Sky's `DoMoveKnockOff`: Sticky Hold keeps it). The hit
 * has dealt its damage either way. A stuck item stays, as it does for every other way
 * off a hand, and so does one that gives a forme (`its-own`, doc 109). `theirs`: the holder is a teammate player, whose own game
 * lets the item go when the hit reaches it.
 */
export type KnockOffRefusal = 'theirs' | 'not-ours' | 'same-side' | 'nothing-held' | 'stuck' | 'its-own' | 'anchored';

export function knockOffRefusal(req: {
    user: AbilityTheftRequest['taker'];
    holder: AbilityTheftRequest['loser'];
    puppet: boolean;
    /** The holder is this game's own leader, whose item is ours to drop on any floor. */
    ownLeader: boolean;
    anchored: boolean;
}): KnockOffRefusal | null {
    const { user, holder } = req;
    if (user.isDecoy || holder.isDecoy) return 'not-ours';
    if (isEnemy(user) === isEnemy(holder)) return 'same-side';
    if (holder.isRemotePeer) return 'theirs';
    if (req.puppet && !req.ownLeader) return 'not-ours';
    if (!holder.heldItem) return 'nothing-held';
    if (holder.heldItemSticky) return 'stuck';
    if (isFormeItem(holder.heldItem)) return 'its-own';
    if (req.anchored) return 'anchored';
    return null;
}

/** The item categories a mouth takes (the bag's own list, `EATEN_CATEGORIES`). */
const FOOD_CATEGORIES: readonly ItemCategoryId[] = ['food', 'berry', 'seed', 'drink'];

/**
 * Is this a food Bug Bite and Pluck take and eat? Explorers of Sky's
 * `ShouldTryEatItem`: the foods, berries, seeds and drinks that do their
 * eater good, never one that hurts (its `EAT_ITEM_EFFECT_IGNORE_LIST`).
 *
 * Narrower than EoS in two places, so that nothing is taken for nothing: a
 * Reviver Seed does nothing when eaten, and a Joy or a Golden Seed raises a
 * level, which is a question for the player (its new moves) in the middle
 * of a strike. Those stay where they are.
 */
export function isHelpfulFood(def: ItemDef | undefined): def is ItemDef {
    if (!def || !FOOD_CATEGORIES.includes(def.category)) return false;
    const { effect } = def;
    switch (effect.kind) {
        case 'heal-hp':
        case 'cure-status':
        case 'restore-pp':
        case 'travel-speed':
        case 'permanent-stat':
        case 'iq-gain':
            return true;
        case 'heal-belly':
            return !effect.grimyRisk;
        case 'stat-stage':
            return effect.delta > 0;
        default:
            return false;
    }
}
