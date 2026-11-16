/**
 * Sprite-coverage audit result (design doc 02 §7 / README open question 1).
 *
 * Dex numbers 1..1025 with NO sprite directory on the CDN, as of the
 * 2026-07-17 HEAD audit (980 of 1025 present).
 *
 * GENERATED FILE — do not hand-edit the set. Refresh it from a live CDN
 * audit with `pnpm sync:sprite-coverage`, then re-run
 * `pnpm generate:spawn-tables` (spawn pools depend on hasSprite) and
 * commit both. Full procedure: docs/asset-pipeline.md.
 *
 * Used by the spawn-table generator (sprite-less species stay out of wild
 * pools so floors don't fill with "?" mobs), by content validation, and by
 * getPMDSpriteInfo. DECIDED 2026-07-04: species in this list render as the
 * Substitute "?" Pokémon (0000) with their real stats/moves/abilities —
 * `pnpm validate:content` warns which main-quest bosses are affected.
 */
export const MISSING_SPRITE_DEX_NOS: ReadonlySet<number> = new Set([
    514, 516, 520, 522, 523, 538, 558, 564, 565, 591, 592, 616, 626, 732, 734, 735, 756, 765,
    837, 838, 839, 847, 866, 878, 893, 896, 931, 942, 943, 944, 946, 947, 949, 950, 954, 956,
    962, 973, 986, 993, 1001, 1002, 1014, 1022, 1023,
]);

export function hasSprite(dexNo: number): boolean {
    return dexNo >= 1 && dexNo <= 1025 && !MISSING_SPRITE_DEX_NOS.has(dexNo);
}
