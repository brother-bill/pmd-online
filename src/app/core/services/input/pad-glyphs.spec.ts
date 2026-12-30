import { LibGamepadButton } from '@singularity/ngx-ui';
import { PAD_STICK } from '../../../shared/config/input-bindings.config';
import { PAD_FAMILIES, padFamilyOf, padGlyph } from './pad-glyphs';

const B = LibGamepadButton;

describe('padFamilyOf — which printing a Gamepad.id names', () => {
    it.each([
        ['Xbox 360 Controller (XInput STANDARD GAMEPAD)', 'xbox'],
        ['Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', 'xbox'],
        ['45e-b13-Xbox Wireless Controller', 'xbox'],
        ['DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)', 'playstation'],
        ['54c-ce6-DualSense Wireless Controller', 'playstation'],
        ['DUALSHOCK 4 Wireless Controller', 'playstation'],
        ['Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)', 'nintendo'],
        ['HORI Pad for Nintendo Switch', 'nintendo'],
        ['Joy-Con (L/R)', 'nintendo'],
    ] as const)('%s → %s', (id, family) => {
        expect(padFamilyOf(id)).toBe(family);
    });

    it('reads a pad of unknown make, and the touch deck, the Xbox way', () => {
        expect(padFamilyOf('USB Gamepad (STANDARD GAMEPAD Vendor: 0079 Product: 0011)')).toBe('xbox');
        expect(padFamilyOf('virtual-touch-pad')).toBe('xbox');
        expect(padFamilyOf('')).toBe('xbox');
    });
});

describe('padGlyph — a button as text, per family', () => {
    it('Xbox (and the default): the circled letters and LB/RB/LT/RT, unchanged', () => {
        expect([B.A, B.B, B.X, B.Y].map(b => padGlyph(b))).toEqual(['Ⓐ', 'Ⓑ', 'Ⓧ', 'Ⓨ']);
        expect([B.A, B.B, B.X, B.Y].map(b => padGlyph(b, 'xbox'))).toEqual(['Ⓐ', 'Ⓑ', 'Ⓧ', 'Ⓨ']);
        expect([B.LB, B.RB, B.LT, B.RT].map(b => padGlyph(b, 'xbox'))).toEqual(['LB', 'RB', 'LT', 'RT']);
        expect([B.SELECT, B.START, B.L3, B.R3].map(b => padGlyph(b, 'xbox'))).toEqual(['SELECT', 'START', 'L3', 'R3']);
    });

    it('PlayStation: ✕ ○ □ △, L1/R1/L2/R2, Create and Options', () => {
        expect([B.A, B.B, B.X, B.Y].map(b => padGlyph(b, 'playstation'))).toEqual(['✕', '○', '□', '△']);
        expect([B.LB, B.RB, B.LT, B.RT].map(b => padGlyph(b, 'playstation'))).toEqual(['L1', 'R1', 'L2', 'R2']);
        expect([B.SELECT, B.START, B.L3, B.R3].map(b => padGlyph(b, 'playstation'))).toEqual(['CREATE', 'OPTIONS', 'L3', 'R3']);
    });

    it('Nintendo: the letters by POSITION (bottom is B, right is A), L/R/ZL/ZR, − and +', () => {
        expect([B.A, B.B, B.X, B.Y].map(b => padGlyph(b, 'nintendo'))).toEqual(['Ⓑ', 'Ⓐ', 'Ⓨ', 'Ⓧ']);
        expect([B.LB, B.RB, B.LT, B.RT].map(b => padGlyph(b, 'nintendo'))).toEqual(['L', 'R', 'ZL', 'ZR']);
        expect([B.SELECT, B.START, B.L3, B.R3].map(b => padGlyph(b, 'nintendo'))).toEqual(['−', '+', 'LS', 'RS']);
    });

    it.each(PAD_FAMILIES)('%s: the d-pad, the right-stick flicks and an unknown index read the same on every pad', family => {
        expect([B.DPAD_UP, B.DPAD_DOWN, B.DPAD_LEFT, B.DPAD_RIGHT].map(b => padGlyph(b, family))).toEqual(['↑', '↓', '←', '→']);
        expect(padGlyph(PAD_STICK.RIGHT_LEFT, family)).toBe('R←');
        expect(padGlyph(PAD_STICK.RIGHT_RIGHT, family)).toBe('R→');
        expect(padGlyph(PAD_STICK.RIGHT_DOWN, family)).toBe('R↓');
        expect(padGlyph(20, family)).toBe('#21');
    });

    it.each(PAD_FAMILIES)('%s: every standard button has its own glyph, never the #n fallback', family => {
        const standard = [B.A, B.B, B.X, B.Y, B.LB, B.RB, B.LT, B.RT, B.SELECT, B.START, B.L3, B.R3];
        const glyphs = standard.map(b => padGlyph(b, family));
        expect(glyphs.filter(glyph => glyph.startsWith('#'))).toEqual([]);
        expect(new Set(glyphs).size).toBe(standard.length);
    });
});
