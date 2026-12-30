import { pmdGenerations as gens } from './pmd-generations';
import { PORTRAIT_FORMS } from './portrait-forms.generated';

/** SpriteCollab's variant path is form / shiny / gender; this is the shiny segment. */
const SHINY = '0001';
/** …and the gender segment of a female drawing ('0000/0000/0002'). */
const FEMALE = '0002';
const BASE_VARIANT = '0000';

/** Where a species' portrait is: its dex directory, and the variants to try in order. */
export interface PortraitVariants {
    /** `portraits/<dexId>/`: the dex number, padded — never the Substitute's 0000. */
    dexId: string;
    /** Manifest variant keys, best first ('0001/0001', '0001', '0000/0001', '0000'). */
    variants: readonly string[];
}

/**
 * The exact form a Pokémon arrived as from another game, where PMD shows it
 * as its species (`ArrivedAs` in pmd-contracts: Minecraft's Unown B is
 * `{ id: 'unownb', name: 'Unown-B' }` on an Unown). Only its `name` is read.
 */
export interface ArrivedFormName {
    name: string;
}

/** What a Pokémon is drawn as beyond its species. */
export interface PortraitVariantOptions {
    shiny?: boolean;
    /** The form it arrived as (`arrivedFormVariant`); absent or null = its species' own. */
    arrivedAs?: ArrivedFormName | null;
    /**
     * The altcolor form its look draws ('0001', `lookForm` in
     * altcolor-look.ts); absent or null = its usual colors. A form it arrived
     * as, or its own forme's, wins over it.
     */
    look?: string | null;
    /** A female: each form's female drawing is tried before its usual one (`femaleVariantOf`). */
    female?: boolean;
}

/** Cobblemon spellings of a forme SpriteCollab names in words. */
const ARRIVED_FORME_ALIASES: Readonly<Record<string, string>> = {
    '!': 'Exclamation',
    '?': 'Question',
};

/** Case, accents and punctuation ignored: 'La-Reine' is 'La Reine'. */
const formeKey = (forme: string): string =>
    forme
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '');

/**
 * The SpriteCollab form ('0001') a Pokémon that arrived as another form of
 * its species is drawn with, for its portrait AND its sprite: the form
 * number is SpriteCollab's, the same under portraits/ and sprites/
 * (`PORTRAIT_FORMS`). An Unown that arrived as Unown-B is form 0001, a
 * Flabébé-Blue 0003, an Unown-! 0026 (SpriteCollab's Exclamation).
 *
 * Null, so the caller draws the species' own art, when:
 *  - nothing is set, or the species is unknown;
 *  - `arrivedAs` names another species (a Flabébé-Blue that has since
 *    evolved into Floette): never another species' art;
 *  - the form is a battle state (a Mega Showdown Mega, a Gigantamax, Zen
 *    Mode): PMD plays it as its species, and a battle state is shown only
 *    in battle (`MegaRule`, sprite-variant.ts);
 *  - SpriteCollab has no such form (Pikachu-Alola-Bias, a Furfrou trim it
 *    lacks): the species' own art is the nearest it has.
 */
export function arrivedFormVariant(
    speciesName: string,
    arrivedAs: ArrivedFormName | null | undefined,
    genNum = 9,
): string | null {
    if (!arrivedAs) return null;
    const dex = gens.get(genNum).species;
    const species = dex.get(speciesName);
    if (!species || species.num <= 0) return null;
    // NFC both: @pkmn spells Flabébé with combining accents, a wire may not.
    const prefix = `${species.name.normalize('NFC')}-`;
    const arrived = arrivedAs.name.normalize('NFC');
    if (!arrived.startsWith(prefix)) return null;
    const forme = arrived.slice(prefix.length);
    const exact = dex.get(arrivedAs.name);
    if (exact?.num === species.num && (exact.battleOnly || exact.forme.endsWith('Gmax'))) return null;
    const wanted = formeKey(ARRIVED_FORME_ALIASES[forme] ?? forme);
    const match = Object.entries(PORTRAIT_FORMS[species.num] ?? {}).find(
        // A female forme's entry is a gender variant ('0000/0000/0002'), never a form.
        ([name, variant]) => formeKey(name) === wanted && !variant.includes('/'),
    );
    return match?.[1] ?? null;
}

