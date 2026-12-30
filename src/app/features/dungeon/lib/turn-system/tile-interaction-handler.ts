import { EventBus, AppEvents } from '../../../../shared/events';
import { itemConfigOf } from '../../../../shared/types/dungeon-item-types';
import { POKE_MONEY_ITEM_ID, SEALED_KEY_ITEM_ID } from '../../../../shared/config/item-registry';
import type { DungeonStateManager, TileState } from '../dungeon-state';
import type { KeeperKind } from '../../config/secret-bazaar.config';
import { commitShopTheft, owedWareLiesAt } from '../kecleon-shop';
import { emitColumn } from '../sheets/column-vfx';
import { chance } from '../../../../shared/lib/util/rng';
import type { DungeonTurnStore } from './dungeon-turn.store';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';
import { iqItemGatherer, iqTrapSeer, iqTrapBuster, iqTrapAvoider, TRAP_BUSTER_CHANCE } from './iq-skills';
import { isAirborne, traversalOf } from './terrain-traversal';
import { liveTypes } from './live-types';
import { TrapType, trapDef, trapDisplayName } from '../../../../shared/config/trap-table';
import { enemySpringsTrap } from '../../../../shared/config/trap-rules';
import { isEnemy, isWalkingPartyAlly } from './entity-queries';
import { indefiniteItem, indefiniteTrap } from '../../../../shared/lib/items/indefinite-item';
import { who } from './log-ref';

// The enum moved to the trap table (doc 30 §1.2) — it is the table's key, and
// the table is the one place a trap is declared. Re-exported here because
// "TrapType from the tile handler" is how the turn system already imports it.
export { TrapType };

export interface TileInteractionResult {
    type:
        /** The leader stepped up to a Secret Bazaar counter (doc 30 §1.3.2). */
        | 'bazaar-stall'
        | 'item'
        | 'trap'
        | 'full-bag'
        | 'shop-checkout'
        | 'none';
    trapType?: string;
    /** The sprung trap was still hidden when it was stepped on, so nobody could have avoided it. */
    hiddenTrap?: true;
    itemKey?: string;
    /** How many the tile held — the full-bag swap must trade for the PILE. */
    itemCount?: number;
    /** Find-item objective attached to the picked floor instance. */
    missionId?: string;
    /** Which counter, on a `bazaar-stall` result. */
    stallKind?: KeeperKind;
    /** Where the thing that produced this result is. */
    at?: GridPosition;
    /**
     * A deliver client the leader just stepped up to while carrying what
     * they want. Rides ALONGSIDE whatever the tile itself produced (a
     * pickup, a trap) — reaching a client is adjacency, not a tile — and
     * the engine asks "Give it?" through `resolveDelivery`.
     */
    delivery?: DeliveryOffer;
    /**
     * The leader's tile holds a staircase that can be taken now. Rides
     * ALONGSIDE the tile's item result, like `delivery`: the item on the
     * stairs is picked up (or the full-bag prompt raised) first, and only
     * then does the engine ask about leaving (#5511). The handler never
     * leaves the floor itself; every staircase is a question the engine
     * asks (`TurnEngine.resolveStairsStep`).
     */
    stairs?: StairsOffer;
}

/**
 * A staircase under the leader. `plain` is the floor's exit (the engine asks
 * "leave anyway?" instead when a job on the floor is still open, read at the
 * moment it asks); `hidden` is the secret-room detour (doc 30 §1.3) and
 * `sealed` the chamber behind a seal the party holds a Key for (§1.3.3).
 * A sealed staircase with no Key is no offer at all and never appears here.
 */
export interface StairsOffer {
    kind: 'plain' | 'hidden' | 'sealed';
    at: GridPosition;
}

/** "Give <item> to <client>?" — the question a deliver client poses. */
export interface DeliveryOffer {
    missionId: string;
    /** Client species, as the log and the prompt name them. */
    species: string;
    /** Item key the client wants. */
    itemKey: string;
    /** The client's tile. */
    at: GridPosition;
}

/**
 * Checks what's on a tile when an entity steps on it.
 * Priority: item → stairs (an offer the engine asks about) → trap; a tile
 * with stairs never springs a trap. Pure logic, no Phaser.
 */
export class TileInteractionHandler {
    /**
     * The pay-up sheet has been asked since the leader last stood on a
     * Kecleon carpet (`checkLeaderTile`): it opens once per departure.
     */
    private checkoutAsked = false;

    constructor(
        private readonly dungeonState: DungeonStateManager,
        private readonly store: DungeonTurnStore,
    ) {}

    /**
     * Take the floor's exit: settle the shop, say so, play the departure
     * column and advance. The one way off a floor by its own staircase —
     * the plain step and the "leave anyway" answer both come through here.
     */
    leaveByStairs(pos: GridPosition, context: TurnEngineContext): void {
        // Down the stairs with unpaid goods IS the theft (no sheet — the
        // shop is behind you). Committed BEFORE the floor advances, so
        // the ledger is settled while the floor it belongs to still exists.
        commitShopTheft(this.store, (key, params) => context.addMessage(key, params));
        const floor = this.store.floorNumber() + 1;
        context.addMessage('dungeon.log.tile.stairs-found');
        // The departure column (doc 30 §3.3) goes out BEFORE the advance:
        // the floor the party is leaving is the one it has to play on,
        // and FLOOR_ADVANCED tears that floor down.
        emitColumn('stairs-departure', { at: pos });
        EventBus.emit(AppEvents.FLOOR_ADVANCED, { floor });
    }

