import { describe, expect, it } from 'vitest';

import { classifyForm, FORM_RULES, recolorKind, formWords } from './sprite-form-classes';

/**
 * The rule classes SpriteCollab's form names fall into (#7224):
 * docs/audit/sprite-variants.md lists every name under one, and the looks
 * table offers exactly the class `look`.
 */
describe('classifyForm', () => {
    const at = (name: string, isForme = false, extendsForme = false) =>
        classifyForm(name, { dex: '0801', isForme, extendsForme });

    it('reads a lone recolor word as a look, whatever its coat', () => {
        expect(at('Altcolor')).toBe('look');
        expect(at('Altcolor_Shiny')).toBe('look');
        expect(at('Original')).toBe('look');
        expect(at('Original_Shiny')).toBe('look');
        // Magearna-Original is also a dex forme: the look rule comes first.
        expect(at('Original', true)).toBe('look');
    });

    it("reads a recolor of a Mega as the Mega's, and of any other form as that form's", () => {
        expect(at('Original_Mega')).toBe('look-of-mega');
        expect(at('Mega_Altcolor')).toBe('look-of-mega');
        expect(at('Mega_Z_Altcolor')).toBe('look-of-mega');
        expect(at('Cutscene_Altcolor')).toBe('look-of-form');
        expect(at('Attack_Altcolor')).toBe('look-of-form');
    });

    it("reads Pikachu's Original_Cap as the forme it is, never a recolor", () => {
        expect(classifyForm('Original_Cap', { dex: '0025', isForme: true })).toBe('forme');
        expect(classifyForm('Original_Cap', { dex: '0025' })).toBe('look-of-form');
    });

    it('sorts the rest by their words', () => {
        expect(at('Mega_X')).toBe('mega');
        expect(at('Primal')).toBe('mega');
        expect(at('Gigantamax')).toBe('dynamax');
        expect(at('Rapid_Strike_Gigantamax')).toBe('dynamax');
        expect(at('Alternate')).toBe('art');
        expect(at('Mega_Skytemple')).toBe('art');
        expect(at('Midnight', true)).toBe('forme');
        expect(at('Wellspring_Mask', false, true)).toBe('forme-variant');
        expect(at('Stretchy_Mega')).toBe('forme-mega');
        expect(at('Purple')).toBe('unclassified');
        expect(classifyForm('Substitute', { dex: '0000' })).toBe('special');
        expect(classifyForm('Shiny', { dex: '0801', coat: true })).toBe('coat');
    });

    it('has a rule row for every class it returns, in the order it tries them', () => {
        expect(FORM_RULES.map(rule => rule.id)).toEqual([
            'coat',
            'special',
            'look',
            'look-of-mega',
            'look-of-form',
            'dynamax',
            'mega',
            'art',
            'forme',
            'forme-variant',
            'forme-mega',
            'unclassified',
        ]);
    });
});

describe('recolorKind', () => {
    it('names the look a recolor word makes', () => {
        expect(recolorKind(formWords('Altcolor_Shiny'))).toBe('alt');
        expect(recolorKind(formWords('Original'))).toBe('original');
        expect(recolorKind(formWords('Mega'))).toBeNull();
    });
});
