/**
 * IQ groups for the 16 Paradox Pokémon that live in the wild (doc 115 §4,
 * owner 2027-01-01). Hand-written: none has an egg group, so the egg-group
 * rule put all of them in group C (Aggressor) alike, as it once did the
 * legendaries (`pmd-iq-legendary.ts`).
 *
 * One rule, pinned by `pmd-iq-paradox.spec.ts`: each takes the group of the
 * Pokémon it resembles. Gouging Fire, Raging Bolt, Iron Boulder and Iron
 * Crown have no place in the game yet and no row here.
 */
interface ParadoxIq {
    readonly group: string;
    /** The Pokémon it resembles, whose group it takes. */
    readonly like: string;
}

/** By dex number. */
export const PARADOX_IQ: Readonly<Record<number, ParadoxIq>> = {
    984: { group: 'E', like: 'Donphan' }, // Great Tusk
    985: { group: 'B', like: 'Jigglypuff' }, // Scream Tail
    986: { group: 'F', like: 'Amoonguss' }, // Brute Bonnet
    987: { group: 'G', like: 'Misdreavus' }, // Flutter Mane
    988: { group: 'A', like: 'Volcarona' }, // Slither Wing
    989: { group: 'A', like: 'Magneton' }, // Sandy Shocks
    990: { group: 'E', like: 'Donphan' }, // Iron Treads
    991: { group: 'B', like: 'Delibird' }, // Iron Bundle
    992: { group: 'E', like: 'Hariyama' }, // Iron Hands
    993: { group: 'C', like: 'Hydreigon' }, // Iron Jugulis
    994: { group: 'A', like: 'Volcarona' }, // Iron Moth
    995: { group: 'C', like: 'Tyranitar' }, // Iron Thorns
    1005: { group: 'E', like: 'Salamence' }, // Roaring Moon
    1006: { group: 'F', like: 'Gallade' }, // Iron Valiant
    1009: { group: 'D', like: 'Suicune' }, // Walking Wake
    1010: { group: 'D', like: 'Virizion' }, // Iron Leaves
};
