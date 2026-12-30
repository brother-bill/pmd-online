/**
 * The rule classes of SpriteCollab's form names: what the game does with a
 * form called 'Altcolor', 'Original', 'Mega_X', 'Cutscene' or 'Midnight'.
 *
 * SpriteCollab names its forms in words joined by '_' ('Original_Mega',
 * 'Mega_Z_Altcolor', 'Cutscene_Altcolor') and flags none of them, so what a
 * form IS has to be read off its words. This table is the one reading:
 *
 *  - `docs/audit/sprite-variants.md` (`pnpm run audit:sprite-variants`)
 *    classifies every name in SpriteCollab's tracker through it, and lists
 *    the names no rule takes under "Needs a decision";
 *  - the looks table (`altcolorLooksFrom` in sprite-sets.ts, written to
 *    `altcolor-looks.generated.ts`) offers exactly the forms of class
 *    `look`, so a new recolor word added here becomes a look at Chansey on
 *    the next `pnpm run generate:altcolor-looks`, with no code naming a
 *    species (owner 2026-12-19: "we approved alt colors, but why not
 *    original colors too?").
 *
 * The rules are tried in order and the first that takes a name wins. The
 * one rule this file cannot decide alone is `forme` (a form @pkmn knows as a
 * forme of that species): the audit passes the dex matcher in
 * (`ClassifyContext.isForme`, `formFor` in scripts/lib/spritecollab-tracker.ts).
 *
 * Kept free of imports: the emitter and the audit load it under plain node.
 */

/**
 * Words that make a form a RECOLOR: SpriteCollab's palette of the form the
 * other words name, same drawing, other colors. On their own they are a
 * palette of the base form, which is what a look is.
 *
 * - `Altcolor`: SpriteCollab's own alternate colors (240 forms).
 * - `Original`: Magearna's Original Color, its 500-year-old red and gold
 *   (0801/0001; 'Original_Mega' is its Mega in those colors). Pikachu's
 *   `Original_Cap` is the CAP from the original region, not a palette: two
 *   words, the second not a coat or a Mega, so `look-of-form` reads it as
 *   another form, and it is a forme (Pikachu-Original) before that.
 *
 * The value is the look's KIND, the word the Chansey menu names it with
 * (`story.register.menu.colors_<kind>`).
 */
export const RECOLOR_WORDS: Readonly<Record<string, LookKind>> = {
    altcolor: 'alt',
    original: 'original',
};

/** What a look is called at Chansey: 'alt' = "Alternate colors", 'original' = "Original colors". */
export type LookKind = 'alt' | 'original';

/** Coat words: a variant's shininess and gender, never a form of their own. */
export const COAT_WORDS: ReadonlySet<string> = new Set(['shiny', 'female', 'male']);

/** Mega words: 'Mega', a Mega's letter, and Primal Reversion, which the game plays as a Mega. */
const MEGA_WORDS: ReadonlySet<string> = new Set(['mega', 'x', 'y', 'z']);

/**
 * Words that make a form another DRAWING of the same Pokémon: SpriteCollab's
 * alternative art (`Alternate`, `Alternate2`), pre-release designs (`Beta`),
 * the PMD: Sky Temple remake's sheets (`Skytemple`), story poses
 * (`Cutscene`) and stand-ins for a sprite still to come (`Temp`). Not a
 * forme and not a palette, so never drawn.
 */
const ART_WORDS: ReadonlySet<string> = new Set(['alternate', 'alternate2', 'beta', 'skytemple', 'cutscene', 'temp']);

/** Dynamax words: PMD has no Dynamax. */
const DYNAMAX_WORDS: ReadonlySet<string> = new Set(['gigantamax', 'eternamax']);