    checkTile(
        entity: DungeonEntity,
        pos: GridPosition,
        context: TurnEngineContext,
    ): TileInteractionResult {
        // A remote teammate's mirror is a grid marker: its owner's client
        // runs its steps, and running them here too would trip the same trap
        // twice (doc 10 §2).
        // (`stats?` — AI probe stubs and spec harnesses hand in stat-less
        // entities, the same tolerance traversalOf keeps.)
        if (entity.isRemotePeer || (entity.stats?.hp ?? 1) <= 0) return { type: 'none' };

        // Stairs, pickups and mission clients are the LEADER's business;
        // traps are everyone's (doc 30 §1.2 — enemies trip them too, which
        // this handler used to make impossible by returning here). An ally
        // makes two pickups: the floor item it steps on, by its Item Gatherer
        // IQ skill (`allyTakesFloorItem`), and an item buried in the wall it
        // phased into (`allyTakesBuriedItem`).
        if (!entity.isPlayer) {
            return (
                this.allyTakesFloorItem(entity, pos, context) ??
                this.allyTakesBuriedItem(entity, pos, context) ??
                this.checkTrapTile(entity, pos, context)
            );
        }

        // Monster House ambush (doc 02): entering the marked room springs
        // it once. Independent of the tile result below — house rooms also
        // hold items/stairs. The scene listens and (host/solo) pours the
        // wave in; in MP puppets get the spawns via enemyReinforced events.
        if (
            this.dungeonState.monsterHouseArmed() &&
            this.dungeonState.isMonsterHouseAt(pos.x, pos.y)
        ) {
            this.dungeonState.springMonsterHouse();
            context.addMessage('dungeon.log.tile.monster-house');
            EventBus.emit(AppEvents.MONSTER_HOUSE_TRIGGERED, { x: pos.x, y: pos.y });
        }

        // Mission clients trigger from ADJACENCY (their own tile is solid),
        // so this runs even when the player's tile carries no state at all
        const delivery = this.checkAdjacentMissionClients(pos, context);
        const result = this.checkLeaderTile(entity, pos, context);
        return delivery ? { ...result, delivery } : result;
    }

    /** The leader's own tile: bazaar counter, shop exit, stairs, item, trap. */
    private checkLeaderTile(
        entity: DungeonEntity,
        pos: GridPosition,
        context: TurnEngineContext,
    ): TileInteractionResult {
        // A Secret Bazaar counter, same way and for the same reason (doc 30
        // §1.3.2). Before the tile's own contents: a keeper who hails you is
        // the loudest thing in the room, and the bazaar's own floor items
        // are two tiles on the far side of the aisle from the stall row.
        const stall = this.nextBazaarStall(pos);
        if (stall) {
            return { type: 'bazaar-stall', stallKind: stall.kind, at: stall.at };
        }

        // Kecleon's counter (doc 30 §1.3): stepping OFF the carpet with wares
        // you haven't paid for is what opens the pay-up sheet. Checked before
        // the tile's own contents — and before the carpet's own tiles below —
        // because it is the SHOPKEEPER stopping you, not the tile.
        //
        // (`?.` on the store's own methods, like the `stats?` tolerance
        // above: spec harnesses hand this handler partial store stubs, and a
        // shop-less floor must not be the thing that makes them throw.)
        //
        // ONCE per departure: the sheet a step off the carpet opened is not
        // opened again until the leader has been back on it. A ware that
        // cannot go back (thrown, eaten, glued down by a Sticky Trap) stays
        // on the ledger after the sheet's Put back, and asking again on
        // every later step skipped every tile the leader walked onto: no
        // pickup, no stairs, no trap, anywhere on the floor (player report,
        // 2026.12.18: a thrown ware fell off the carpet, and after that
        // nothing could be picked up at all). What is still owed then is
        // settled as the ledger always was: theft on leaving the floor.
        const onCarpet = this.dungeonState.isShopTileAt(pos.x, pos.y);
        this.store.setOnShopCarpet?.(onCarpet);
        if (onCarpet) this.checkoutAsked = false;
        const unpaid = this.store.unpaidItems?.() ?? [];
        // Out through the wall of the shop's room with something unpaid (a
        // wall somebody broke, or a Ghost's walk into the rock): no sheet,
        // that is the theft (owner 2026-12-29). In the originals he asks only
        // while you are in his room.
        if (unpaid.length > 0 && !this.store.shopHostile?.() && this.dungeonState.isShopWallAt?.(pos.x, pos.y)) {
            commitShopTheft(this.store, (key, params) => context.addMessage(key, params));
        } else if (!onCarpet && !this.checkoutAsked && unpaid.length > 0 && !this.store.shopHostile?.()) {
            this.checkoutAsked = true;
            // A thrown ware lying on this very tile is taken first, so the
            // sheet's Put back has it to put back. The step from the carpet
            // onto it was a departure every time: the sheet asked, Put back
            // found no ware in the bag, and the step back armed it again
            // (player report 2026-12-23, "infinitely select put it back").
            // With no room in the bag it stays here, and Put back takes it
            // off the ground (`putBackShopItems`).
            const tile = this.dungeonState.getTileStateAt(pos.x, pos.y);
            if (tile && owedWareLiesAt(this.store, this.dungeonState, pos)) {
                this.pickUpTileItem(tile, pos, context);
            }
            return { type: 'shop-checkout' };
        }

        const tileState = this.dungeonState.getTileStateAt(pos.x, pos.y);
        if (!tileState) return { type: 'none' };

        // Priority 1: the item on the tile, stairs or not. Until #5511 the
        // stairs came first and left the floor at once, so anything lying on
        // them (a generator item, an enemy's drop, a full-bag swap, a throw
        // that landed there) could never be taken.
        const item =
            this.pickUpTileItem(tileState, pos, context) ??
            this.pickUpBuriedItem(entity, tileState, pos, context);

        // Priority 2: the stairs, as an offer the engine asks about.
        if (tileState.hasStairs) {
            const stairs = this.stairsOffer(tileState.hasStairs, pos, context);
            const base = item ?? { type: 'none' as const };
            return stairs ? { ...base, stairs } : base;
        }
        if (item) return item;

        // Priority 3: Trap
        return this.checkTrapTile(entity, pos, context);
    }

