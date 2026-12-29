import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { describe, expect, it } from 'vitest';

import { bulkOf } from './pack-room-bulk';

const box = (w: number, h: number, d: number, y: number) => new THREE.BoxGeometry(w, h, d).translate(0, y, 0);
const triangles = (shape: THREE.BufferGeometry): number => (shape.getIndex()?.count ?? shape.getAttribute('position').count) / 3;

describe('the shape a ring goes round', () => {
    it('is without the lines drawn on it, in whatever way the file has its corners', () => {
        const table = mergeGeometries([box(1.6, 0.1, 0.8, 0.95), box(0.1, 0.9, 0.1, 0.45), box(0.3, 0.004, 0.01, 1.002)]);
        expect(triangles(table)).toBe(36);
        for (const shape of [table, table.toNonIndexed()]) {
            const bulk = bulkOf(shape);
            expect(triangles(bulk)).toBe(24);
            expect(triangles(shape)).toBe(36);
        }
    });

    it('is the whole of a thing that is thin all through', () => {
        const sheet = box(1, 0.004, 1, 0);
        expect(bulkOf(sheet)).toBe(sheet);
    });
});
