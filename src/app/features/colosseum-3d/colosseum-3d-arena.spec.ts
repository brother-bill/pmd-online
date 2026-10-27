import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { COLOSSEUM_3D } from '../../shared/config/colosseum-3d.config';
import { APRON, PIT_WALL, RIM, STAND_FROM, STAND_ROWS, TILE, arenaLayout } from '../../core/scenes/colosseum/colosseum-layout';
import { buildArena, flamePoints, groundPoint, heightAt, propPoint, tierTop } from './colosseum-3d-arena';

const H = COLOSSEUM_3D.heights;

describe('the Colosseum 3D bowl', () => {
    const layout = arenaLayout(34, 20);
    const { pit } = layout;
    const midX = pit.x + Math.floor(pit.w / 2);

    it('rises ring by ring out from the pit, as the 2D layout rings it', () => {
        expect(heightAt(layout, midX, pit.y + 3)).toBe(0);
        expect(heightAt(layout, midX, pit.y - APRON)).toBe(0);
        expect(heightAt(layout, midX, pit.y - PIT_WALL)).toBe(H.pitWallTop);
        for (let row = 0; row < STAND_ROWS; row++) {
            expect(heightAt(layout, midX, pit.y - STAND_FROM - row)).toBe(tierTop(row));
        }
        expect(heightAt(layout, midX, pit.y - RIM)).toBe(tierTop(STAND_ROWS - 1) + H.rimRise);
        expect(heightAt(layout, -1, 0)).toBe(-1);
    });

    it('keeps the gate tunnels at floor level through the wall and stands', () => {
        const row = layout.gateRows[0]!;
        for (let d = 1; d <= PIT_WALL; d++) expect(heightAt(layout, pit.x - d, row)).toBe(0);
        expect(heightAt(layout, pit.x - PIT_WALL, layout.gateRows[0]! - 1)).toBe(H.lintel);
    });

    it('stands a 2D point on the stone under it', () => {
        const p = groundPoint(layout, (midX + 0.5) * TILE, (pit.y - STAND_FROM + 0.5) * TILE, new THREE.Vector3());
        expect(p.y).toBe(tierTop(0));
        expect(p.x).toBeCloseTo(midX + 0.5, 9);
    });

    it('flies each gate banner from its pillar, clear of the statue beside it', () => {
        const banners = layout.props.filter(p => p.role === 'banner');
        expect(banners).toHaveLength(4);
        for (const prop of banners) {
            const at = propPoint(layout, prop, new THREE.Vector3());
            expect(at.y).toBe(H.lintel);
            const statue = layout.props.find(p => p.role === 'statue' && p.y === prop.y && Math.abs(p.x - prop.x) === TILE);
            expect(statue).toBeDefined();
        }
    });

    it('puts a flame over every torch, brazier and lantern', () => {
        const lit = layout.props.filter(p => p.role === 'torch' || p.role === 'brazier' || p.role === 'lantern');
        const flames = flamePoints(layout);
        expect(flames).toHaveLength(lit.length);
        for (const f of flames) expect(f.at.y).toBeGreaterThan(0.5);
    });

    it('builds one mesh of tops and one of faces, and frees them', () => {
        const arena = buildArena(layout);
        expect(arena.counts.tops).toBeGreaterThan(0);
        expect(arena.counts.sides).toBeGreaterThan(0);
        const meshes: THREE.Mesh[] = [];
        arena.group.traverse(o => {
            if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
        });
        // A handful of draws for the whole bowl, never one a tile.
        expect(meshes.length).toBeLessThanOrEqual(4);
        arena.dispose();
    });
});