    /**
     * The item lying on the leader's tile: a ware held for purchase, a Poké
     * pile, a bag add, or the full-bag prompt's `full-bag` (the engine runs
     * the swap). Null when there is nothing to take.
     */
    private pickUpTileItem(
        tileState: TileState,
        pos: GridPosition,
        context: TurnEngineContext,
    ): TileInteractionResult | null {
        if (!tileState.hasItem || tileState.hasItem.pickedUp) return null;
        const itemKey = tileState.hasItem.itemKey;
        const count = tileState.hasItem.count ?? 1;
        const missionId = tileState.hasItem.missionId;
        const own = tileState.hasItem.own ? { own: true as const } : {};
        // Before the full-bag prompt too: a swap would take it just the same.
        const refusal = context.floorItemRefusal?.(pos);
        if (refusal) {
            context.addMessage(refusal);
            return null;
        }
        // A ware on the carpet is held for purchase, not owned. Once the
        // brothers are hostile nobody is left behind the counter to charge
        // you, so it goes straight into the bag, but it is still stolen: its
        // price joins the run's stolen total (`bookStolenWare`), or striking
        // and beating Kecleon first made the whole shelf free (Discord
        // 2026-12-09). (Wares never sit on the stairs: the shop builder
        // keeps them off.)
        const shopPrice = tileState.hasItem.shopPrice;
        if (shopPrice !== undefined && !this.store.shopHostile?.()) {
            return this.holdShopItem(pos, itemKey, count, shopPrice, context, own);
        }
        // Poké piles bypass the bag entirely: the whole pile lands in
        // run-locked money (banked on a successful exit, doc 03)
        if (itemKey === POKE_MONEY_ITEM_ID) {
            this.dungeonState.pickUpItem(pos.x, pos.y);
            this.store.earnRunMoney(count);
            context.addMessage('dungeon.log.tile.poke-picked-up', { amount: count });
            EventBus.emit(AppEvents.ITEM_PICKED_UP, {
                x: pos.x, y: pos.y, itemKey, count, missionId,
            });
            return { type: 'item', itemKey };
        }
        if (!this.store.addToInventory(itemKey, count)) {
            // Full bag → swap/leave prompt handled by the turn engine (doc 06 §3.1)
            return { type: 'full-bag', itemKey, itemCount: count, missionId };
        }
        this.dungeonState.pickUpItem(pos.x, pos.y);
        if (shopPrice !== undefined) this.store.bookStolenWare?.(shopPrice);
        context.addMessage('dungeon.log.tile.item-picked-up', { item: indefiniteItem(itemKey) });
        EventBus.emit(AppEvents.ITEM_PICKED_UP, {
            x: pos.x, y: pos.y, itemKey, count, missionId, ...own,
        });
        return { type: 'item', itemKey };
    }

    /**
     * The item buried in the wall a phasing leader stands in (a Ghost, and
     * anything else whose traversal has `walls`): taken straight out of the
     * rock (`takeBuriedItem`), and the wall stays a wall. A Poké pile goes
     * to run money and anything else into the bag, with the same log line
     * and the same `ITEM_PICKED_UP` as a floor pickup, so the scene's claim
     * (`floorSync.claimItem`) arbitrates it in a party unchanged.
     *
     * A full bag leaves it buried, with the step-over line. There is no
     * swap: a swap would put the dropped stack on a wall tile, where nobody
     * but a phaser could ever reach it.
     *
     * An Absolute Mover never gets here: its step broke the wall first and
     * dug the item out onto the ground (`TurnEngine.breakWallUnder`).
     */
    private pickUpBuriedItem(
        entity: DungeonEntity,
        tileState: TileState,
        pos: GridPosition,
        context: TurnEngineContext,
    ): TileInteractionResult | null {
        const buried = tileState.hasBuriedItem;
        if (!buried || !traversalOf(entity.stats).walls) return null;
        const { itemKey, count } = buried;
        if (itemKey === POKE_MONEY_ITEM_ID) {
            this.dungeonState.takeBuriedItem(pos.x, pos.y);
            this.store.earnRunMoney(count);
            context.addMessage('dungeon.log.tile.poke-picked-up', { amount: count });
        } else if (this.store.addToInventory(itemKey, count)) {
            this.dungeonState.takeBuriedItem(pos.x, pos.y);
            context.addMessage('dungeon.log.tile.item-picked-up', { item: indefiniteItem(itemKey) });
        } else {
            context.addMessage('dungeon.log.bag.full-stepped-over', {
                item: itemDisplayName(itemKey),
                used: this.store.inventorySlots(),
                max: this.store.bagCap(),
            });
            return { type: 'none' };
        }
        EventBus.emit(AppEvents.ITEM_PICKED_UP, { x: pos.x, y: pos.y, itemKey, count });
        return { type: 'item', itemKey };
    }

