import { WORLD_PARTY_TAG_RE } from '@singularity/pmd-contracts';
import { teamIdAt, teamLetter, teamShape } from '../lib/multiplayer/dojo-ruleset';

/**
 * How a party tag (`pt`, three hex digits from `partyTag()`) is DRAWN (doc 50
 * §7a.3): a colour AND a glyph, never colour alone (WCAG 1.4.1).
 *
 * - The low nibble, mod 8, picks the colour.
 * - The middle nibble picks the shape and the letter, the party sidebar's
 *   `teamShape` / `teamLetter` pattern: 8 shapes, 16 letters (A–P).
 *
 * The letter is the part a screen reader announces and the shape is
 * decoration, as on the sidebar's team marks. Two parties can still share a
 * mark: the tag is cosmetic, and nothing reads it for membership (your own
 * party is known through `wid`).
 *
 * Provisional in ticket 1b-8 (the world roster reads it); ticket 1b-6 owns
 * this file and draws the same mark on ghost labels.
 */

/** Tag colours, each at least 3:1 against the dark dialog and HUD panels (WCAG 1.4.11). */
export const PARTY_TAG_COLOURS: readonly string[] = [
    '#ff8a80',
    '#ffab40',
    '#ffff8d',
    '#b9f6ca',
    '#84ffff',
    '#82b1ff',
    '#ea80fc',
    '#f8bbd0',
];

export interface PartyTagMark {
    /** The tag itself (`'3fa'`). */
    tag: string;
    colour: string;
    /** Decoration: never the only thing that tells two parties apart. */
    shape: string;
    /** The announced part. */
    letter: string;
}

/** The mark for a tag, or null for anything that is not one (a solo player has no `pt`). */
export function partyTagMark(pt: string | undefined): PartyTagMark | null {
    if (pt === undefined || !WORLD_PARTY_TAG_RE.test(pt)) return null;
    const value = Number.parseInt(pt, 16);
    const glyph = (value >> 4) & 0xf;
    return {
        tag: pt,
        colour: PARTY_TAG_COLOURS[(value & 0xf) % PARTY_TAG_COLOURS.length],
        shape: teamShape(teamIdAt(glyph % 8)),
        letter: teamLetter(teamIdAt(glyph)),
    };
}
