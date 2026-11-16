import { WORLD_PARTY_TAG_RE } from '@singularity/pmd-contracts';
import { teamIdAt, teamLetter, teamShape } from '../lib/dojo-ruleset';
import { PARTY_TAG_COLOURS } from '../../../shared/config/ui-colours.config';

/**
 * How a party tag (`pt`, doc 50 §7a.3) is SHOWN: a colour, a shape and a
 * letter, every one of them a pure function of the three hex digits, so every
 * viewer draws the same party the same way with no coordination.
 *
 * Never colour alone (WCAG 1.4.1). The shape and letter are the dojo's team
 * marks (`teamShape` / `teamLetter`, what the party sidebar's `teamMarkFor`
 * shows), so a tag reads like the marks the game already teaches:
 *
 *  - the colour is `pt mod 8` — the low three bits;
 *  - the shape is the second hex digit, mod 8;
 *  - the letter is the third hex digit, A to P.
 *
 * Three different digits, so two parties that share a colour still usually
 * differ in shape or letter: 8 × 8 × 16 marks for a 12-bit tag. A collision
 * is harmless (the tag is cosmetic, and your own party is known through `wid`,
 * never through this), only less legible.
 */
export interface PartyTagMark {
    /** One of `PARTY_TAG_COLOURS` — a canvas text colour or a CSS value. */
    colour: string;
    /** Decorative: what the eye groups by. */
    shape: string;
    /** The mark's name — what a screen reader or a colour-blind player reads. */
    letter: string;
    /** Shape then letter, as a label shows it (`◆K`). */
    glyph: string;
}

/** The mark for a party tag, or null for anything that is not one. */
export function partyTagMark(pt: string | undefined): PartyTagMark | null {
    if (!pt || !WORLD_PARTY_TAG_RE.test(pt)) return null;
    const value = Number.parseInt(pt, 16);
    const colour = PARTY_TAG_COLOURS[value % PARTY_TAG_COLOURS.length];
    const shape = teamShape(teamIdAt((value >> 4) & 0x7));
    const letter = teamLetter(teamIdAt((value >> 8) & 0xf));
    return { colour, shape, letter, glyph: `${shape}${letter}` };
}