    /**
     * Whether `entity` would take what lies on or is buried in `pos` by
     * finishing a step there (`allyTakesFloorItem`, `allyTakesBuriedItem`).
     * The engine asks before queueing an ally's step for the tile check,
     * which it otherwise only queues onto a trap.
     */
    allyPicksUpAt(entity: DungeonEntity, pos: GridPosition, context: TurnEngineContext): boolean {
        return this.allyWantsFloorItem(entity, pos, context) || this.allyReachesBuried(entity, pos);
    }

    private allyReachesBuried(entity: DungeonEntity, pos: GridPosition): boolean {
        return (
            isWalkingPartyAlly(entity) &&
            traversalOf(entity.stats).walls &&
            this.dungeonState.hasBuriedItemAt(pos.x, pos.y)
        );
    }

    /**
     * Is there a floor item on `pos` this ally picks up by its Item Gatherer
     * IQ skill (owner 2026-12-26)? Only what the leader could take with no
     * question asked. Left for the leader:
     *
     * - Kecleon's goods: a priced ware, hostile shop or not (taking it then
     *   is a theft, and that is the player's to commit), and one still owed
     *   for that lies off the carpet;
     * - a job's item: tagged with its job, or a request's (`request`);
     * - what the leader put down or threw (`putDown`, `own`);
     * - what the party's rules refuse the leader (`floorItemRefusal`), and
     *   what this floor keeps for them (`allyLeavesFloorItem`).
     */
    private allyWantsFloorItem(entity: DungeonEntity, pos: GridPosition, context: TurnEngineContext): boolean {
        if (!isWalkingPartyAlly(entity)) return false;
        const item = this.dungeonState.getTileStateAt(pos.x, pos.y)?.hasItem;
        if (!item || item.pickedUp || !iqItemGatherer(entity)) return false;
        if (item.shopPrice !== undefined || item.missionId !== undefined) return false;
        if (item.request || item.putDown || item.own) return false;
        if ((this.store.unpaidItems?.() ?? []).length > 0 && owedWareLiesAt(this.store, this.dungeonState, pos)) {
            return false;
        }
        return !context.floorItemRefusal?.(pos) && !context.allyLeavesFloorItem?.(pos, item.itemKey);
    }

    /**
     * An ally with Item Gatherer that ended its step on a floor item puts it
     * in the team bag, or a Poké pile in the run's money: the leader's own
     * pickup (`pickUpTileItem`), with a line that names the ally, and the
     * same `ITEM_PICKED_UP`, so a party claims it the same way. A bag with
     * no room leaves it lying and says nothing, and there is no swap prompt:
     * the player did not walk there. Null when nothing was taken, so the
     * tile's trap is checked as before. Draws nothing.
     */
    private allyTakesFloorItem(
        entity: DungeonEntity,
        pos: GridPosition,
        context: TurnEngineContext,
    ): TileInteractionResult | null {
        if (!this.allyWantsFloorItem(entity, pos, context)) return null;
        const item = this.dungeonState.getTileStateAt(pos.x, pos.y)?.hasItem;
        if (!item) return null;
        const { itemKey, count } = item;
        if (itemKey === POKE_MONEY_ITEM_ID) {
            this.store.earnRunMoney(count);
            context.addMessage('dungeon.log.tile.ally-floor-poke-picked-up', { name: who(entity), amount: count });
        } else if (this.store.addToInventory(itemKey, count)) {
            context.addMessage('dungeon.log.tile.ally-floor-picked-up', {
                name: who(entity),
                item: indefiniteItem(itemKey),
            });
        } else {
            return null;
        }
        this.dungeonState.pickUpItem(pos.x, pos.y);
        EventBus.emit(AppEvents.ITEM_PICKED_UP, { x: pos.x, y: pos.y, itemKey, count });
        return { type: 'item', itemKey };
    }

