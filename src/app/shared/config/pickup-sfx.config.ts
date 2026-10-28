import { POKE_MONEY_ITEM_ID } from './item-registry';

/**
 * The dungeon's pickup sounds (owner 2026-10-27: "a sound effect when
 * picking up an item would make the dungeon crawling feel more
 * satisfying"). Both are PMD's own, from the CDN's PMDO sound rip under
 * `sound/battle/`, byte-identical to the pinned DumpAsset files (checked
 * 2026-10-28); attribution in `public/asset-attribution/audio.json`.
 *
 * `key` is the file's name and its key in Phaser's game-global audio cache,
 * the way `BattleSfxService.play` loads it. Volumes sit beside the battle
 * one-shots they play among (`BattleSfxService`'s 0.4 for a hit), matched
 * on the loudest 50 ms of each file (ffmpeg `astats`): DUN_Hit_Neutral
 * -12.0 dB, DUN_Pick_Up -13.1 dB, DUN_Money -15.2 dB. So the item chime
 * gets 0.4 + 1.1 dB and the coin jingle 0.4 + 3.1 dB, and each lands at a
 * hit's level. The player's master × sfx still multiplies on top (the
 * game's sound manager, `background-sfx.ts`).
 */
export const PICKUP_SFX = {
    /** An item into the bag (a floor item, a shop ware, a swap, a catch). */
    item: { key: 'DUN_Pick_Up', volume: 0.45 },
    /** A Poké pile into the run's money. */
    money: { key: 'DUN_Money', volume: 0.57 },
} as const satisfies Record<string, { key: string; volume: number }>;

export type PickupSfx = (typeof PICKUP_SFX)[keyof typeof PICKUP_SFX];

/** The sound a pickup of `itemKey` makes: coins for Poké, the chime for the rest. */
export function pickupSfxFor(itemKey: string): PickupSfx {
    return itemKey === POKE_MONEY_ITEM_ID ? PICKUP_SFX.money : PICKUP_SFX.item;
}
