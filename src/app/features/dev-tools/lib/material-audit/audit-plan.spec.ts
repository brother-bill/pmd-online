import { describe, expect, it } from 'vitest';

import { FURNITURE_FAMILIES } from '../../../../shared/config/furniture-family';
import { FURNITURE_REGISTRY } from '../../../../shared/config/furniture-registry';
import { MODEL_REGISTRY, type ModelRow } from '../../../../shared/config/model-registry';
import { materialAuditPlan, materialAuditTargets } from './audit-plan';

describe('materialAuditTargets', () => {
    const targets = materialAuditTargets();

    it('is every furniture id with a shipped model, once', () => {
        const expected = Object.keys(FURNITURE_REGISTRY)
            .filter(id => (MODEL_REGISTRY as Readonly<Record<string, ModelRow>>)[id]?.status === 'shipped')
            .sort();
        expect(targets.map(target => target.id).sort()).toEqual(expected);
        expect(new Set(targets.map(target => target.id)).size).toBe(targets.length);
    });

    it('leaves out a placeholder row and an id that is not furniture', () => {
        const models: Record<string, ModelRow> = {
            bed: { path: 'models/bed.glb', scale: 1, yOffset: 0, status: 'shipped' },
            table: { path: 'models/table.glb', scale: 1, yOffset: 0, status: 'placeholder' },
            house_dome: { path: 'models/house_dome.glb', scale: 1, yOffset: 0, status: 'shipped' },
        };
        expect(materialAuditTargets(models).map(target => target.id)).toEqual(['bed']);
    });

    it('runs in family order, every target with its family', () => {
        const ranks = targets.map(target => FURNITURE_FAMILIES.indexOf(target.family!));
        expect(ranks.every(rank => rank >= 0)).toBe(true);
        expect(ranks).toEqual([...ranks].sort((p, q) => p - q));
        expect(targets[0].family).toBe('basics');
    });

    it('keeps the furniture registry order inside a family', () => {
        const order = Object.keys(FURNITURE_REGISTRY);
        const basics = targets.filter(target => target.family === 'basics').map(target => order.indexOf(target.id));
        expect(basics).toEqual([...basics].sort((p, q) => p - q));
    });
});

describe('materialAuditPlan', () => {
    it('carries the families and the numbers the capture shot with', () => {
        const plan = materialAuditPlan();
        expect(plan.families).toEqual([...FURNITURE_FAMILIES]);
        expect(plan.config.tier).toBe('desktop');
        expect(plan.targets.length).toBeGreaterThan(0);
    });

    it('carries every graded model, each remap with its target palette color', () => {
        const { grades, targets } = materialAuditPlan();
        const ids = new Set(targets.map(target => target.id));
        expect(Object.keys(grades).filter(id => !ids.has(id))).toEqual([]);
        expect(grades['table']).toEqual([
            { source: '#b1460f', shades: [], target: expect.objectContaining({ id: 'orchardOak', name: 'Orchard Oak', hex: '#a56240' }) },
        ]);
    });
});
