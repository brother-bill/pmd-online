import { TrapType } from '../../../shared/config/trap-table';

/**
 * The burst a trap plays on its tile as it springs (doc 30 §1.2), before
 * its effect lands. It goes out on `PLAY_PARTICLE`, the move-VFX channel,
 * as a one-shot at the tile, so it draws at the tile-anchored effect depth
 * over whoever stepped on it, the way a move's hit does.
 *
 * ## Every key here was checked against the LIVE manifest
 *
 * `https://assets.tahatime.com/particle/manifest.json`, 2026-12-04, 665
 * sheets, and `pnpm run audit:move-vfx` re-checks them. They are FULL keys
 * (`Mud.None`, not `Mud`) for the reason `type-particle-fallback.ts` gives:
 * a bare `Mud` prefix-matches five sheets and would play all of them.
 *
 * No new art: each row borrows a move's sheet that reads as what the trap
 * does. Two sheets in the dump are actually trap art (`Poison_Trap_Spike`,
 * `Chestnut_Trap`), and those two rows use them. Art still wanted: a burst
 * of their own for the Warp, Pitfall, Summon, Random and Trigger traps,
 * which borrow the nearest move (or emote) here.
 *
 * A missing row plays nothing but the pop. A key that rots on the CDN falls
 * back to {@link TRAP_SPRING_FALLBACK_KEY}, so a spring is never invisible.
 */
export const TRAP_SPRING_VFX: Readonly<Record<TrapType, string>> = {
    // Swallowed into a ring of light, out somewhere else on the floor
    [TrapType.Warp]: 'Circle_White_In.None',
    // Confusion
    [TrapType.Spin]: 'Confuse_Ray.None',
    // The dump's own poison-trap spikes
    [TrapType.Poison]: 'Poison_Trap_Spike.None',
    // A puff of dust as the stepper stumbles
    [TrapType.Trip]: 'Puff_Brown.None',
    [TrapType.Mud]: 'Mud.None',
    [TrapType.Grimy]: 'Sludge.None',
    // Pokémon called in: the ring a summon opens
    [TrapType.Summon]: 'Circle_White_Out.None',
    // The floor opening up
    [TrapType.Pitfall]: 'Dig.None',
    [TrapType.Gust]: 'Gust.None',
    // Sleep gas
    [TrapType.Slumber]: 'Spore.None',
    // A stat ring: one travel-speed level down
    [TrapType.Slow]: 'Stat_Blue_Ring.None',
    // A move locked away
    [TrapType.Seal]: 'Lock_On.None',
    [TrapType.SelfDestruct]: 'Explosion.None',
    [TrapType.Explosion]: 'Explosion.None',
    // Spite drains PP; so does this trap
    [TrapType.PpZero]: 'Spite.None',
    // The dump's own falling chestnut
    [TrapType.Chestnut]: 'Chestnut_Trap.80',
    // Floor items taking a Pokémon's shape
    [TrapType.Pokemon]: 'Materialize.None',
    // The trap it turns into is rolled inside the effect, after this plays
    [TrapType.Random]: 'Tri_Attack.None',
    [TrapType.Sticky]: 'Sticky_Brown_Front.None',
    // The alarm that wakes the floor
    [TrapType.Trigger]: 'Emote_Exclaim.None',
    [TrapType.Grudge]: 'Grudge_Front.None',
    // Stats and statuses wiped back to normal
    [TrapType.WonderTile]: 'Moonlight_Sparkles.None',
};

/** Played when a row's sheet is not in this client's manifest. */
export const TRAP_SPRING_FALLBACK_KEY = 'Hit_Neutral.None';

/** The burst for a trap, or undefined for a trap type this table does not know. */
export function trapSpringVfxKey(trapType: string): string | undefined {
    return (TRAP_SPRING_VFX as Readonly<Record<string, string>>)[trapType];
}