    /**
     * A phasing ally standing in a wall with an item buried in it puts the
     * item in the team bag (Explorers of Sky: walk a Ghost partner through
     * the rock and it comes out holding what was in there). Its body does
     * this, not an IQ skill, so Item Gatherer switched off changes nothing
     * here. Same `ITEM_PICKED_UP` as the leader's, so a party claims it the same way.
     * A full bag leaves it buried, and says nothing: the ally did not choose
     * to stand there, and the leader's own step-over line is for the leader.
     * Null when there is nothing to take, so the trap check runs instead.
     */
    private allyTakesBuriedItem(
        entity: DungeonEntity,
        pos: GridPosition,
        context: TurnEngineContext,
    ): TileInteractionResult | null {
        if (!this.allyReachesBuried(entity, pos)) return null;
        const buried = this.dungeonState.getBuriedItemAt(pos.x, pos.y);
        if (!buried) return null;
        const { itemKey, count } = buried;
        if (itemKey === POKE_MONEY_ITEM_ID) {
            this.dungeonState.takeBuriedItem(pos.x, pos.y);
            this.store.earnRunMoney(count);
            context.addMessage('dungeon.log.tile.ally-poke-picked-up', {
                name: who(entity),
                amount: count,
            });
        } else if (this.store.addToInventory(itemKey, count)) {
            this.dungeonState.takeBuriedItem(pos.x, pos.y);
            context.addMessage('dungeon.log.tile.ally-picked-up', {
                name: who(entity),
                item: indefiniteItem(itemKey),
            });
        } else {
            return { type: 'none' };
        }
        EventBus.emit(AppEvents.ITEM_PICKED_UP, { x: pos.x, y: pos.y, itemKey, count });
        return { type: 'item', itemKey };
    }

    /**
     * What the staircase under the leader offers. Never leaves the floor
     * and never commits a shop theft: a staircase the player says no to is
     * not a floor they left, and charging a player for walking over one and
     * saying no would be a shakedown. Whoever takes the stairs commits the
     * theft on the way out (`leaveByStairs`, or the detours' own offers).
     */
    private stairsOffer(
        stairs: NonNullable<TileState['hasStairs']>,
        pos: GridPosition,
        context: TurnEngineContext,
    ): StairsOffer | null {
        const at = { x: pos.x, y: pos.y };
        // The hidden staircase (doc 30 §1.3) is the secret-room detour.
        // Stepping on it always reveals it — declining leaves a visible
        // staircase you can come back to.
        if (stairs.hidden) {
            this.dungeonState.revealHiddenStairs(pos.x, pos.y);
            return { kind: 'hidden', at };
        }
        // A SEALED staircase (doc 30 §1.3.3). Without a Key it is not even an
        // offer: the log says what would open it and the step is spent,
        // exactly as walking onto a locked door is.
        if (stairs.sealed) {
            // `?.` on the store's own method, like the shop ledger reads
            // above: spec harnesses hand this handler partial stubs.
            if ((this.store.looseCount?.(SEALED_KEY_ITEM_ID) ?? 0) <= 0) {
                context.addMessage('dungeon.log.tile.stairs-sealed');
                return null;
            }
            return { kind: 'sealed', at };
        }
        return { kind: 'plain', at };
    }

    /**
     * What the staircase the leader STANDS on would offer if asked again
     * (#5511 part 2, `TurnEngine.offerStairs`), with nothing changed: no
     * reveal, no line. Null on a tile with no staircase, on a hidden one
     * nobody has seen (it cannot be under the leader, who reveals it by
     * stepping there, but the read never gives one away), and on a sealed
     * one with no Key in the bag, which is a locked door, not a question.
     */
    standingStairsOffer(pos: GridPosition): StairsOffer | null {
        const stairs = this.dungeonState.getTileStateAt(pos.x, pos.y)?.hasStairs;
        if (!stairs) return null;
        const at = { x: pos.x, y: pos.y };
        if (stairs.hidden) return stairs.seen ? { kind: 'hidden', at } : null;
        if (stairs.sealed) {
            return (this.store.looseCount?.(SEALED_KEY_ITEM_ID) ?? 0) > 0 ? { kind: 'sealed', at } : null;
        }
        return { kind: 'plain', at };
    }

    /**
     * Pick a ware up off Kecleon's carpet (doc 30 §1.3). It enters the bag —
     * that is how you carry it to the counter — and the unpaid ledger, which
     * is what makes it still his.
     *
     * No full-bag SWAP here, unlike floor loot: trading one of your stacks
     * onto a shop tile would either gift Kecleon an item or mint one out of
     * his shelf, depending on which way the price went. A full bag simply
     * cannot pick the ware up.
     */
    private holdShopItem(
        pos: GridPosition,
        itemKey: string,
        count: number,
        price: number,
        context: TurnEngineContext,
        own: { own?: true },
    ): TileInteractionResult {
        const itemName = itemConfigOf(itemKey)?.name ?? itemKey;
        if (!this.store.addToInventory(itemKey, count)) {
            context.addMessage('dungeon.log.shop.bag-full');
            return { type: 'none' };
        }
        this.dungeonState.pickUpItem(pos.x, pos.y);
        this.store.holdForPurchase({ itemKey, count, price, from: { x: pos.x, y: pos.y } });
        context.addMessage('dungeon.log.shop.held-for-purchase', { item: itemName, amount: price });
        // Same claim path as floor loot (doc 10 §2): first pickup wins, and a
        // rejected claim rolls the hold back with the item (scene handler).
        EventBus.emit(AppEvents.ITEM_PICKED_UP, { x: pos.x, y: pos.y, itemKey, count, ...own });
        return { type: 'item', itemKey };
    }

