import { FURNITURE_FAMILIES, furnitureFamily, type FurnitureFamily } from '../../../../shared/config/furniture-family';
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

/** Everything the capture script writes beside the rows: the families, the targets and the numbers it shot with. */
export function materialAuditPlan() {
    return { families: [...FURNITURE_FAMILIES], targets: materialAuditTargets(), config: MATERIAL_AUDIT };
}
