import { describe, expect, it } from 'vitest';

import { MATERIAL_AUDIT, type MaterialClass, type MaterialClassRules } from '../../config/material-audit.config';
import { rgbToLab, type Rgb } from '../../../../shared/lib/color/cielab';
import { classifyMaterial } from './material-class';

describe('classifyMaterial', () => {
    it.each<[string, Rgb, MaterialClass]>([
        ['a walnut brown', [92, 58, 36], 'wood'],
        ['a pale pine', [190, 150, 105], 'wood'],
        ['an oak', [140, 96, 58], 'wood'],
        ['the saturated orange of a painted Tripo table', [177, 70, 15], 'wood'],
        ['a deep red upholstery', [123, 32, 35], 'fabric'],
        ['brass', [214, 176, 72], 'metal'],
        ['gold leaf', [235, 196, 70], 'metal'],
        ['a cool steel grey', [120, 126, 136], 'metal'],
        ['a warm grey stone', [128, 124, 116], 'stone'],
        ['white linen', [236, 232, 226], 'fabric'],
        ['a dyed red cloth', [170, 50, 60], 'fabric'],
        ['a blue cushion', [70, 100, 170], 'fabric'],
        ['a saturated plastic green', [20, 220, 40], 'other'],
        ['black paint', [12, 12, 14], 'other'],
    ])('reads %s as %s', (_name, rgb, expected) => {
        expect(classifyMaterial(rgbToLab(rgb))).toBe(expected);
    });

    it('takes its numbers from the rules it is given', () => {
        const steel = rgbToLab([120, 126, 136]);
        // No hue counts as cool: the steel grey is a stone.
        const rules: MaterialClassRules = { ...MATERIAL_AUDIT.classes, coolHue: [0, 0] };
        expect(classifyMaterial(steel, rules)).toBe('stone');
    });
});