    /**
     * What the tile under `entity` does to it. Runs for EVERY entity that
     * finishes a step (doc 30 §1.2), with the EoS exceptions:
     *
     *  - a tile (Wonder Tile) is permanent scenery: always visible, never
     *    consumed, and it fires for whoever stands on it, every time;
     *  - anything airborne floats over ground traps (and notices them);
     *  - Trap Seer and Trap Avoider reveal instead of trigger;
     *  - Trap Buster gets its roll to smash the trap before it fires;
     *  - a WILD Pokémon springs no trap (`enemySpringsTrap`: the Summon,
     *    Pokémon and Trigger Traps since 2026-12-02, every trap since the
     *    dec7 pass, owner-approved 2026-12-06). Only the player's side does,
     *    as in Explorers of Sky, where a trap ignores its own team and the
     *    floor's traps are the wild side's.
     *
     * Springing a trap does not use it up: a revealed trap is one you can
     * see and walk around, not one that has stopped working (2026-09-22).
     * The one exception is a trap with a use limit (the Summon Trap,
     * `BALANCE.trapSummonUses`), which the engine counts and takes off the
     * floor once the spring has resolved (`TurnEngine.resolveTrap`).
     *
     * Every roll here comes from the seeded gameplay stream, so an enemy
     * tripping a trap replays identically on every peer (doc 10 §2).
     */
    private checkTrapTile(
        entity: DungeonEntity,
        pos: GridPosition,
        context: TurnEngineContext,
    ): TileInteractionResult {
        const trap = this.dungeonState.getTileStateAt(pos.x, pos.y)?.hasTrap;
        if (!trap) return { type: 'none' };
        const def = trapDef(trap.trapType);

        if (def?.kind === 'tile') {
            // No TRAP_TRIGGERED: the sprite was drawn when the floor was
            // built, and a second create would orphan the first.
            return { type: 'trap', trapType: trap.trapType };
        }

        // A wild Pokémon walks straight over a trap, as if the plate were
        // not there: no reveal, no log line, no roll and no use spent. Before
        // this an enemy pacing a corridor out of sight sprang a Summon Trap
        // on every pass and kept the floor at its enemy cap (owner
        // 2026-12-02; `summon-trap.spec.ts` has the numbers), and one
        // tripping a Grudge Trap across the map cursed every enemy on the
        // floor, so the party's next knockouts cost their moves' PP (dec7
        // pass; `trap-effects.spec.ts`).
        if (isEnemy(entity) && !enemySpringsTrap(trap.trapType)) return { type: 'none' };

        // Already seen — but NOT already spent. A trap stays armed until
        // something disarms it: stepping back onto one springs it again, for
        // the leader and for everything else on the floor (owner report
        // 2026-09-22 — "the effect should re-apply every time an entity steps
        // on a trap"). Until then a `revealed` trap returned `none` here, so
        // the first spring was the only one: the Slow Trap you had just set
        // off was safe to stand on, and an ally walking the party's own path
        // over it was never touched by anything the leader had already
        // sprung. What a revealed trap buys you is the CHOICE to walk around
        // it, which is what Trap Seer is for.
        //
        // `known` is only about what is worth SAYING: the reveal lines below
        // are news the first time and log spam every time after.
        const known = trap.revealed;

        if (def?.ground && isAirborne(liveTypes(entity), [entity.stats?.ability])) {
            if (!known) {
                this.revealUntriggered(pos);
                context.addMessage('dungeon.log.trap.floated-over', {
                    name: who(entity),
                    trap: indefiniteTrap(trap.trapType),
                });
            }
            return { type: 'none' };
        }

        // Trap Seer / Trap Avoider IQ: sense the trap and step over it —
        // reveal it (so it stays visible) without setting it off.
        if (iqTrapSeer(entity) || iqTrapAvoider(entity)) {
            if (!known) {
                this.revealUntriggered(pos);
                context.addMessage('dungeon.log.trap.sensed', { name: who(entity) });
            }
            return { type: 'none' };
        }

        const trapType = this.dungeonState.revealTrap(pos.x, pos.y);
        if (!trapType) return { type: 'none' };

        // Trap Buster IQ: a chance to smash the trap before it fires. The
        // roll is gated behind the skill so non-holders draw no RNG.
        //
        // Smashing it takes the tile's trap away for real (2026-09-22). It
        // used to leave it lying there and lean on `revealed` to keep it
        // inert, which stopped being true the moment a seen trap could fire
        // again — "Lucario smashed the Slow Trap!" and then the Slow Trap
        // slowing the next thing that walked over it.
        if (iqTrapBuster(entity) && chance(TRAP_BUSTER_CHANCE)) {
            this.dungeonState.clearTrap(pos.x, pos.y);
            context.addMessage('dungeon.log.trap.smashed', {
                name: who(entity),
                trap: trapDisplayName(trapType),
            });
            EventBus.emit(AppEvents.TRAP_DESTROYED, { x: pos.x, y: pos.y, trapType });
            return { type: 'none' };
        }
        context.addMessage('dungeon.log.trap.sprung', { trap: indefiniteTrap(trapType) });
        EventBus.emit(AppEvents.TRAP_TRIGGERED, { x: pos.x, y: pos.y, trapType });
        return { type: 'trap', trapType, ...(known ? {} : { hiddenTrap: true as const }) };
    }

