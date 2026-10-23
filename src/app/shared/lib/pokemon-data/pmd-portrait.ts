import { pmdGenerations as gens } from './pmd-generations';
import { PORTRAIT_FORMS } from './portrait-forms.generated';

/** SpriteCollab's variant path is form / shiny / gender; this is the shiny segment. */
const SHINY = '0001';
const BASE_VARIANT = '0000';

/** Where a species' portrait is: its dex directory, and the variants to try in order. */
export interface PortraitVariants {
    /** `portraits/<dexId>/`: the dex number, padded — never the Substitute's 0000. */
    dexId: string;
    /** Manifest variant keys, best first ('0001/0001', '0001', '0000/0001', '0000'). */
    variants: readonly string[];
}

/**
 * The portrait variants a species is drawn with, best first: its forme's
 * (`PORTRAIT_FORMS`, generated from SpriteCollab's tracker), then the base
 * form's — a forme SpriteCollab has no portrait for is drawn as its species.
 * A shiny asks for each one's recolour before its plain coat, so a shiny
 * Squawkabilly-Blue with no blue recolour is still blue.
 *
 * By dex number, whatever the sprites: portrait coverage is not sprite
 * coverage (`getPMDSpriteInfo` says Substitute for 931, which HAS
 * portraits). Null for a species the dex does not know.
 */
export function portraitVariantsFor(
    speciesName: string,
    options: { shiny?: boolean } = {},
    genNum = 9,
): PortraitVariants | null {
    const species = gens.get(genNum).species.get(speciesName);
    if (!species || species.num <= 0) return null;
    const forme = PORTRAIT_FORMS[species.num]?.[species.forme] ?? BASE_VARIANT;
    const plains = forme === BASE_VARIANT ? [forme] : [forme, BASE_VARIANT];
    const variants = plains.flatMap(plain => (options.shiny ? [portraitShinyOf(plain), plain] : [plain]));
    return { dexId: String(species.num).padStart(4, '0'), variants };
}

/** '0001' → '0001/0001'; a female '0000/0000/0002' → '0000/0001/0002'. */
export function portraitShinyOf(variant: string): string {
    const [form, , ...rest] = variant.split('/');
    return [form, SHINY, ...rest].join('/');
}
