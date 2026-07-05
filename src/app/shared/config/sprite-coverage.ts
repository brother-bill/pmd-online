/**
 * Sprite-coverage audit result (design doc 02 §7 / README open question 1).
 *
 * Dex numbers 1..1025 with NO sprite directory on the CDN, as of the
 * 2026-07-04 HEAD audit (949 of 1025 present). Regenerate with:
 *   node --input-type=module scripts/audit-sprite-coverage.ts
 *
 * Used by the spawn-table generator (sprite-less species stay out of wild
 * pools so floors don't fill with "?" mobs), by content validation, and by
 * getPMDSpriteInfo. DECIDED 2026-07-04: species in this list render as the
 * Substitute "?" Pokémon (0000) with their real stats/moves/abilities —
 * this covers the six main-quest bosses (889 Zamazenta, 893 Zarude,
 * 896 Glastrier, 1001 Wo-Chien, 1002 Chien-Pao, 1014 Okidogi) until their
 * sprites are uploaded.
 */
export const MISSING_SPRITE_DEX_NOS: ReadonlySet<number> = new Set([
    514, 516, 520, 522, 523, 538, 539, 558, 564, 565, 580, 588, 591, 592, 594, 599, 600, 601,
    616, 617, 626, 660, 712, 713, 731, 732, 734, 735, 748, 756, 765, 775, 819, 820, 832, 836,
    837, 838, 839, 847, 863, 866, 878, 889, 893, 896, 913, 916, 917, 930, 931, 942, 943, 944,
    945, 946, 947, 949, 950, 953, 954, 956, 962, 973, 977, 986, 993, 994, 1001, 1002, 1010,
    1012, 1013, 1014, 1022, 1023,
]);

export function hasSprite(dexNo: number): boolean {
    return dexNo >= 1 && dexNo <= 1025 && !MISSING_SPRITE_DEX_NOS.has(dexNo);
}
