/**
 * A Pokémon type's chip colour (`app-type-chip`): the main series' own
 * palette, so a player reads Water as blue at a glance. Each chip's lettering
 * is black or white, whichever contrasts more with its fill; the spec holds
 * every pair to WCAG 1.4.3's 4.5:1.
 */
export const TYPE_COLOURS: Readonly<Record<string, string>> = {
    Normal: '#a8a878',
    Fire: '#f08030',
    Water: '#6890f0',
    Electric: '#f8d030',
    Grass: '#78c850',
    Ice: '#98d8d8',
    Fighting: '#c03028',
    Poison: '#a040a0',
    Ground: '#e0c068',
    Flying: '#a890f0',
    Psychic: '#f85888',
    Bug: '#a8b820',
    Rock: '#b8a038',
    Ghost: '#705898',
    Dragon: '#7038f8',
    Dark: '#705848',
    Steel: '#b8b8d0',
    Fairy: '#ee99ac',
};

/** A type the table does not list (a future type, `???`). */
export const TYPE_COLOUR_UNKNOWN = '#68a090';

/** WCAG relative luminance of a `#rrggbb` colour. */
export function luminance(hex: string): number {
    const channel = (i: number) => {
        const c = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2);
}

/** WCAG contrast ratio of two `#rrggbb` colours. */
export function contrastRatio(a: string, b: string): number {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
    return (hi + 0.05) / (lo + 0.05);
}

/** A type's chip: its fill and the lettering (black or white) that reads on it. */
export function typeChipColours(type: string): { fill: string; ink: string } {
    const fill = TYPE_COLOURS[type] ?? TYPE_COLOUR_UNKNOWN;
    const ink = contrastRatio(fill, '#000000') >= contrastRatio(fill, '#ffffff') ? '#000000' : '#ffffff';
    return { fill, ink };
}

/** `a` laid over `b` at `share` (0..1), channel by channel in sRGB, as `#rrggbb`. */
export function mixHex(a: string, b: string, share: number): string {
    const channel = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
    return (
        '#' +
        [0, 1, 2]
            .map(i => Math.round(channel(a, i) * share + channel(b, i) * (1 - share)))
            .map(v => v.toString(16).padStart(2, '0'))
            .join('')
    );
}

/**
 * How much of a type's colour a move card mixes into the HUD panel (owner
 * 2026-11-04: "background faint colors of the typing of the move"): its lit
 * top corner, its body, and its hover. Faint on purpose: the card's words
 * stay the HUD's white and dim on every one of them (type-colours spec).
 */
export const TYPE_TINT_SHARE = { top: 0.3, body: 0.16, hover: 0.34 } as const;

/** A move card's colours for one type, all opaque. */
export interface TypeTint {
    /** The type's own colour (`TYPE_COLOURS`), for the icon badge. */
    readonly fill: string;
    /** Black or white, whichever reads on `fill` (the badge's glyph). */
    readonly ink: string;
    /** The card's strong left edge: the type colour, lifted toward white until it holds 3:1 on `body` (SC 1.4.11). */
    readonly accent: string;
    readonly top: string;
    readonly body: string;
    readonly hover: string;
}

/**
 * The tint of a type over `panel` (the HUD's `--dhud-panel-bg`, passed in so
 * this file stays free of HUD imports). Every type in `TYPE_COLOURS`, and the
 * unknown fallback, gets one.
 */
export function typeTint(type: string, panel: string): TypeTint {
    const { fill, ink } = typeChipColours(type);
    const body = mixHex(fill, panel, TYPE_TINT_SHARE.body);
    let accent = fill;
    for (let lift = 0.1; contrastRatio(accent, body) < 3 && lift <= 1; lift += 0.1) {
        accent = mixHex('#ffffff', fill, lift);
    }
    return {
        fill,
        ink,
        accent,
        top: mixHex(fill, panel, TYPE_TINT_SHARE.top),
        body,
        hover: mixHex(fill, panel, TYPE_TINT_SHARE.hover),
    };
}
