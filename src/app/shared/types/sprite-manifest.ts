/**
 * A manifest variant's metadata, as the CDN writes it.
 *
 * WHAT a variant is — shiny, mega, female, another form — is read off its
 * `name` by `variantTraits` (sprite-variant.ts), never off the flags. This
 * type used to promise camelCase `isShiny`/`isMega` flags no manifest has
 * ever carried, so every shiny and mega lookup found nothing.
 */
export interface PokemonVariant {
    /** Manifest key: '0000', '0000/0001' (shiny), '0001/0001' (mega shiny)… */
    id: string;
    /** '0000' (the base), 'Shiny', 'Mega_X', 'Mega_X_Shiny', 'Female'… */
    name: string;
    path: string;
    /** The CDN's own flags — unreliable, see `variantTraits`. Not read. */
    is_shiny?: boolean;
    is_female?: boolean;
    is_mega?: boolean;
    is_gigantamax?: boolean;
    is_altcolor?: boolean;
}

export interface AnimationMetadata {
    frame_width: number;
    frame_height: number;
    frame_count: number;
    durations: number[];
    /**
     * The CDN's guess at the rows the sheet draws. It leaves out rows that
     * are drawn (391 sheets), so only `sheetDirections` reads it, and only
     * without an atlas.
     */
    available_directions?: string[];
    files: {
        Anim?: { image: string; json: string };
        Shadow?: { image: string; json: string };
        offset_data?: string;
        Offsets?: { image: string; json: string };
    };
}

export interface PokemonManifest {
    id: string;
    name: string;
    default_variant: string;
    variants: Record<
        string,
        {
            animations: Record<string, AnimationMetadata>;
            metadata: PokemonVariant;
        }
    >;
}