/** A name's words, lower case: 'Mega_Z_Altcolor' → ['mega', 'z', 'altcolor']. */
export function formWords(name: string): string[] {
    return name.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

/** The rule classes, in the order they are tried. */
export type FormClass =
    | 'coat'
    | 'special'
    | 'look'
    | 'look-of-mega'
    | 'look-of-form'
    | 'dynamax'
    | 'mega'
    | 'art'
    | 'forme'
    | 'forme-variant'
    | 'forme-mega'
    | 'unclassified';

/** One rule: its class, what the game does with a form of it, and the test. */
export interface FormRule {
    readonly id: FormClass;
    /** How the game draws (or does not draw) a form of this class. Markdown, one sentence or two. */
    readonly treatment: string;
}

/** Where a name sits, for the rules that need more than its words. */
export interface ClassifyContext {
    /** SpriteCollab's dex id ('0801'); '0000' is its node of non-Pokémon sprites. */
    dex: string;
    /** True when the name is a coat under a form (`subgroups` below the form), not a form. */
    coat?: boolean;
    /**
     * True when @pkmn has a forme of this species that SpriteCollab draws with
     * this form (`formFor`). Absent: no dex matcher, and nothing is a forme.
     */
    isForme?: boolean;
    /**
     * True when the name extends the name of a forme of this species that
     * SpriteCollab draws another way ('Ruby_Cream_Berry_Sweet' for
     * Alcremie-Ruby-Cream, 'Wellspring_Mask' for Ogerpon-Wellspring).
     */
    extendsForme?: boolean;
}

/** The rules, with what each one means for the game. Order is the order `classifyForm` tries them. */
export const FORM_RULES: readonly FormRule[] = [
    {
        id: 'coat',
        treatment:
            'A coat under a form, not a form. `Shiny` is drawn for a shiny (`SpriteVariant.shiny`, `<form>/0001`); `Female` is drawn for a female (`SpriteVariant.female`, `<form>/<shiny>/0002`) and for a female forme of the dex (Meowstic-F, `formeFormVariant`), else the usual drawing. `Male` is never drawn.',
    },
    {
        id: 'special',
        treatment:
            "SpriteCollab's node 0000, which holds sprites that are no Pokémon. The game draws only `Substitute`, the doll a missing sprite falls back to.",
    },
    {
        id: 'look',
        treatment:
            'A palette of the base form (one recolor word: `RECOLOR_WORDS`). Offered at Chansey as a look and drawn in place of the usual colors; a shiny draws its `<form>/0001` and is offered the look only when that exists.',
    },
    {
        id: 'look-of-mega',
        treatment:
            'A palette of a Mega (a recolor word and Mega words). Drawn for a Mega whose look is that palette, when SpriteCollab has the art; until then the Mega draws as the Mega rule draws it.',
    },
    {
        id: 'look-of-form',
        treatment:
            'A palette of another form (a recolor word and any other word). Not drawn: a form asked for wins over the look.',
    },
    {
        id: 'dynamax',
        treatment: 'Gigantamax or Eternamax. Never drawn: PMD has no Dynamax.',
    },
    {
        id: 'mega',
        treatment:
            'A Mega or Primal forme. Drawn by the Mega rule (`MegaRule`): its own letter only, the shiny Mega before the plain one.',
    },
    {
        id: 'art',
        treatment:
            'Another drawing of the same Pokémon: alternative art, a beta design, a Sky Temple sheet, a cutscene pose or a stand-in (`ART_WORDS`). Never drawn.',
    },
    {
        id: 'forme',
        treatment:
            'A forme @pkmn knows for that species (`formFor`). Drawn when the Pokémon is in it, kept in it or arrived as it (`speciesFormVariant`, `arrivedFormVariant`).',
    },
    {
        id: 'forme-variant',
        treatment:
            "Another form of a forme SpriteCollab draws several ways (its name extends the forme's: Alcremie's sweets, Ogerpon's Tera masks). Not drawn: the forme draws the one form `formFor` matches.",
    },
    {
        id: 'forme-mega',
        treatment:
            'A Mega of a non-base form (Mega words and a forme word: `Stretchy_Mega`, `Shadow_Mega_X`). Not drawn: no Pokémon in the game is both.',
    },
    {
        id: 'unclassified',
        treatment: 'No rule takes it. Not drawn, and listed under "Needs a decision".',
    },
];

/** The recolor word in `words`, if any: its look kind. */
export function recolorKind(words: readonly string[]): LookKind | null {
    for (const word of words) {
        const kind = RECOLOR_WORDS[word];
        if (kind) return kind;
    }
    return null;
}

/** The words that name a form, less its coat words ('Original_Shiny' → ['original']). */
export function formOnlyWords(name: string): string[] {
    return formWords(name).filter(word => !COAT_WORDS.has(word));
}

/**
 * The class of a SpriteCollab name: the first rule in `FORM_RULES` that
 * takes it. A name may be a variant's full name ('Original_Shiny'): its coat
 * words are set aside first, so it classes as its form ('Original').
 */
export function classifyForm(name: string, context: ClassifyContext): FormClass {
    if (context.coat) return 'coat';
    if (context.dex === '0000') return 'special';
    const words = formOnlyWords(name);
    if (words.length === 0) return 'coat';
    const recolor = words.filter(word => word in RECOLOR_WORDS);
    const rest = words.filter(word => !(word in RECOLOR_WORDS));
    // A recolor word plus a word that is NOT a coat or a Mega is a form whose
    // first word happens to be a recolor's ('Original_Cap'): a forme first.
    if (recolor.length === 1 && rest.length === 0) return 'look';
    if (recolor.length === 1 && rest.includes('mega') && rest.every(word => MEGA_WORDS.has(word))) {
        return 'look-of-mega';
    }
    if (recolor.length === 1 && !context.isForme) return 'look-of-form';
    if (words.some(word => DYNAMAX_WORDS.has(word))) return 'dynamax';
    if (words[0] === 'primal' && words.length === 1) return 'mega';
    if (words[0] === 'mega' && words.every(word => MEGA_WORDS.has(word))) return 'mega';
    if (words.some(word => ART_WORDS.has(word))) return 'art';
    if (context.isForme) return 'forme';
    if (context.extendsForme) return 'forme-variant';
    if (words.includes('mega')) return 'forme-mega';
    return 'unclassified';
}
