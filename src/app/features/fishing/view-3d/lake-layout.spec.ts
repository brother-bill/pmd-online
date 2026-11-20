import { mulberry32 } from '@singularity/pmd-contracts';
import { describe, expect, it } from 'vitest';

import { LAKE_MODEL_IDS, MODEL_REGISTRY, type ModelId } from '../../../shared/config/model-registry';
import { FISHING_3D as F } from '../config/fishing-3d.config';
import {
    lakeCameraAt,
    lakeFootprint,
    lakeLayout,
    lakeModelScale,
    lakeProps,
    lakeSightClear,
    lakeSightLines,
    landHeight,
    type LakePlacement,
} from './lake-layout';
import { shoreZ } from './lakeside-shaders';

/**
 * The lake's dressing (doc 44 §13): what stands where, and that none of it
 * stands in the shot. The checks are `lakeSightClear`'s, the same ones the
 * scatters draw again by, so a hand-placed piece moved into a lens's line
 * to the leader or the bobber fails here rather than in a playtest.
 */
describe('lakeLayout', () => {
    const layout = lakeLayout();
    const lines = lakeSightLines();
    const d = F.dressing;

    it('names only registry slots, and only the shipped camp models it was asked to', () => {
        const allowed = new Set<string>([
            ...LAKE_MODEL_IDS,
            ...d.treeSlots,
            ...d.bank.map(group => group.slot),
            'bench', 'crate', 'barrel', 'iron_lantern',
        ]);
        for (const piece of layout) {
            expect(Object.prototype.hasOwnProperty.call(MODEL_REGISTRY, piece.slot), piece.slot).toBe(true);
            expect(allowed.has(piece.slot), piece.slot).toBe(true);
        }
        // Every camp model it borrows is up today; the lake's own wait for their upload.
        for (const slot of new Set(layout.map(piece => piece.slot))) {
            if (!slot.startsWith('lake_')) expect(MODEL_REGISTRY[slot].status, slot).toBe('shipped');
        }
    });

    it('stands every lake slot somewhere', () => {
        const slots = new Set(layout.map(piece => piece.slot));
        expect(LAKE_MODEL_IDS.filter(id => !slots.has(id))).toEqual([]);
    });

    it('stands a camp model a third larger than the camp does, and a lake model at its own size', () => {
        expect(d.campToLake).toBeCloseTo(4 / 3, 12);
        expect(lakeModelScale('scenery_conifer_a')).toBeCloseTo(4 / 3, 12);
        expect(lakeModelScale('bench')).toBeCloseTo(4 / 3, 12);
        expect(lakeModelScale('lake_jetty')).toBe(1);
        for (const piece of layout) {
            if (piece.slot === 'lake_pebbles') continue;
            expect(piece.modelScale, piece.slot).toBe(lakeModelScale(piece.slot));
        }
        // A pebble model stands the width of the rock it replaces.
        const pebbles = layout.filter(piece => piece.slot === 'lake_pebbles');
        expect(new Set(pebbles.map(piece => piece.modelScale))).toEqual(new Set(d.rockSizes.map(r => (2 * r) / 0.8)));
    });

    it('keeps every piece but the jetty off the leader\'s spot and out of every camera stop\'s sight lines', () => {
        const blocked = layout
            .filter(piece => piece.slot !== 'lake_jetty')
            .filter(piece => !lakeSightClear(lakeFootprint(piece.slot, piece.x, piece.y, piece.z, piece.modelScale), lines))
            .map(piece => `${piece.slot}@${piece.x.toFixed(2)},${piece.z.toFixed(2)}`);
        expect(blocked).toEqual([]);
    });

    it('the check has teeth: a boulder on the leader, under a lens or on the line to the bobber is refused', () => {
        const at = (x: number, y: number, z: number) => lakeSightClear(lakeFootprint('scenery_boulder', x, y, z, 4 / 3), lines);
        const [lx, ly, lz] = F.leaderAnchor;
        expect(at(lx, ly, lz)).toBe(false);
        // Halfway along the jetty under the opening lens's line to the leader.
        const lens = lakeCameraAt(F.camera.startAzimuth, F.camera.startDistance);
        expect(at((lens[0] + lx) / 2, ly, (lens[2] + lz) / 2)).toBe(false);
        // On the water between the leader and the bobber.
        const [bx, bz] = F.reel.bobberRest;
        expect(at((lx + bx) / 2, -0.2, (lz + bz) / 2)).toBe(false);
        // …and the beach left of the jetty's foot is fine.
        expect(at(-4, landHeight(-4, 5), 5)).toBe(true);
        // A crate is low enough to stand halfway down the jetty: the lens looks over it.
        expect(lakeSightClear(lakeFootprint('crate', (lens[0] + lx) / 2, ly, (lens[2] + lz) / 2, 4 / 3), lines)).toBe(true);
    });

    it('puts the fisher\'s things on the jetty\'s left, the side no camera stop swings to', () => {
        expect(F.camera.stops.every(stop => stop >= 0)).toBe(true);
        expect(lakeCameraAt(0.7, 9)[0]).toBeGreaterThan(0);
        for (const piece of lakeProps()) {
            if (['bench', 'crate', 'barrel', 'iron_lantern', 'lake_tackle_box', 'lake_bait_bucket'].includes(piece.slot)) {
                expect(piece.x, piece.slot).toBeLessThan(0);
            }
        }
    });

    it('stands the deck pieces on the deck, the jetty under the leader, and the rest on the ground or the water', () => {
        const [, deck] = F.leaderAnchor;
        for (const piece of lakeProps()) {
            const prop = d.props.find(p => p.slot === piece.slot && p.x === piece.x && p.z === piece.z)!;
            expect(piece.y, piece.slot).toBe(prop.y ?? landHeight(piece.x, piece.z));
            expect(piece.thinned).toBe(false);
        }
        const jetty = lakeProps().find(piece => piece.slot === 'lake_jetty')!;
        // The deck's top (a 1.6 drop to the posts' feet) is the leader's 0.45, and it runs 7.5 out past them.
        expect(jetty.y + 1.6).toBeCloseTo(deck, 9);
        expect(jetty.z - MODEL_REGISTRY.lake_jetty.scale / 2).toBeLessThan(F.leaderAnchor[2]);
        for (const piece of lakeProps().filter(p => ['lake_tackle_box', 'lake_bait_bucket', 'iron_lantern'].includes(p.slot))) {
            expect(piece.y).toBe(deck);
            expect(Math.abs(piece.x)).toBeLessThan(0.8);
        }
    });

    it('keeps the procedural shore where it was: a draw that passes is the piece it always was', () => {
        // The pre-model scatter, verbatim, as the placeholders' source of truth.
        const rand = mulberry32(F.sceneryScatterSeed + 1);
        const reeds: [number, number][] = [];
        for (let i = 0; i < F.art.reedClumps; i++) {
            let x = 0;
            do x = (rand() - 0.5) * 90;
            while (Math.abs(x) < 2.2);
            reeds.push([x, shoreZ(x) - 0.2 - rand() * 0.9]);
            rand();
        }
        const placed = layout.filter(piece => piece.placeholder === 'reeds').map(piece => [piece.x, piece.z]);
        expect(placed).toEqual(reeds);
        const rocks = layout.filter(piece => piece.placeholder?.startsWith('rock:'));
        expect(rocks).toHaveLength(Math.ceil(F.art.rockCount / 3) * 3);
        const trees = layout.filter(piece => piece.placeholder?.startsWith('tree:'));
        expect(trees).toHaveLength(Math.ceil(F.treeCount / 3) * 3);
    });

    it('thins only the scatter and the bank: the jetty and the fisher\'s things always stand', () => {
        const set = layout.filter(piece => !piece.thinned).map(piece => piece.slot);
        expect(set).toEqual(d.props.map(prop => prop.slot));
    });

    it('stands the bank\'s models along the near shore, each of them, clear of the jetty\'s foot and of one another', () => {
        const bank = layout.filter(piece => piece.placeholder === null && piece.thinned);
        for (const group of d.bank) {
            expect(bank.filter(piece => piece.slot === group.slot), group.slot).toHaveLength(group.count);
        }
        for (const piece of bank) expect(piece.z).toBeGreaterThan(shoreZ(piece.x));
        const feet = bank.map((piece: LakePlacement) => lakeFootprint(piece.slot, piece.x, piece.y, piece.z, piece.modelScale));
        for (let i = 0; i < feet.length; i++) {
            expect(Math.hypot(feet[i].x, feet[i].z - shoreZ(0))).toBeGreaterThan(d.jettyFootClearance);
            for (let j = i + 1; j < feet.length; j++) {
                expect(Math.hypot(feet[i].x - feet[j].x, feet[i].z - feet[j].z)).toBeGreaterThanOrEqual(feet[i].r + feet[j].r);
            }
        }
    });

    it('is the same layout every time: the screenshots and the far bank agree', () => {
        expect(lakeLayout()).toEqual(layout);
        const slot: ModelId = 'scenery_boulder';
        expect(layout.some(piece => piece.slot === slot)).toBe(true);
    });
});
