import type { AccessorySlot } from '../sprites/accessory-pose';
import type { CropRect } from './wardrobe-art';

/**
 * The 60 pieces in `docs/art/wardrobe-src/` (PixelLab's 48 from 2026-10-04,
 * ten from crafting v2 and the Bloom Crown on 2026-11-18, and the Trial
 * Laurel, drawn in their style on 2026-12-25) and what each one became:
 * `Wear_<source>.None.png` → the `ACCESSORIES` row `id`, in `slot`. Read by `scripts/convert-wardrobe-art.ts`, which prints each row's
 * `pixels`, and by `wardrobe-art.spec.ts`, which re-runs that conversion and
 * fails when a committed row no longer matches its source PNG.
 *
 * `crop` keeps part of the trimmed icon, for a face piece whose strap or
 * tube would otherwise shrink the lenses to fit the slot.
 */
export interface WardrobeSource {
    source: string;
    id: string;
    slot: AccessorySlot;
    crop?: CropRect;
}

const piece = (slot: AccessorySlot) => (source: string, crop?: CropRect): WardrobeSource =>
    ({ source, id: kebab(source), slot, ...(crop ? { crop } : {}) });
const hat = piece('hat');
const face = piece('face');
const neck = piece('neck');
/** A held item's look (crafting v2): only a look, so its id says so. */
const look = (row: WardrobeSource): WardrobeSource => ({ ...row, id: `${row.id}-look` });

/** `Flower_Crown` → `flower-crown`, `3D_Glasses` → `3d-glasses`. */
export function kebab(source: string): string {
    return source.toLowerCase().replace(/_/g, '-');
}

export const WARDROBE_SOURCES: readonly WardrobeSource[] = [
    hat('Flower_Crown'), hat('Wizard_Hat'), hat('Pirate_Hat'), hat('Cowboy_Hat'), hat('Beanie'),
    hat('Cap'), hat('Witch_Hat'), hat('Crown'), hat('Tiara'), hat('Viking_Helm'),
    hat('Santa_Hat'), hat('Bunny_Ears'), hat('Sailor_Hat'), hat('Pith_Helmet'), hat('Grad_Cap'),
    hat('Headphones'), hat('Bandana_Head'), hat('Visor'), hat('Propeller_Cap'), hat('Knight_Helm'),
    hat('Mushroom_Hat'), hat('Halo'), hat('Cat_Ears'), hat('Leaf_Hat'), hat('Sprout'),

    face('Round_Glasses'), face('Star_Glasses'), face('Heart_Glasses'), face('Goggles', { x: 0, y: 0, width: 16, height: 8 }), face('Eyepatch'),
    face('3D_Glasses'), face('Nerd_Glasses'), face('Masquerade'), face('Ski_Goggles'), face('Snorkel', { x: 0, y: 4, width: 14, height: 8 }),

    neck('Scarf_Red'), neck('Scarf_Striped'), neck('Neck_Bandana'), neck('Pearl_Necklace'), neck('Bell_Collar'),
    neck('Flower_Lei'), neck('Cape'), neck('Medal'), neck('Necktie'), neck('Choker'),
    neck('Bowtie_Polka'), neck('Clover_Pin'), neck('Feather_Pin'),

    // Crafting v2 (doc 53 §15).
    look(neck('Pecha_Scarf')), look(neck('Defense_Scarf')), look(hat('Power_Band')), look(hat('Special_Band')),
    look(hat('Zinc_Band')), look(face('XRay_Specs')), look(face('Insomniscope')),
    neck('Guild_Badge'), hat('Explorer_Hat'), hat('Ribbon_Bow'),

    // Flower crafts (2026-11-18): the crown of picked blooms.
    hat('Bloom_Crown'),

    // The Weekly Trial's clear (doc 87 §10.2).
    hat('Trial_Laurel'),
];
