/**
 * Where the Substitute doll stands in for art SpriteCollab has not drawn
 * (owner 2026-12-29, doc 109 §3.1: "where a sprite is missing, show the
 * substitute sprite and keep its own stats, types and ability. Same for any
 * other missing animation").
 *
 * Hand-written, beside `sprite-coverage.ts`, which is generated and knows only
 * whole dex numbers. `sprite-sets.spec.ts` holds both lists to the CDN: a row
 * whose art lands fails there until it goes.
 */
import { SUBSTITUTE_SPRITE_ID } from '../lib/sprites/substitute-doll';

/**
 * Forms with no sprite of their own on a species that has one, by the dex's
 * name, with the sprite and SpriteCollab form each would be drawn from. Each
 * is the doll, never its base species: a Galarian Stunfisk drawn as a usual
 * Stunfisk is a Ground and Steel type that looks Ground and Electric. The two
 * Necrozma forms (doc 113 §10) have a portrait of their own and no sprite.
 */
export const SPRITELESS_FORMS: Readonly<Record<string, { readonly sprite: string; readonly form: string }>> = {
    'Stunfisk-Galar': { sprite: '0618', form: '0001' },
    'Necrozma-Dusk-Mane': { sprite: '0800', form: '0001' },
    'Necrozma-Dawn-Wings': { sprite: '0800', form: '0002' },
};

/**
 * Species with no sprite at all that live in a dungeon anyway, as the doll
 * under their own name, portrait, stats, types and ability (doc 115 §4, owner
 * 2026-12-31). Every other species without a sprite stays off the floors
 * (`canLiveWild`), so this is a list somebody chose, not a rule. When the art
 * lands, `sprite-sets.spec.ts` fails until the row goes.
 */
export const SPRITELESS_WILD: ReadonlySet<string> = new Set(['Brute Bonnet', 'Iron Jugulis']);

/** Is this a form drawn as the Substitute doll because it has no sprite of its own? */
export function isSpritelessForm(species: string): boolean {
    return Object.hasOwn(SPRITELESS_FORMS, species);
}

/**
 * The `sprites/<id>` directory a body of sprite `spriteId` in `form` loads:
 * the doll's for a form with no sprite, else its own. For every loader that
 * knows a Pokémon by its dex number (a party member, the walker in town, the
 * 3D views' sheets, a still), which a form shares with its base species.
 */
export function spriteDirectoryOf(spriteId: string, form: string | undefined): string {
    const drawsNothing = Object.values(SPRITELESS_FORMS).some(gap => gap.sprite === spriteId && gap.form === form);
    return drawsNothing ? SUBSTITUTE_SPRITE_ID : spriteId;
}

/**
 * Sprites whose missing animations the doll plays, by padded dex number, each
 * with the animations it lacks: the body turns into the doll for that moment
 * and back. Sirfetch'd has Idle and Walk, and no Attack, Hurt or Sleep.
 *
 * A list and not a rule for every sprite: other species on the CDN lack one
 * too (`sprite-sets.spec.ts`, `KNOWN`), and some of them lack Walk, which
 * would have them flicker between two bodies at every step.
 */
const DOLL_ANIMATIONS: Readonly<Record<string, readonly string[]>> = {
    '0865': ['Attack', 'Hurt', 'Sleep'],
};

/** The animations the Substitute doll plays for sprite `spriteId`; none for almost every sprite. */
export function dollAnimationsOf(spriteId: string): readonly string[] {
    return DOLL_ANIMATIONS[spriteId] ?? [];
}
