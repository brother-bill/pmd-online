import { FURNITURE_FAMILIES, furnitureFamily, type FurnitureFamily } from '../../../../shared/config/furniture-family';
import { FURNITURE_MATERIAL_GRADES } from '../../../../shared/config/furniture-material-grades.config';
import { FURNITURE_PALETTE } from '../../../../shared/config/furniture-palette.config';
import { FURNITURE_REGISTRY, type FurnitureDef } from '../../../../shared/config/furniture-registry';
import { MODEL_REGISTRY, type ModelRow } from '../../../../shared/config/model-registry';
import { MATERIAL_AUDIT } from '../../config/material-audit.config';

/**
 * What the material audit shoots: every furniture row whose id has a
 * SHIPPED row in `MODEL_REGISTRY` (the room's and the yard's models, a
 * furniture id each), in family order and the furniture registry's order
 * within a family. A placeholder row has no file to shoot.
 */

export interface MaterialAuditTarget {
    readonly id: string;
    readonly family: FurnitureFamily | null;
}

export function materialAuditTargets(
    models: Readonly<Record<string, ModelRow>> = MODEL_REGISTRY,
    furniture: Readonly<Record<string, FurnitureDef>> = FURNITURE_REGISTRY,
): MaterialAuditTarget[] {
    const shipped = Object.keys(furniture)
        .filter(id => Object.prototype.hasOwnProperty.call(models, id) && models[id].status === 'shipped')
        .map(id => ({ id, family: furnitureFamily(id) }));
    const rank = (family: FurnitureFamily | null) => (family ? FURNITURE_FAMILIES.indexOf(family) : FURNITURE_FAMILIES.length);
    // Array.prototype.sort is stable: the registry's order holds inside a family.
    return shipped.sort((p, q) => rank(p.family) - rank(q.family));
}

/** One remap of a model's color grade, as the before/after sheets read it. */
export interface MaterialAuditRemap {
    readonly source: string;
    readonly shades: readonly string[];
    readonly target: { readonly id: string; readonly name: string; readonly hex: string; readonly lab: { readonly L: number; readonly a: number; readonly b: number } };
}

/** Every graded model's remaps (`FURNITURE_MATERIAL_GRADES`), with each target's palette color. */
export function materialAuditGrades(): Record<string, MaterialAuditRemap[]> {
    return Object.fromEntries(
        Object.entries(FURNITURE_MATERIAL_GRADES).map(([id, grade]) => [
            id,
            grade.remaps.map(remap => {
                const entry = FURNITURE_PALETTE[remap.target];
                return {
                    source: remap.source.hex,
                    shades: remap.shades.map(shade => shade.hex),
                    target: { id: remap.target, name: entry.name, hex: entry.hex, lab: entry.lab },
                };
            }),
        ]),
    );
}

/**
 * Everything the capture script writes beside the rows: the families, the
 * targets, the numbers it shot with, and the color grades the before/after
 * sheets compare.
 */
export function materialAuditPlan() {
    return { families: [...FURNITURE_FAMILIES], targets: materialAuditTargets(), config: MATERIAL_AUDIT, grades: materialAuditGrades() };
}
