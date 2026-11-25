import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { COLOSSEUM_3D } from '../config/colosseum-3d.config';
import { APRON, PIT_WALL, RIM, STAND_FROM, STAND_ROWS, TILE, arenaLayout } from '../scenes/colosseum-layout';
import { buildArena, flamePoints, groundPoint, heightAt, heightGrid, propPoint, sunReaches, sunVisibility, tierTop } from './colosseum-3d-arena';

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

    describe('the sun test a card is shaded by', () => {
        const grid = heightGrid(layout);
        const toSun = new THREE.Vector3(...COLOSSEUM_3D.light.sunFrom).normalize();
        const centre = new THREE.Vector3(pit.x + pit.w / 2, 0, pit.y + pit.h / 2);
        // The apron tile at the foot of the pit wall on the sun's side (south), mid-way along it.
        const underSouthWall = new THREE.Vector3(midX + 0.5, 0, pit.y + pit.h - 1 + APRON + 0.5);

        it('holds the stone one height a tile, and its top', () => {
            expect(grid.w).toBe(layout.gridW);
            expect(grid.data[(pit.y - STAND_FROM) * grid.w + midX]).toBeCloseTo(tierTop(0), 6);
            expect(grid.top).toBe(tierTop(STAND_ROWS - 1) + H.rimRise);
        });

        it('lights the open pit and every seat facing the sun over the pit', () => {
            expect(sunReaches(grid, centre.x, 0, centre.z, toSun)).toBe(true);
            // The north stand's top tier faces the sun across the whole pit.
            const north = new THREE.Vector3(midX + 0.5, tierTop(STAND_ROWS - 1), pit.y - STAND_FROM - (STAND_ROWS - 1) + 0.5);
            expect(sunReaches(grid, north.x, north.y, north.z, toSun)).toBe(true);
        });

        it('shades the floor at the foot of the wall between it and the sun', () => {
            expect(sunReaches(grid, underSouthWall.x, 0, underSouthWall.z, toSun)).toBe(false);
            // Above the wall's top the same spot is in the sun again.
            expect(sunReaches(grid, underSouthWall.x, H.pitWallTop + 0.6, underSouthWall.z, toSun)).toBe(true);
        });

        it('shades a standing card by degrees where a shadow crosses it', () => {
            expect(sunVisibility(grid, centre, toSun)).toBe(1);
            const share = sunVisibility(grid, underSouthWall, toSun, 2);
            expect(share).toBeGreaterThan(0);
            expect(share).toBeLessThan(1);
        });

        it('lets a sun straight overhead reach everything', () => {
            expect(sunReaches(grid, underSouthWall.x, 0, underSouthWall.z, new THREE.Vector3(0, 1, 0))).toBe(true);
        });
    });
});
