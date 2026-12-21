import type { MapPoint } from '../../../../core/scenes/district-kit/district-map';

/**
 * Croagunk's Swap Shop in the square (doc 88 §5, §8 EX-2c, #7092): where he
 * stands on each painting.
 *
 * Placed from code, the way the guild's stairs are (`square-guild-stairs.ts`):
 * the v5 contract is authored outside this repo and names no point for him,
 * so each square gets its own here, and `v5Stations` adds v5's.
 *
 * The owner's brief (2026-12-21): one spot on each painting, clear of doors,
 * paths, spawn points and the stands already there. Both are open grass a
 * player walks round on every side, so he is `swappable` on both, the way
 * Chimecho is: walking into him trades places.
 *
 * - **v5**: the grass at the top of the south road's east hedge, under the
 *   plaza's south-east lamp and west of Xatu's dome: off the road, the
 *   dome's door and its counter, beside the other counter that deals in
 *   treasure (EoS keeps the Swap Shop and Xatu's appraisal in the same
 *   town). His walk-up zone is `BALANCE.squarePromptReachPx.swapshop`, which
 *   keeps it clear of Xatu's (`square-prompt-zones.spec.ts`).
 * - **5327** (the fallback): this painting draws that strip as a sand lane
 *   to Xatu's counter, too narrow to stand in without blocking it, and its
 *   only open grass a player can walk round is the verges either side of the
 *   north road. He stands on the west verge, between the road and the hedge
 *   column east of Chimecho's house.
 *
 * The two points are on opposite sides of the plaza, so the presence field
 * gets no anchor pairing them (`v4PresenceAnchors`): an anchor drags the
 * ground around it, and with one the field moved Starly and Pecharunt off
 * their v5 spots. A peer standing at Croagunk is placed by the anchors
 * around him instead.
 *
 * Phaser-free: the reach specs and the layout read it directly.
 */

/** The station's key in `SQUARE_STATIONS`. */
export const SWAP_SHOP_STATION = 'swapshop' as const;

/** Croagunk's dex id: his sprite and portrait. */
export const SWAP_SHOP_KEEPER = { npcId: '0453', npcName: 'Croagunk' } as const;

/** The fallback square's point (5327.png): the north road's west verge. */
export const SQUARE_SWAP_SHOP: MapPoint = { x: 476, y: 176 };

/** v5's point: the grass at the top of the south road's east hedge, west of Xatu's dome. */
export const SQUARE_V5_SWAP_SHOP: MapPoint = { x: 564, y: 450 };