    /**
     * The leader's regular attack went over `pos`, the tile in front (owner
     * 2026-12-22): a hidden trap there is found. It is not sprung, not
     * smashed and none of its uses is spent. A trap already seen is no news,
     * and a Wonder Tile was never hidden, so neither says anything. Draws no
     * random number. True when a trap was found.
     */
    findTrapByAttack(entity: DungeonEntity, pos: GridPosition, context: TurnEngineContext): boolean {
        const trap = this.dungeonState.getTileStateAt(pos.x, pos.y)?.hasTrap;
        if (!trap || trap.revealed || trapDef(trap.trapType)?.kind === 'tile') return false;
        this.revealUntriggered(pos);
        context.addMessage('dungeon.log.trap.found', {
            name: who(entity),
            trap: indefiniteTrap(trap.trapType),
        });
        return true;
    }

    /**
     * Reveal a trap nobody set off (Trap Seer, Trap Avoider, a floater, the
     * leader's regular attack) and ask the scene to DRAW it. Until
     * 2026-09-14 the reveal was state-only: the tile was remembered as seen
     * and stayed invisible and inert, which made the skill read as "nothing
     * happened" (doc 30 §1.2).
     */
    private revealUntriggered(pos: GridPosition): void {
        const trapType = this.dungeonState.revealTrap(pos.x, pos.y);
        if (!trapType) return;
        EventBus.emit(AppEvents.TRAP_REVEALED, { x: pos.x, y: pos.y, trapType });
    }

    /** Bazaar counters already opened on THIS approach (doc 30 §1.3.2). */
    private readonly greetedStalls = new Set<string>();

