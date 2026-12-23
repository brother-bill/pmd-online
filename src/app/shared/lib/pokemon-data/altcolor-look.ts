import { ALTCOLOR_LOOKS } from './altcolor-looks.generated';
import { pmdGenerations as gens } from './pmd-generations';

/**
 * A Pokémon's LOOK: one of SpriteCollab's recolors of its species
 * (player request 2026-12-15, "use the alternate sprites and portraits";
 * owner 2026-12-16: picked at Chansey "like Meloetta", alts as an option).
 * A recolor is any form of rule class `look` (src/testing/sprite-form-classes.ts,
 * `RECOLOR_WORDS`): SpriteCollab's `Altcolor` forms, and its `Original`
 * (owner 2026-12-19: "why not original colors too?", Magearna's Original
 * Color). The table is generated, so no code here names a species.
 *
 * Cosmetic only. Stored on the roster row as `look` (schema v16): absent is
 * the usual colors, `n` is the species' n-th look in SpriteCollab's form
 * number order (one per species today, whichever kind it is). It is a
 * NUMBER, not a form id, so it survives an evolution: a Charmander in its
 * alt colors becomes a Charizard in Charizard's (form 0004, where
 * Charmander's is 0001). A look the species has no art for draws the usual
 * colors, and is never offered.
 *
 * A shiny keeps its own coat: a shiny Pokémon is offered a look only when
 * the alt has a shiny sheet too, and draws that one. The ✨ badge then
 * still names a shiny, on a shiny sheet.
 *
 * The form drawn otherwise wins over the look: a Pokémon kept in a forme
 * (Meloetta-Pirouette), one that arrived as a form (an Unown B) and a
 * regional forme are offered no look and draw that form as before. A Mega
 * draws its own recolor in the look when SpriteCollab has one
 * ('Original_Mega', 'Mega_Altcolor': `pickSpriteVariant`), and the Mega as
 * before when it has not, so a Mega whose recolor is still to be drawn
 * lights up on the CDN re-ingest that brings it, with no change here.
 */
export interface AltcolorLook {
    /** SpriteCollab's form number, the same under sprites/ and portraits/ ('0001'). */
    readonly form: string;
    /** Which recolor (`LookKind`): absent for an `Altcolor`, 'original' for an `Original`. */
    readonly kind?: 'original';
    /** The CDN carries the plain coat (`Altcolor`, `Original`). */
    readonly plain: boolean;
    /** The CDN carries its shiny (`Altcolor_Shiny`, `Original_Shiny`). */
    readonly shiny: boolean;
    /**
     * Core animations the alt has no sheet for: drawn from the base coat's
     * sheet, per animation (`PokemonSpriteManager`, borrowed animations).
     */
    readonly lacks?: readonly string[];
}

/**
 * What a look is called at Chansey: 'alt' an `Altcolor` ("Alternate
 * colors"), 'original' an `Original` ("Original colors").
 */
export type LookKind = 'alt' | 'original';

/** The highest look a save or a peer may name (the RxDB and presence bound). */
export const ALTCOLOR_LOOK_MAX = 9;

/** The fields a look is read from (`PmdRosterEntry` fits). */
export interface LookSource {
    species: string;
    shiny?: boolean;
    /** The stored look: 1-based alt number, absent / 0 = the usual colors. */
    look?: number | null;
}

/**
 * The altcolor forms of `species`, in look order. Empty for a species the
 * dex does not know, and for any forme other than the base one
 * (SpriteCollab draws an altcolor of the base form only).
 */
export function altcolorLooksOf(species: string, genNum = 9): readonly AltcolorLook[] {
    // A name read off a save or a peer can be anything whatever the type says.
    if (typeof species !== 'string' || species === '') return [];
    const entry = gens.get(genNum).species.get(species);
    if (!entry || entry.num <= 0 || entry.forme) return [];
    return ALTCOLOR_LOOKS[entry.num] ?? [];
}

/** Whether `look` is a coat this species draws for a Pokémon of this shininess. */
function drawsCoat(look: AltcolorLook, shiny: boolean): boolean {
    return shiny ? look.shiny : look.plain;
}

/**
 * The looks a Pokémon may pick at Chansey: the 1-based numbers of its
 * species' altcolors that carry its coat. Empty for a species with none,
 * which is every species but 217 (and the menu then shows nothing new).
 */
export function lookChoices(entry: LookSource): number[] {
    return altcolorLooksOf(entry.species).flatMap((look, i) =>
        drawsCoat(look, entry.shiny === true) ? [i + 1] : [],
    );
}

/**
 * The SpriteCollab form a Pokémon's look draws ('0001'), or null for its
 * usual colors: no look, a look its species has no art for, or a coat the
 * alt does not carry.
 */
export function lookForm(entry: LookSource): string | null {
    const n = entry.look;
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > ALTCOLOR_LOOK_MAX) return null;
    const look = altcolorLooksOf(entry.species)[n - 1];
    return look && drawsCoat(look, entry.shiny === true) ? look.form : null;
}

/** What look `n` of `species` is called (`LookKind`), or null when the species has no look `n`. */
export function lookKind(species: string, n: number): LookKind | null {
    const look = Number.isInteger(n) && n >= 1 ? altcolorLooksOf(species)[n - 1] : undefined;
    return look ? (look.kind ?? 'alt') : null;
}

/**
 * The look after `current` in the switch at Chansey: usual → alt 1 → … →
 * the last alt → usual. With one alt (every species today) it is a toggle.
 * A stored look that is no longer a choice (it evolved into a species whose
 * alts differ) steps to the first choice.
 */
export function nextLook(current: number | null | undefined, choices: readonly number[]): number | null {
    if (choices.length === 0) return null;
    const at = current ? choices.indexOf(current) : -1;
    if (current && at === -1) return choices[0];
    return at + 1 < choices.length ? choices[at + 1] : null;
}
