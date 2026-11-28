/**
 * The shape of a species' portrait manifest on the CDN,
 * `portraits/<dex4>/manifest.json`. Its own file so the loader and the pure
 * pick (`portrait-pick.ts`) both read it without importing each other; the
 * loader re-exports both names.
 */

/** One SpriteCollab variant (form / shiny / gender) and the faces it has. */
export interface PortraitVariant {
    id: string;
    path: string;
    traits: string[];
    non_40x40?: {
        trait: string;
        file: string;
        w: number | null;
        h: number | null;
    }[];
}

export interface PortraitManifest {
    id: string;
    default_variant: string;
    variants: Record<string, PortraitVariant>;
    non40?: { rel: string; w: number; h: number }[];
}
