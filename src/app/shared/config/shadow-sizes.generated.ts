/**
 * How big a shadow each Pokémon stands on: SpriteCollab's `ShadowSize`
 * (`AnimData.xml`: 0 small, 1 medium, 2 large) as of the 2026-12-24 sweep of
 * the CDN, plus `veryLarge` for a large one whose idle front frame is at
 * least 38 px wide. Dex 0 is the Substitute.
 *
 * GENERATED FILE, do not hand-edit: `pnpm run sync:shadow-sizes` rewrites
 * it. Read it through `shadowSizeOf` (`entity-shadow.config.ts`), which
 * knows what a form inherits and that a species listed nowhere is medium.
 */
export type ShadowSize = 'small' | 'medium' | 'large' | 'veryLarge';

/** Species whose base form is small. */
export const SMALL_SHADOW_DEX_NOS: ReadonlySet<number> = new Set<number>([
    10, 13, 16, 21, 41, 43, 69, 77, 81, 201, 211, 223, 283, 311, 312, 315, 325, 328,
    339, 351, 358, 368, 370, 396, 406, 412, 417, 420, 422, 425, 433, 456, 457, 474, 478, 479,
    480, 481, 482, 489, 490, 519, 524, 527, 535, 562, 577, 582, 594, 595, 603, 605, 627, 647,
    648, 669, 670, 679, 686, 702, 707, 710, 714, 719, 742, 743, 746, 755, 761, 790, 798, 821,
    840, 846, 855, 872, 898, 919, 928, 938, 955, 978, 999, 1012, 1025,
]);

/** Species whose base form is large. */
export const LARGE_SHADOW_DEX_NOS: ReadonlySet<number> = new Set<number>([
    3, 6, 9, 24, 33, 34, 47, 51, 59, 62, 88, 89, 91, 93, 94, 95, 108, 110,
    111, 112, 113, 114, 115, 124, 130, 132, 143, 148, 149, 160, 208, 217, 221, 224, 232, 242,
    243, 244, 245, 260, 272, 275, 287, 289, 295, 297, 305, 306, 317, 362, 365, 372, 375, 376,
    377, 378, 379, 389, 395, 400, 409, 411, 432, 434, 435, 445, 450, 452, 460, 463, 464, 465,
    466, 467, 473, 485, 493, 497, 500, 508, 525, 526, 530, 533, 537, 544, 545, 555, 563, 598,
    604, 614, 621, 637, 639, 652, 660, 675, 687, 697, 699, 706, 713, 721, 748, 750, 752, 760,
    770, 776, 780, 781, 791, 805, 812, 834, 844, 851, 853, 874, 879, 880, 881, 882, 884, 888,
    889, 892, 896, 901, 902, 911, 924, 933, 934, 939, 966, 968, 980, 981, 989, 990, 992, 998,
    1007, 1008, 1009, 1016, 1018, 1019, 1021,
]);

/** Species whose base form is very large. */
export const VERY_LARGE_SHADOW_DEX_NOS: ReadonlySet<number> = new Set<number>([
    131, 144, 145, 146, 226, 249, 250, 321, 350, 373, 381, 382, 383, 384, 483, 484, 486, 487,
    534, 601, 623, 643, 644, 646, 716, 717, 718, 740, 768, 792, 794, 797, 799, 800, 809, 867,
    887, 890, 925, 975, 977, 984, 1003, 1005, 1020,
]);

/** `<dex>/<variant id>` of each form or coat whose size is not the one it inherits. */
export const FORM_SHADOW_SIZES: Readonly<Record<string, ShadowSize>> = {
    '0000/0004': 'small',
    '0000/0007': 'small',
    '0000/0009': 'large',
    '0006/0001': 'veryLarge',
    '0006/0003': 'veryLarge',
    '0006/0005': 'veryLarge',
    '0110/0001': 'veryLarge',
    '0144/0001': 'large',
    '0145/0001': 'large',
    '0208/0001': 'veryLarge',
    '0302/0001': 'large',
    '0334/0001': 'veryLarge',
    '0351/0001': 'medium',
    '0351/0002': 'medium',
    '0351/0003': 'medium',
    '0358/0001': 'medium',
    '0358/0003': 'medium',
    '0380/0001': 'veryLarge',
    '0479/0001': 'medium',
    '0479/0002': 'medium',
    '0479/0003': 'medium',
    '0484/0001': 'large',
    '0491/0002': 'veryLarge',
    '0530/0001': 'veryLarge',
    '0555/0001': 'medium',
    '0567/0001': 'large',
    '0599/0001': 'small',
    '0601/0001': 'medium',
    '0604/0001': 'veryLarge',
    '0670/0006': 'medium',
    '0705/0001': 'large',
    '0710/0002': 'medium',
    '0710/0003': 'medium',
    '0711/0003': 'large',
    '0718/0001': 'medium',
    '0719/0001': 'medium',
    '0720/0001': 'veryLarge',
    '0746/0001': 'veryLarge',
    '0768/0002': 'large',
    '0780/0001': 'veryLarge',
    '0802/0000/0001': 'small',
    '0802/0001': 'small',
    '0802/0001/0001': 'medium',
    '0869/0063': 'veryLarge',
    '0888/0001': 'veryLarge',
    '0905/0001': 'large',
    '0924/0001': 'medium',
    '0924/0002': 'medium',
    '0925/0001': 'large',
    '0925/0002': 'small',
    '0978/0003': 'medium',
    '1003/0001': 'large',
};
