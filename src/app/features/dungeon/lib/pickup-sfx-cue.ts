import { BALANCE } from '../../../shared/config/balance.config';
import { pickupSfxFor } from '../../../shared/config/pickup-sfx.config';
import type { PickupSfx } from '../../../shared/config/pickup-sfx.config';

/**
 * The dungeon's pickup sound, one per pickup (owner 2026-10-27).
 *
 * The scene calls `pickedUp` from the three places a pickup becomes known,
 * each of which fires once per pickup rather than per frame:
 *
 * - `ITEM_PICKED_UP`: the leader's own, or an ally's into the team bag (a floor item, a Poké pile, a shop
 *   ware, a full-bag swap, a caught throw);
 * - `FLOOR_ITEMS_CONSUMED` with `cause: 'pickup'`: an ally's Pickup ability
 *   on floor entry, one sound for the whole batch, or a wild the leader can
 *   see picking an item up (`TurnEngine.wildPickUp`);
 * - `FloorSyncService.onPeerPickedUp`: a teammate's, once per fresh host
 *   verdict, so every screen in a party hears it.
 *
 * Copies of the same sound closer than `BALANCE.pickupSfxMinGapMs` play as
 * one. A page that is hidden plays nothing: the game's sound manager drops
 * every one-shot there (`background-sfx.ts`), so nothing here queues.
 */
export class PickupSfxCue {
    private readonly lastPlayedAt = new Map<string, number>();

    constructor(
        private readonly play: (sound: PickupSfx) => void,
        private readonly now: () => number = () => performance.now(),
    ) {}

    /** Somebody picked `itemKey` up: play its sound, once. */
    pickedUp(itemKey: string): void {
        const sound = pickupSfxFor(itemKey);
        const at = this.now();
        const last = this.lastPlayedAt.get(sound.key);
        if (last !== undefined && at - last < BALANCE.pickupSfxMinGapMs) return;
        this.lastPlayedAt.set(sound.key, at);
        this.play(sound);
    }
}
