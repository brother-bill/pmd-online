import { describe, expect, it } from 'vitest';

import type { Rgb } from '../../../../shared/lib/color/cielab';
import { clustersOfClass, effectiveClass, materialAuditRow } from './audit-row';

function repeat(rgb: Rgb, n: number): Rgb[] {
    return Array.from({ length: n }, () => rgb);
}

describe('materialAuditRow', () => {
    const row = materialAuditRow({
        id: 'chair_wood',
        tier: 'desktop',
        file: 'models/chair_wood.desktop.glb',
        samples: [...repeat([140, 96, 58], 70), ...repeat([170, 50, 60], 30)],
    });

    it('carries the family, the file and the sample count, and no override', () => {
        expect(row).toMatchObject({ id: 'chair_wood', family: 'basics', tier: 'desktop', samples: 100, override: null });
    });

    it('lists each cluster with its hex, Lab, share and class, largest first', () => {
        expect(row.clusters).toHaveLength(2);
        expect(row.clusters[0]).toMatchObject({ hex: '#8c603a', share: 0.7, class: 'wood' });
        expect(row.clusters[1]).toMatchObject({ hex: '#aa323c', share: 0.3, class: 'fabric' });
        expect(Object.keys(row.clusters[0].lab)).toEqual(['L', 'a', 'b']);
    });

    it('lets an override reclassify a cluster by its hex', () => {
        const corrected = { ...row, override: { classes: { '#aa323c': 'other' as const }, note: 'painted' } };
        expect(effectiveClass(corrected, row.clusters[1])).toBe('other');
        expect(clustersOfClass(corrected, 'fabric')).toEqual([]);
        expect(clustersOfClass(row, 'fabric').map(cluster => cluster.hex)).toEqual(['#aa323c']);
    });

    it('ignores an override that names no class', () => {
        const odd = { ...row, override: { classes: { '#8c603a': 'plywood' as never } } };
        expect(effectiveClass(odd, row.clusters[0])).toBe('wood');
    });
});
