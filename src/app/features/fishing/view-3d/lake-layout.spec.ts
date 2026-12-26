import { mulberry32 } from '@singularity/pmd-contracts';
import { describe, expect, it } from 'vitest';

import { LAKE_MODEL_IDS, MODEL_REGISTRY, type ModelId } from '../../../shared/config/model-registry';
import { FISHING_3D as F } from '../config/fishing-3d.config';
import { PIER_PLACES, pierSpot } from '../lib/pier/pier-places';
import {
    lakeArmPosts,
    standsBefore,
    lakeArms,
    lakeArmsLayout,
    lakeArmsRect,
    lakeCameraAt,
    lakeFootprint,
    lakeLayout,
    lakeModelScale,
    lakeOpenDistance,
    lakeProps,
    lakeSightClear,
    lakeSightLines,
    landHeight,
    type LakePlacement,
    type LakeSightLine,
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

/** The shared pier's two arms (doc 108 §3): where they are, who stands on them, and what gives way to them. */
describe('the pier\'s arms', () => {
    const [x0, z0, x1, z1] = lakeArmsRect();
    const { deck, margin } = F.contact.deckShade;
    const [, deckTop, leaderZ] = F.leaderAnchor;
    const alone = lakeLayout();
    const withArms = [...alone.filter(piece => piece.arms !== 'down'), ...lakeArmsLayout()];
    const footprint = (piece: LakePlacement) => lakeFootprint(piece.slot, piece.x, piece.y, piece.z, piece.modelScale);
    /** How far a piece's footprint is from the arms' decks; negative where it reaches under them. */
    const clearance = (piece: LakePlacement) => {
        const dx = Math.max(x0 - piece.x, piece.x - x1, 0);
        const dz = Math.max(z0 - piece.z, piece.z - z1, 0);
        return Math.hypot(dx, dz) - footprint(piece).r;
    };
    const name = (piece: LakePlacement) => `${piece.slot}@${piece.x.toFixed(2)},${piece.z.toFixed(2)}`;
    /** The dressing's lines, and the same ones from the two distances the lake opens at in company. */
    const lines: LakeSightLine[] = [
        ...lakeSightLines(),
        ...F.camera.stops.flatMap(stop =>
            [F.pier.openDistance.wide, F.pier.openDistance.upright].flatMap(dist =>
                [[0, deckTop + F.cameraAim.pivotRise, leaderZ], [...F.leaderAnchor], [F.reel.bobberRest[0], 0, F.reel.bobberRest[1]]].map(
                    to => ({ from: lakeCameraAt(stop, dist), to: to as [number, number, number] }),
                ),
            ),
        ),
    ];

    it('are the jetty twice more, turned sideways from the deck\'s edges, flush with its end and at the leader\'s height', () => {
        const jetty = lakeProps().find(piece => piece.slot === 'lake_jetty')!;
        const [right, left] = lakeArms();
        expect(lakeArms()).toHaveLength(2);
        for (const [arm, side] of [[right, 1], [left, -1]] as const) {
            expect(arm).toMatchObject({ slot: 'lake_jetty', placeholder: 'jetty', y: jetty.y, modelScale: 1, thinned: false, arms: 'up' });
            // Its lake end (-z before the turn) points away from the jetty.
            expect(-Math.sin(arm.yaw)).toBeCloseTo(side, 9);
            // From the deck's edge out, one jetty long, and level with the jetty's end.
            expect(side * arm.x - deck.d / 2).toBeCloseTo(deck.w / 2, 9);
            expect(arm.z - deck.w / 2).toBeCloseTo(deck.z - deck.d / 2, 9);
        }
        // The posts' feet to the deck's top is 1.6, as the jetty's.
        expect(right.y + 1.6).toBeCloseTo(deckTop, 9);
        [-8.3, -3.5, 8.3, -1.9].forEach((edge, i) => expect(lakeArmsRect()[i]).toBeCloseTo(edge, 9));
    });

    it('have every arm place on their decks, on its own side, clear of the edges', () => {
        const spots = PIER_PLACES.filter(place => place.on === 'arm').map(place => ({ place, spot: pierSpot(place) }));
        expect(spots).toHaveLength(12);
        for (const { place, spot } of spots) {
            if (spot.on !== 'arm') throw new Error('an arm place off the arms');
            expect(spot.x * place.side).toBeGreaterThan(deck.w / 2);
            for (const inside of [spot.x - x0, x1 - spot.x, spot.z - z0, z1 - spot.z]) expect(inside).toBeGreaterThan(0.4);
        }
    });

    it('move the lily pads and the mooring post, and nothing else; without them those stand where they always did', () => {
        const down = alone.filter(piece => piece.arms);
        expect(down.map(piece => [piece.slot, piece.x, piece.z])).toEqual([
            ['lake_mooring_post', -1.05, -1.9],
            ['lake_lily_pads', -4.2, -4.6],
            ['lake_lily_pads', -6.4, -2.4],
            ['lake_lily_pads', -3.4, -8.2],
        ]);
        expect(down.every(piece => piece.arms === 'down')).toBe(true);
        const up = lakeArmsLayout();
        expect(up.every(piece => piece.arms === 'up')).toBe(true);
        expect(up.slice(2).map(({ slot, y, yaw }) => [slot, y, yaw])).toEqual(down.map(({ slot, y, yaw }) => [slot, y, yaw]));
    });

    it('stand clear of every piece: the reeds and the rocks where they are, and the moved ones out of the shade too', () => {
        const others = withArms.filter(piece => piece.slot !== 'lake_jetty');
        // The fisher's things are on the jetty's own deck, between the arms.
        const onDeck = (piece: LakePlacement) => piece.y === deckTop && Math.abs(piece.x) < deck.w / 2;
        expect(others.filter(piece => !onDeck(piece) && clearance(piece) <= 0).map(name)).toEqual([]);
        const moved = others.filter(piece => piece.arms === 'up');
        expect(moved).toHaveLength(4);
        for (const piece of moved) {
            expect(clearance(piece), name(piece)).toBeGreaterThan(margin);
            for (const other of others) {
                if (other === piece || onDeck(other)) continue;
                expect(Math.hypot(other.x - piece.x, other.z - piece.z), `${name(piece)} by ${name(other)}`).toBeGreaterThan(footprint(piece).r + footprint(other).r);
            }
        }
        // The check has teeth: two of the places they left are not clear.
        expect(alone.filter(piece => piece.arms && clearance(piece) <= 0).map(piece => piece.slot)).toEqual(['lake_mooring_post', 'lake_lily_pads']);
    });

    it('leave every sight line clear, from the two opening distances as well', () => {
        const blocked = withArms.filter(piece => piece.slot !== 'lake_jetty' && !lakeSightClear(footprint(piece), lines));
        expect(blocked.map(name)).toEqual([]);
        // The decks: no line dips under their top on its way across them.
        for (const { from, to } of lines) {
            for (let i = 0; i < 400; i++) {
                const t = i / 400;
                const [x, y, z] = [0, 1, 2].map(k => from[k] + (to[k] - from[k]) * t);
                if (x > x0 && x < x1 && z > z0 && z < z1) expect(y).toBeGreaterThan(deckTop);
            }
        }
        expect(lakeArmPosts()).toHaveLength(12);
        expect(lakeArmPosts().filter(post => !lakeSightClear(post, lines))).toEqual([]);
    });
});

describe('standsBefore', () => {
    const [ax, , az] = F.leaderAnchor;
    const lens = (stop: number, dist: number) => {
        const [x, , z] = lakeCameraAt(stop, dist);
        return { x, z };
    };
    const inFront = (stop: number, dist: number) => lakeArmPosts().filter(post => standsBefore(lens(stop, dist), { x: ax, z: az }, 0.4, post));

    it('finds the arm post that crosses your Pokémon at the far camera stop, up close, and none straight on', () => {
        const [far] = F.camera.stops.slice(-1);
        const posts = inFront(far, F.camera.minDistance);
        expect(posts).toHaveLength(1);
        expect(posts[0].x).toBeCloseTo(1.15, 6);
        expect(posts[0].z).toBeCloseTo(-1.95, 6);
        expect(inFront(0, F.camera.minDistance)).toEqual([]);
    });

    it('never counts what is behind the body, behind the lens, or beside it', () => {
        const from = { x: 0, z: 10 };
        const feet = { x: 0, z: 0 };
        expect(standsBefore(from, feet, 0.4, { x: 0, z: 3, r: 0.1 })).toBe(true);
        expect(standsBefore(from, feet, 0.4, { x: 0, z: -3, r: 0.1 })).toBe(false);
        expect(standsBefore(from, feet, 0.4, { x: 0, z: 12, r: 0.1 })).toBe(false);
        expect(standsBefore(from, feet, 0.4, { x: 1.5, z: 3, r: 0.1 })).toBe(false);
        expect(standsBefore(from, from, 0.4, { x: 0, z: 3, r: 0.1 })).toBe(false);
    });
});

describe('lakeOpenDistance (doc 108 §7)', () => {
    const wide = { width: 1280, height: 720 };
    const upright = { width: 390, height: 700 };

    it('is today\'s distance alone, and further out in company, more so on an upright phone', () => {
        expect([lakeOpenDistance(false, wide), lakeOpenDistance(false, upright)]).toEqual([9, 9]);
        expect([lakeOpenDistance(true, wide), lakeOpenDistance(true, upright)]).toEqual([12, 15]);
    });

    it('is within the player\'s own zoom', () => {
        for (const dist of Object.values(F.pier.openDistance)) {
            expect(dist).toBeGreaterThan(F.camera.startDistance);
            expect(dist).toBeLessThanOrEqual(F.camera.maxDistance);
        }
    });
});
