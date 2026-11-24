import { MATERIAL_AUDIT, type MaterialClass, type MaterialClassRules } from '../../config/material-audit.config';
import { labToLch, type Lab } from '../../../../shared/lib/color/cielab';

/**
 * Sort one albedo color into a material class by its CIE L*C*h°, with the
 * rules `MATERIAL_AUDIT.classes` documents, in that order. A first pass for
 * a human to read across: the audit row's `override` corrects it.
 */

function within(value: number, [low, high]: readonly [number, number]): boolean {
    return value >= low && value <= high;
}

export function classifyMaterial(lab: Lab, rules: MaterialClassRules = MATERIAL_AUDIT.classes): MaterialClass {
    const { L, C, h } = labToLch(lab);
    if (L < rules.blackMaxL) return 'other';
    if (within(h, rules.gold.hue) && C >= rules.gold.minC && L >= rules.gold.minL) return 'metal';
    if (within(h, rules.wood.hue) && within(C, rules.wood.c) && within(L, rules.wood.l)) return 'wood';
    if (C < rules.neutralMaxC) {
        if (L >= rules.linenMinL) return 'fabric';
        if (within(h, rules.coolHue) && C >= rules.coolMinC) return 'metal';
        return 'stone';
    }
    if (C > rules.paintMinC) return 'other';
    return 'fabric';
}
