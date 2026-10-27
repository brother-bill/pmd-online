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
