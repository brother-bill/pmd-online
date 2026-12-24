import {
    FORM_SHADOW_SIZES,
    LARGE_SHADOW_DEX_NOS,
    SMALL_SHADOW_DEX_NOS,
    VERY_LARGE_SHADOW_DEX_NOS,
    type ShadowSize,
} from './shadow-sizes.generated';

export type { ShadowSize };

/**
 * What a Pokémon stands on: a black shadow in its species' own size, or its
 * side's circle, one step bigger (owner 2026-12-24, version B).
 *
 * The SIZE is the species' and form's (`shadowSizeOf`, the generated table).
 * It is one of four fixed sizes: nothing stretches to a body, a size is the
 * same in every frame and direction, and a shadow the body covers stays
 * covered (Diglett).
 *
 * The TONE is whose side it is on (Discord 2026-12-12, owner 2026-12-19), so
 * friend reads from foe at a glance without the minimap or the HP bars:
 *
 * - `team`: the leader, every Pokémon fighting on the leader's side (party
 *   partners, an escort or guest walking with the team) and a co-op
 *   teammate's ghost. A yellow circle, with a darker orange one inside it in
 *   the shadow's original size.
 * - `plain`: everything else, wild Pokémon, shopkeepers, bosses and outlaws
 *   included, and every Pokémon outside a dungeon. Black.
 *
 * The Colosseum's red and blue sides stand on circles of the same widths
 * (`CIRCLE_WIDTH_PX`), in their own colors.
 *
 * Yellow on black also differs in lightness, not only in hue, so the cue
 * survives every kind of color blindness (WCAG 1.4.1); it is never the only
 * mark either, since the minimap and the HP bars still tell the sides apart.
 */
export type ShadowTone = 'plain' | 'team';

/** The black shadow's width, px: the sheet's own green, red and blue rings. A very large body has no bigger one drawn for it. */
export const SHADOW_WIDTH_PX: Readonly<Record<ShadowSize, number>> = { small: 8, medium: 14, large: 22, veryLarge: 22 };

/** A side's circle, px wide: one step bigger than the shadow. */
export const CIRCLE_WIDTH_PX: Readonly<Record<ShadowSize, number>> = { small: 14, medium: 22, large: 30, veryLarge: 44 };

/** The orange circle inside the team's, px wide: the shadow's original size, and for a very large body the circle's shape a little smaller. */
export const INNER_CIRCLE_WIDTH_PX: Readonly<Record<ShadowSize, number>> = { ...SHADOW_WIDTH_PX, veryLarge: 36 };

/**
 * The team circle's colors. The yellow is a saturated gold, not a pale one:
 * Tiny Woods' sand is `#efd75f`, and a first try at `#f8d030` all but
 * vanished into it on the first floor a player sees (e2e build, 2026-12-20).
 * `#ffb800` stands out there and on Mt. Steel's orange rock alike, and still
 * reads as yellow.
 */
export const TEAM_CIRCLE = { outer: 0xffb800, inner: 0xe07a00 } as const;

/**
 * Each oval by its width: how wide its rows are, px, from the top row to the
 * middle, mirrored below. 8, 14 and 22 are the sheets' own rings, pixel for
 * pixel; 30, 36 and 44 carry the same shape on.
 */
export const SHADOW_OVALS: Readonly<Record<number, readonly number[]>> = {
    8: [6, 8],
    14: [6, 12, 14],
    22: [8, 16, 20, 22],
    30: [10, 20, 26, 28, 30],
    36: [12, 22, 28, 32, 34, 36, 36],
    44: [16, 26, 32, 36, 40, 42, 44, 44],
};

/**
 * The size of `spriteId`'s shadow, drawn as manifest variant `variantId`
 * (`0001/0001`): the form's own when the table lists it, else what it
 * inherits (a shiny its form's, a form its species'), and medium for a
 * species the table does not know.
 */
export function shadowSizeOf(spriteId: string, variantId = '0000'): ShadowSize {
    const id = spriteId.padStart(4, '0');
    for (let form = variantId; form; form = form.slice(0, Math.max(0, form.lastIndexOf('/')))) {
        const size = FORM_SHADOW_SIZES[`${id}/${form}`];
        if (size) return size;
    }
    const dex = Number(id);
    if (SMALL_SHADOW_DEX_NOS.has(dex)) return 'small';
    if (LARGE_SHADOW_DEX_NOS.has(dex)) return 'large';
    return VERY_LARGE_SHADOW_DEX_NOS.has(dex) ? 'veryLarge' : 'medium';
}