    /**
     * The Secret Bazaar counter the leader has just stepped up to, if any —
     * and only on the step that BRINGS them there.
     *
     * Edge-triggered through `greetedStalls` for the reason
     * `checkAdjacentMissionClients` is: the engine runs this after every
     * step, and a keeper who re-opened their sheet each time you shuffled
     * beside them would be unusable. Walking out of range re-arms them, so
     * a second visit to the same counter is a second walk up to it.
     *
     * Chebyshev 1, and the keeper row is TWO tiles off the aisle
     * (`secret-bazaar-builder.ts`), so crossing the hall opens nothing.
     */
    private nextBazaarStall(pos: GridPosition): { kind: KeeperKind; at: GridPosition } | null {
        let found: { kind: KeeperKind; at: GridPosition } | null = null;
        const adjacentNow = new Set<string>();
        for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
                if (dx === 0 && dy === 0) continue;
                const cx = pos.x + dx;
                const cy = pos.y + dy;
                const stall = this.dungeonState.getTileStateAt(cx, cy)?.hasBazaarStall;
                if (!stall) continue;
                adjacentNow.add(stall.kind);
                // First in scan order wins when two counters are in reach —
                // a deterministic choice, and the row is spaced so it is rare.
                if (!found && !this.greetedStalls.has(stall.kind)) {
                    found = { kind: stall.kind, at: { x: cx, y: cy } };
                }
            }
        }
        for (const kind of this.greetedStalls) {
            if (!adjacentNow.has(kind)) this.greetedStalls.delete(kind);
        }
        if (found) this.greetedStalls.add(found.kind);
        return found;
    }

    /**
     * Deliver clients already spoken to on THIS approach, and what was said:
     * `asked` (you had nothing to give) or `offered` (the Give prompt went up
     * and you said no). Walking out of range forgets them.
     */
    private readonly promptedClients = new Map<string, 'asked' | 'offered'>();

    /**
     * Mission clients (doc 05, reworked 2026-07-15): the client's tile is
     * solid, so reaching any of the 8 surrounding tiles counts as reaching
     * THEM. Rescues thank you and warp away.
     *
     * Deliver clients never take anything on their own. With the item loose
     * in the run bag they return a {@link DeliveryOffer} and the engine asks
     * "Give it?" (`resolveDelivery` spends it on a yes); without it they say
     * why not, once per approach (edge-triggered via promptedClients, so
     * idling beside them doesn't spam the log). An `asked` client still
     * offers the moment you step beside them again holding the item; an
     * `offered` one you turned down waits until you walk off and come back.
     */
    private checkAdjacentMissionClients(
        pos: GridPosition,
        context: TurnEngineContext,
    ): DeliveryOffer | undefined {
        let offer: DeliveryOffer | undefined;
        const adjacentNow = new Set<string>();
        for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
                if (dx === 0 && dy === 0) continue;
                const cx = pos.x + dx;
                const cy = pos.y + dy;
                const client = this.dungeonState.getTileStateAt(cx, cy)?.hasMissionClient;
                if (!client) continue;
                adjacentNow.add(client.missionId);

                if (client.kind === 'rescue') {
                    context.addMessage('dungeon.log.mission.rescue-thanks', {
                        name: client.species,
                    });
                    context.addMessage('dungeon.log.mission.rescue-away', {
                        name: client.species,
                    });
                    this.dungeonState.clearMissionClient(cx, cy);
                    EventBus.emit(AppEvents.MISSION_CLIENT_REACHED, {
                        missionId: client.missionId,
                        kind: 'rescue',
                        satisfied: true,
                    });
                    continue;
                }

                const wanted = client.wants ?? '';
                const said = this.promptedClients.get(client.missionId);
                if (said === 'offered') continue;
                // One offer per step: two clients in reach take turns, the
                // second on your next step beside them.
                if (!offer && this.looseInBag(wanted) > 0) {
                    this.promptedClients.set(client.missionId, 'offered');
                    offer = {
                        missionId: client.missionId,
                        species: client.species,
                        itemKey: wanted,
                        at: { x: cx, y: cy },
                    };
                    continue;
                }
                if (said === 'asked') continue;
                this.promptedClients.set(client.missionId, 'asked');
                this.askForDelivery(client, context);
                EventBus.emit(AppEvents.MISSION_CLIENT_REACHED, {
                    missionId: client.missionId,
                    kind: 'deliver',
                    satisfied: false,
                });
            }
        }
        // Walking away re-arms the ask-again prompt for the next approach
        for (const id of [...this.promptedClients.keys()]) {
            if (!adjacentNow.has(id)) this.promptedClients.delete(id);
        }
        return offer;
    }

    /**
     * Talk to the client or the keeper standing on `at`, from `pos` beside it
     * (the walk-up prompt's Talk: its key, a click on it, or Ⓐ facing them,
     * owner 2026-12-02). What a step up to them would have said, asked
     * again: a client already spoken to on this approach is forgotten first,
     * so a "no" to the Give prompt can become a yes without walking off and
     * back. Null when nobody is there or `pos` is not beside it.
     */
    talkTo(
        pos: GridPosition,
        at: GridPosition,
        context: TurnEngineContext,
    ): { delivery?: DeliveryOffer; stallKind?: KeeperKind } | null {
        if (Math.max(Math.abs(pos.x - at.x), Math.abs(pos.y - at.y)) !== 1) return null;
        const tile = this.dungeonState.getTileStateAt(at.x, at.y);
        const client = tile?.hasMissionClient;
        if (client) {
            this.promptedClients.delete(client.missionId);
            const delivery = this.checkAdjacentMissionClients(pos, context);
            return delivery ? { delivery } : {};
        }
        const stall = tile?.hasBazaarStall;
        if (stall) {
            this.greetedStalls.add(stall.kind);
            return { stallKind: stall.kind };
        }
        return null;
    }

    /**
     * The player's answer to a {@link DeliveryOffer}. A yes spends exactly
     * ONE of the item and completes the objective (`MISSION_CLIENT_REACHED`,
     * which the scene turns into the save write); a no costs nothing and the
     * client waits. Returns whether the delivery happened.
     *
     * Re-checked here, not trusted from the step: a Sticky trap or a
     * full-bag swap can take the last loose copy between the step and the
     * answer, and a client handed nothing must not count as handed it.
     */
    resolveDelivery(offer: DeliveryOffer, give: boolean, context: TurnEngineContext): boolean {
        const client = this.dungeonState.getTileStateAt(offer.at.x, offer.at.y)?.hasMissionClient;
        if (!client || client.missionId !== offer.missionId) return false;
        if (!give) {
            context.addMessage('dungeon.log.mission.deliver-declined', { name: client.species });
            return false;
        }
        if (this.store.removeFromInventory(offer.itemKey, 1) < 1) {
            this.promptedClients.set(client.missionId, 'asked');
            this.askForDelivery(client, context);
            return false;
        }
        context.addMessage('dungeon.log.mission.deliver-given', {
            name: client.species,
            item: itemDisplayName(offer.itemKey),
        });
        context.addMessage('dungeon.log.mission.deliver-thanks', { name: client.species });
        this.dungeonState.clearMissionClient(offer.at.x, offer.at.y);
        EventBus.emit(AppEvents.MISSION_CLIENT_REACHED, {
            missionId: client.missionId,
            kind: 'deliver',
            satisfied: true,
        });
        return true;
    }

    /**
     * "Do you have my X?" — and, when the answer is "yes, but not on me",
     * where it is: stuck to the bag (a Sticky trap; only a Cleanse Orb frees
     * it), left at home in a bag too full to carry it (make room before the
     * next run) or back in Kangaskhan storage (withdraw it before the next
     * run).
     */
    private askForDelivery(
        client: NonNullable<TileState['hasMissionClient']>,
        context: TurnEngineContext,
    ): void {
        const wanted = client.wants ?? '';
        const params = { name: client.species, item: itemDisplayName(wanted) };
        const stuck = this.store
            .inventory()
            .some(i => i.itemKey === wanted && i.sticky && i.count > 0);
        if (stuck) context.addMessage('dungeon.log.mission.deliver-ask-stuck', params);
        else if (client.leftAt === 'bag') context.addMessage('dungeon.log.mission.deliver-ask-left-in-bag', params);
        else if (client.leftAt === 'storage') context.addMessage('dungeon.log.mission.deliver-ask-stored', params);
        else context.addMessage('dungeon.log.mission.deliver-ask', params);
    }

    /** Copies of an item the leader can actually hand over (sticky piles can't be given). */
    private looseInBag(itemKey: string): number {
        return this.store
            .inventory()
            .reduce((n, i) => (i.itemKey === itemKey && !i.sticky ? n + i.count : n), 0);
    }
}

/** An item's registry name — a log PARAM, never the raw key (doc 30 §1.7). */
function itemDisplayName(itemKey: string): string {
    return itemConfigOf(itemKey)?.name ?? itemKey;
}