/**
 * The portrait variants a species is drawn with, best first: the form it
 * arrived as (`arrivedFormVariant`), else its forme's (`PORTRAIT_FORMS`,
 * generated from SpriteCollab's tracker), then the base form's — a forme
 * SpriteCollab has no portrait for is drawn as its species. A shiny asks
 * for each one's recolour before its plain coat, so a shiny
 * Squawkabilly-Blue with no blue recolour is still blue. A look
 * (`options.look`, an altcolor) comes first when no form does, then the
 * usual face. A female (`options.female`) asks for each one's female
 * drawing first, and the coat outranks it: a shiny with no shiny female
 * face wears the usual shiny one, never the plain female.
 *
 * By dex number, whatever the sprites: portrait coverage is not sprite
 * coverage (`getPMDSpriteInfo` says Substitute for 931, which HAS
 * portraits). Null for a species the dex does not know.
 */
export function portraitVariantsFor(
    speciesName: string,
    options: PortraitVariantOptions = {},
    genNum = 9,
): PortraitVariants | null {
    const species = gens.get(genNum).species.get(speciesName);
    if (!species || species.num <= 0) return null;
    const formed =
        arrivedFormVariant(speciesName, options.arrivedAs, genNum) ?? PORTRAIT_FORMS[species.num]?.[species.forme];
    const dexId = String(species.num).padStart(4, '0');
    if (!formed && options.look) {
        // A look keeps its coat (altcolor-look.ts): a shiny with no alt-shiny
        // portrait falls back to its own shiny face, never to the plain alt.
        const look = options.look;
        const variants = options.shiny
            ? [portraitShinyOf(look), portraitShinyOf(BASE_VARIANT), BASE_VARIANT]
            : [look, BASE_VARIANT];
        return { dexId, variants: withFemale(variants, options.female) };
    }
    const forme = formed ?? BASE_VARIANT;
    const plains = forme === BASE_VARIANT ? [forme] : [forme, BASE_VARIANT];
    const variants = plains.flatMap(plain => (options.shiny ? [portraitShinyOf(plain), plain] : [plain]));
    return { dexId, variants: withFemale(variants, options.female) };
}

/** `variants` with each one's female drawing before it, for a female. */
export function withFemale(variants: readonly string[], female: boolean | undefined): string[] {
    if (!female) return [...variants];
    return [...new Set(variants.flatMap(variant => [femaleVariantOf(variant) ?? variant, variant]))];
}

/**
 * The SpriteCollab variant a species NAME's own forme is drawn with, under
 * portraits/ and sprites/ alike (`PORTRAIT_FORMS`): a form number, as a
 * phases boss's Deoxys-Defense is form 0002, or the base form's female
 * variant ('0000/0000/0002') for the four female formes of the dex
 * (Meowstic-F, Indeedee-F, Basculegion-F, Oinkologne-F). Its shiny is
 * `portraitShinyOf`'s, never `<variant>/0001`. Null for a base forme, a
 * forme SpriteCollab has no entry for, and a name the dex does not know.
 */
export function formeFormVariant(speciesName: string, genNum = 9): string | null {
    const species = gens.get(genNum).species.get(speciesName);
    if (!species || species.num <= 0 || !species.forme) return null;
    return PORTRAIT_FORMS[species.num]?.[species.forme] ?? null;
}

/** '0001' → '0001/0001'; a female '0000/0000/0002' → '0000/0001/0002'. */
export function portraitShinyOf(variant: string): string {
    const [form, , ...rest] = variant.split('/');
    return [form, SHINY, ...rest].join('/');
}

/**
 * The female drawing of a variant, SpriteCollab's form / shiny / gender path:
 * '0000' → '0000/0000/0002', '0001/0001' → '0001/0001/0002'. Null for one
 * that names a gender already (Meowstic-F's '0000/0000/0002').
 */
export function femaleVariantOf(variant: string): string | null {
    const [form, shiny = BASE_VARIANT, gender] = variant.split('/');
    return gender === undefined ? [form, shiny, FEMALE].join('/') : null;
}
