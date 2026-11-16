import { describe, expect, it } from 'vitest';
import { partyTag } from '../lib/party-tag';
import { partyTagMark } from './party-tag.config';
import { PARTY_TAG_COLOURS, PMD_INFO } from '../../../shared/config/ui-colours.config';

/**
 * The party tag as SHOWN (doc 50 §7a.3): every viewer draws the same party
 * the same way with no coordination, and never by colour alone (WCAG 1.4.1).
 */

/** Every tag there is: 4096 of them, so "always" below means always. */
const ALL_TAGS = Array.from({ length: 0x1000 }, (_, value) => value.toString(16).padStart(3, '0'));

/** `addWorldText`'s stroke, the ground every label colour is read against. */
const LABEL_STROKE = '#1d1f3e';

function luminance(hex: string): number {
    const channel = (offset: number): number => {
        const c = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

function contrast(a: string, b: string): number {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
}

describe('partyTagMark', () => {
    it('is deterministic: the same tag is the same mark on every call', () => {
        for (const pt of ALL_TAGS) expect(partyTagMark(pt)).toEqual(partyTagMark(pt));
        // …and the same party code is the same mark for every member.
        expect(partyTagMark(partyTag('ABCDEF'))).toEqual(partyTagMark(partyTag('ABCDEF')));
    });

    it('always has a glyph — a shape AND a letter — never a colour alone', () => {
        for (const pt of ALL_TAGS) {
            const mark = partyTagMark(pt)!;
            expect(mark, pt).not.toBeNull();
            expect(mark.shape.length, pt).toBeGreaterThan(0);
            expect(mark.letter, pt).toMatch(/^[A-P]$/);
            expect(mark.glyph, pt).toBe(`${mark.shape}${mark.letter}`);
            expect(PARTY_TAG_COLOURS, pt).toContain(mark.colour);
        }
    });

    it('takes the colour from pt mod 8, the shape and letter from the other digits', () => {
        expect(partyTagMark('000')).toMatchObject({ colour: PARTY_TAG_COLOURS[0], letter: 'A' });
        expect(partyTagMark('007')!.colour).toBe(PARTY_TAG_COLOURS[7]);
        expect(partyTagMark('008')!.colour).toBe(PARTY_TAG_COLOURS[0]);
        expect(partyTagMark('f00')!.letter).toBe('P');
        // Same colour, different shape: the glyph still tells them apart.
        expect(partyTagMark('010')!.colour).toBe(partyTagMark('000')!.colour);
        expect(partyTagMark('010')!.shape).not.toBe(partyTagMark('000')!.shape);
    });

    it('uses every colour, every shape and every letter', () => {
        const marks = ALL_TAGS.map(pt => partyTagMark(pt)!);
        expect(new Set(marks.map(m => m.colour)).size).toBe(8);
        expect(new Set(marks.map(m => m.shape)).size).toBe(8);
        expect(new Set(marks.map(m => m.letter)).size).toBe(16);
        expect(new Set(marks.map(m => `${m.colour}${m.glyph}`)).size).toBe(8 * 8 * 16);
    });

    it('is null for anything that is not a tag', () => {
        for (const bad of [undefined, '', 'fff0', 'ABC', 'xyz', '12', ' 12']) {
            expect(partyTagMark(bad), String(bad)).toBeNull();
        }
    });
});

describe('PARTY_TAG_COLOURS', () => {
    it('is eight distinct colours, none of them the neutral name colour', () => {
        expect(PARTY_TAG_COLOURS).toHaveLength(8);
        expect(new Set(PARTY_TAG_COLOURS).size).toBe(8);
        expect(PARTY_TAG_COLOURS).not.toContain(PMD_INFO);
    });

    it('reads at AA against the world-label stroke', () => {
        for (const colour of PARTY_TAG_COLOURS) {
            expect(contrast(colour, LABEL_STROKE), colour).toBeGreaterThanOrEqual(4.5);
        }
    });
});
