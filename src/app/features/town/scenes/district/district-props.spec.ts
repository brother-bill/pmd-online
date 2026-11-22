import { afterEach, describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import { DistrictLighting } from '../../../../core/scenes/district-kit/district-lighting';
import { sceneFixture } from '../../../../shared/lib/lighting/lighting-test-fixtures';
import NORTH from '../../../../../../public/maps/north.json';
import SOUTH from '../../../../../../public/maps/south.json';
import MANIFEST from '../../../../../testing/fixtures/objects-manifest.json';
import { readDistrictMap, type DistrictObject, type TiledMapJson } from '../../../../core/scenes/district-kit/district-map';
import { ambientNpcPlacements, facingFor, mountMapDecorations } from './district-props';
import { objectSheetFor } from './object-sheet';
import { NORTH_DESCRIPTOR, NORTH_STATIONS } from './guild-grounds-stations';
import { SOUTH_STATIONS } from './landing-stations';
import { BALANCE } from '../../../../shared/config/balance.config';
import { chebyshev } from '../../../../shared/lib/grid/grid-util';
import { mapReach } from '../../../../../testing/station-reach';
import { ANIMATED_OBJECTS } from '../../../../shared/config/animated-objects.config';
import { CLUB_MARQUEE, marqueeLayout, standsBehindMarquee } from './club-marquee';
import {
    ACTOR_TIE_BREAK,
    WALKER_FEET_DY,
    districtActorDepth,
    districtPropDepth,
} from '../../../../core/scenes/district-kit/district-plumbing';
import {
    FLASH_LUMINANCE_LIMIT,
    SATURATED_RED_LIMIT,
    breathSwell,
    compositeWindowDelta,
    coneTriangle,
    hueRing,
    redFraction,
    ringColour,
    ringStep,
    ringStepsPerWindow,
    sweepAngleDeg,
} from '../../../../shared/lib/lights/rgb-rig';

/**
 * A district's set dressing, decided offline (doc 32 §2, H2).
 *
 * PMDO placed the Guild Grounds' flower beds, stump furniture and 29
 * townsfolk as ENTITIES, not into the painting, so the map ships a hole in
 * the obstacle layer where each one stands and the grounds look deserted
 * until something draws them. None of that can fail loudly at runtime — a
 * missing sheet is a lawn with one less flower on it — which is exactly the
 * class of bug `hub-ambient-props.spec.ts` exists to catch on the square, so
 * the district's three decisions get the same treatment here:
 *
 *  1. the Decorations layer names sheets the shipped `objects/` manifest
 *     actually has (a typo would be a silently empty lawn);
 *  2. the townsfolk who are dropped are dropped for a reason — standing on a
 *     station's keeper, or outside sprite coverage;
 *  3. PMDO's facing indices land on the driver's own direction order.
 */

const MAP = readDistrictMap(NORTH as unknown as TiledMapJson);

/** The `SheetLoaderService` slice `objectSheetFor` needs, over the fixture. */
const SHEETS = new Set(MANIFEST.sheets.map(sheet => sheet.key));
const loader = {
    exists: (_category: 'objects', key: string) => SHEETS.has(key),
} as unknown as Parameters<typeof objectSheetFor>[0];

describe('Guild Grounds set dressing (doc 32 §2)', () => {
    it('every Decorations name resolves to a real objects/ sheet', () => {
        const names = [...new Set(MAP.decorations.map(decoration => decoration.name))];
        expect(names.sort()).toEqual(['Flowers_Town_1', 'Flowers_Town_2', 'Stump_Chair']);
        for (const name of names) {
            expect(objectSheetFor(loader, name), name).not.toBeNull();
        }
        // The two flower strips animate and the stump chair does not — which
        // is what decides whether the prop gets a phase or holds frame 0.
        expect(ANIMATED_OBJECTS[objectSheetFor(loader, 'Flowers_Town_1')!]).toBeDefined();
        expect(ANIMATED_OBJECTS[objectSheetFor(loader, 'Stump_Chair')!]).toBeUndefined();
    });

    it('the stump tables the map marks have art to draw them with', () => {
        // The two `stump_table` points are a hole in the obstacle layer with
        // nothing painted in it: without this sheet the picnic ground is two
        // invisible walls.
        expect(objectSheetFor(loader, 'Stump_Table')).toBe('Stump_Table.None');
        expect(MAP.stations.filter(station => station.name === 'stump_table')).toHaveLength(2);
    });

    it('an unknown decoration resolves to nothing rather than a guess', () => {
        expect(objectSheetFor(loader, 'Not_A_Sheet')).toBeNull();
        expect(objectSheetFor(loader, '')).toBeNull();
    });

    it('drops only the townsfolk who would stand on a station keeper', () => {
        const stations = NORTH_STATIONS.map(station => {
            const anchor = MAP.anchors.get(station.anchor);
            expect(anchor, station.anchor).toBeDefined();
            return anchor!;
        });
        const drawn = ambientNpcPlacements(MAP.npcs, stations, {
            hasSprite: () => true,
            minStationDistance: 24,
        });
        expect(MAP.npcs).toHaveLength(29);
        // Two placements collide with a station, and both are the same
        // story: PMDO painted a townsfolk standing at a counter, and this
        // game has since put its own keeper on that counter's marker.
        //
        //  - `Shop_Owner` is PMDO's Kecleon behind the market stall, which
        //    doc 32 §3 hands the mega stones to — the station draws that
        //    Kecleon itself, 8px away.
        //  - `Tutor_Owner` is the one standing at PMDO's tutor stall, which
        //    doc 30 §1.5 hands to Electivire. Dropping it is the point: two
        //    bodies behind one counter is the duplicate-keeper bug the
        //    owner reported on 2026-09-20, arriving by a different door.
        const dropped = MAP.npcs.filter(npc => !drawn.includes(npc));
        expect(dropped.map(npc => npc.name)).toEqual(['Shop_Owner', 'Tutor_Owner']);
    });

    it('drops a species with no sprite rather than drawing a Substitute doll', () => {
        const drawn = ambientNpcPlacements(MAP.npcs, [], {
            hasSprite: species => species !== 'haxorus',
            minStationDistance: 24,
        });
        expect(drawn.some(npc => npc.props['species'] === 'haxorus')).toBe(false);
        expect(drawn).toHaveLength(28);
    });

    it('keeps Nosepass and Kricketune on separate reachable ground, off the counter', () => {
        const reach = mapReach(
            {
                mapWidth: MAP.widthPx,
                mapHeight: MAP.heightPx,
                colliders: MAP.colliders,
            },
            NORTH_DESCRIPTOR.spawnDefault,
        );
        const pair = MAP.npcs.filter(npc =>
            ['nosepass', 'kricketune'].includes(String(npc.props['species'])),
        );
        expect(pair).toHaveLength(2);
        for (const npc of pair) expect(reach.standable(npc), npc.name).toBe(true);
        expect(chebyshev(pair[0], pair[1])).toBeGreaterThanOrEqual(BALANCE.ambientNpcSpacingPx);
    });

    for (const [name, json, definitions] of [
        ['north', NORTH, NORTH_STATIONS],
        ['south', SOUTH, SOUTH_STATIONS],
    ] as const) {
        it(`${name} has no overlapping authored or rendered ambient pair`, () => {
            const map = readDistrictMap(json as unknown as TiledMapJson);
            const stations = definitions.map(station => map.anchors.get(station.anchor) ?? station);
            const drawn = ambientNpcPlacements(map.npcs, stations, {
                hasSprite: () => true,
                minStationDistance: 24,
            });
            // Check source data too: the runtime guard should not hide a bad
            // placement in either shipped map.
            for (const npcs of [map.npcs, drawn]) {
                for (const [index, npc] of npcs.entries()) {
                    for (const other of npcs.slice(index + 1)) {
                        expect(
                            chebyshev(npc, other),
                            `${npc.name} / ${other.name}`,
                        ).toBeGreaterThanOrEqual(BALANCE.ambientNpcSpacingPx);
                    }
                }
            }
        });
    }

    it('reserves footprints in map order, including duplicates and diagonal overlaps', () => {
        const npc = (name: string, x: number, y: number): DistrictObject => ({
            name,
            x,
            y,
            props: { species: name },
        });
        const spacing = BALANCE.ambientNpcSpacingPx;
        const first = npc('nosepass', 23, 23);
        const neighbor = npc('shuckle', first.x + spacing, first.y);
        const drawn = ambientNpcPlacements(
            [
                npc('unsupported', first.x, first.y),
                first,
                npc('duplicate', first.x, first.y),
                // Across the tile boundary, with Euclidean distance > spacing:
                // still overlaps the square sprite footprint on both axes.
                npc('diagonal', first.x + spacing - 1, first.y + spacing - 1),
                neighbor,
            ],
            [],
            { hasSprite: species => species !== 'unsupported', minStationDistance: 24 },
        );
        expect(drawn).toEqual([first, neighbor]);
    });

    it('a station-rejected NPC does not reserve an ambient footprint', () => {
        const npcs: DistrictObject[] = [
            { name: 'keeper overlap', x: 0, y: 0, props: { species: 'nosepass' } },
            { name: 'neighbor', x: 20, y: 0, props: { species: 'kricketune' } },
        ];
        expect(
            ambientNpcPlacements(npcs, [{ x: -10, y: 0 }], {
                hasSprite: () => true,
                minStationDistance: 24,
            }),
        ).toEqual([npcs[1]]);
    });

    it("reads PMDO's Dir8 facing indices, not SpriteCollab's row order", () => {
        expect(facingFor(0)).toBe('down');
        expect(facingFor(1)).toBe('down-left');
        expect(facingFor(2)).toBe('left');
        expect(facingFor(3)).toBe('up-left');
        expect(facingFor(4)).toBe('up');
        expect(facingFor(5)).toBe('up-right');
        expect(facingFor(6)).toBe('right');
        expect(facingFor(7)).toBe('down-right');
        expect(facingFor(1.5)).toBe('down');
        // Anything the converter could not read faces the camera.
        expect(facingFor(undefined)).toBe('down');
        expect(facingFor(99)).toBe('down');
        expect(facingFor('left')).toBe('down');
    });
});

/**
 * The Stadium's marquee — the club, read from outside (doc 32 §7).
 *
 * The owner asked for a light outside the dance club twice, and the second
 * time named what it has to be: "those rgb dancing lights ... so that players
 * can see its a club from the outside". An RGB rig on a town map is the
 * textbook way to fail WCAG 2.2 AA's 2.3.1, and "it only changes a little" is
 * a claim, not a measurement — so the flash margin is COMPUTED here from the
 * shipped ring and the shipped alphas, and the geometry is judged against the
 * west lawn the door actually stands in — the pocket it MOVED to on
 * 2026-09-20, after the first placement put the club's front door in the
 * middle of the route every player walks.
 */
describe("The Stadium's marquee (doc 32 §7)", () => {
    const ANCHOR = MAP.anchors.get('stadium')!;
    const LAYOUT = marqueeLayout(ANCHOR);
    const RING = hueRing(
        CLUB_MARQUEE.ringSize,
        CLUB_MARQUEE.ringSaturation,
        CLUB_MARQUEE.ringValue,
    );
    /** Every wash that cycles with the ring — the ones the rule can see. */
    const CYCLING_ALPHAS = [
        CLUB_MARQUEE.coneAlpha,
        CLUB_MARQUEE.poolAlpha,
        CLUB_MARQUEE.rimAlpha,
        CLUB_MARQUEE.lensAlpha,
    ];
    /** The brightest one, at the top of its breath. */
    const WIDEST_ALPHA = Math.max(...CYCLING_ALPHAS) + CLUB_MARQUEE.breathAmplitude;
    /**
     * …and the worst STACK of them, because additive washes add: two layers
     * of the same colour change composite luminance by twice as much as one.
     */
    const WORST_STACK = WIDEST_ALPHA * CLUB_MARQUEE.maxStackedWashes;

    it('stands where the club station stands, not at a typed coordinate', () => {
        expect(ANCHOR).toEqual({ x: 106, y: 512 });
        // Move the station and the door moves with it.
        const moved = marqueeLayout({ x: 500, y: 300 });
        expect(moved.board.x - moved.baseY).not.toBe(LAYOUT.board.x - LAYOUT.baseY);
        expect(moved.sign.x).toBe(500);
    });

    // ─── 2.3.1: the rig rotates, it does not flash ───

    it('cannot make a general flash: the worst 1/3s window is under a third of the limit', () => {
        // 64 steps turned over 12s puts 1.78 steps inside the rule's window;
        // the worst case is the window that straddles a step, hence 2.
        expect(ringStepsPerWindow(CLUB_MARQUEE.cyclePeriodMs, CLUB_MARQUEE.ringSize)).toBe(2);
        // One wash: 0.181 of ring luminance at alpha 0.23 → 0.042.
        const worst = compositeWindowDelta(RING, CLUB_MARQUEE.cyclePeriodMs, WIDEST_ALPHA);
        expect(worst).toBeLessThan(FLASH_LUMINANCE_LIMIT / 2);
        expect(worst).toBeCloseTo(0.042, 3);
        // Two of them over the same pixel — the deepest the geometry allows
        // (see the next test) — is 0.083 against the rule's 0.10.
        const stacked = compositeWindowDelta(RING, CLUB_MARQUEE.cyclePeriodMs, WORST_STACK);
        expect(stacked).toBeLessThan(FLASH_LUMINANCE_LIMIT);
        expect(stacked).toBeCloseTo(0.083, 3);
        // Each surface individually, so a future alpha bump names itself.
        // The threshold puddle is deliberately NOT in this list: it is drawn
        // in the bulb's constant warm colour, and a constant layer cancels
        // out of a frame-to-frame difference however it overlaps.
        for (const alpha of CYCLING_ALPHAS) {
            expect(
                compositeWindowDelta(RING, CLUB_MARQUEE.cyclePeriodMs, alpha),
                `alpha ${alpha}`,
            ).toBeLessThan(FLASH_LUMINANCE_LIMIT);
        }
    });

    it('never reaches a saturated red, the rule s other clause', () => {
        // 2.3.1 catches a transition to or from a red with R/(R+G+B) >= 0.8
        // whatever its luminance does. 0.78 saturation is what keeps the
        // ring's reddest step at 0.69.
        const reddest = Math.max(...RING.map(redFraction));
        expect(reddest).toBeLessThan(SATURATED_RED_LIMIT);
        expect(reddest).toBeCloseTo(0.693, 2);
    });

    it('turns the ring rather than cutting between colours', () => {
        // A surface's colour at t and at t + one window is one or two ring
        // steps apart — never an unrelated colour, which is the property the
        // luminance bound above is measuring.
        const window = 1000 / 3;
        for (const t of [0, 400, 2600, 7777, 11_999]) {
            const before = ringStep(t, CLUB_MARQUEE.cyclePeriodMs, CLUB_MARQUEE.ringSize, false);
            const after = ringStep(
                t + window,
                CLUB_MARQUEE.cyclePeriodMs,
                CLUB_MARQUEE.ringSize,
                false,
            );
            const moved = (after - before + CLUB_MARQUEE.ringSize) % CLUB_MARQUEE.ringSize;
            expect(moved, `t=${t}`).toBeLessThanOrEqual(2);
        }
        // And the surfaces are not in lockstep: three cones, three colours.
        const colours = CLUB_MARQUEE.coneOffsets.map(offset => ringColour(RING, offset, 0));
        expect(new Set(colours).size).toBe(3);
    });

    it('sweeps continuously and slowly — the cone edge crawls, it does not jump', () => {
        const window = 1000 / 3;
        for (const sweep of CLUB_MARQUEE.sweeps) {
            let worstDeg = 0;
            for (let t = 0; t < sweep.periodMs; t += 50) {
                worstDeg = Math.max(
                    worstDeg,
                    Math.abs(sweepAngleDeg(sweep, t + window, false) - sweepAngleDeg(sweep, t, false)),
                );
            }
            // A triangle wave's rate is constant, so this is the whole travel
            // over a window: ~6 degrees, i.e. ~5 world px at the cone's tip.
            expect(worstDeg).toBeLessThan(7);
            const travelPx = (worstDeg * Math.PI * CLUB_MARQUEE.coneLength) / 180;
            expect(travelPx).toBeLessThan(6);
        }
        // The breath is alpha, not colour, and one cycle takes 2.6s — 0.385
        // swells a second, under a seventh of the three the rule starts at.
        expect(1000 / CLUB_MARQUEE.breathPeriodMs).toBeLessThan(3 / 7);
        expect(breathSwell(0, CLUB_MARQUEE.breathPeriodMs, false)).toBeCloseTo(0, 6);
        expect(
            breathSwell(CLUB_MARQUEE.breathPeriodMs / 2, CLUB_MARQUEE.breathPeriodMs, false),
        ).toBeCloseTo(1, 6);
    });

    it('parks under reduced motion instead of going dark', () => {
        // The club's idiom (`club-stage.ts`): a rig that switches off reads as
        // a club that is SHUT, which is the opposite of what it is for.
        expect(ringStep(9999, CLUB_MARQUEE.cyclePeriodMs, CLUB_MARQUEE.ringSize, true)).toBe(0);
        expect(breathSwell(9999, CLUB_MARQUEE.breathPeriodMs, true)).toBe(0);
        for (const sweep of CLUB_MARQUEE.sweeps) {
            expect(sweepAngleDeg(sweep, 9999, true)).toBe(sweep.fromDeg);
        }
        for (const [lit, parked] of [
            [CLUB_MARQUEE.coneAlpha, CLUB_MARQUEE.reducedConeAlpha],
            [CLUB_MARQUEE.poolAlpha, CLUB_MARQUEE.reducedPoolAlpha],
            [CLUB_MARQUEE.rimAlpha, CLUB_MARQUEE.reducedRimAlpha],
            [CLUB_MARQUEE.lensAlpha, CLUB_MARQUEE.reducedLensAlpha],
        ] as const) {
            expect(parked).toBeGreaterThan(0);
            expect(parked).toBeLessThan(lit);
        }
        // Parked, the rig is still multicoloured: every surface keeps its own
        // place on the ring, so a frozen ring is a rainbow and not one hue.
        const frozen = [...CLUB_MARQUEE.coneOffsets, CLUB_MARQUEE.poolOffset].map(offset =>
            ringColour(RING, offset, 0),
        );
        expect(new Set(frozen).size).toBe(4);
    });

    // ─── the structure, in the pocket of grass it has to fit ───

    it('frames the keeper rather than standing on her', () => {
        // She is the doorkeeper: the arch stands BEHIND her ground line, so
        // the y-sort draws her in front of it, and the doorway is wider than
        // her sprite so it reads as a door she is standing in.
        expect(LAYOUT.baseY).toBeLessThan(ANCHOR.y + WALKER_FEET_DY);
        expect(LAYOUT.doorway.x).toBeLessThan(ANCHOR.x - 16);
        expect(LAYOUT.doorway.x + LAYOUT.doorway.w).toBeGreaterThan(ANCHOR.x + 16);
        // And it is a hole, not a wall: a 16px Arcade body walks through it.
        expect(LAYOUT.doorway.w).toBeGreaterThanOrEqual(32);
    });

    it('joins the districts one y-sort rule (W8) rather than a flat band', () => {
        const facade = districtPropDepth(LAYOUT.baseY);
        // A body standing south of the arch's ground line draws in FRONT…
        expect(districtActorDepth(LAYOUT.baseY + 8)).toBeGreaterThan(facade);
        // …one up on the road draws BEHIND…
        expect(districtActorDepth(LAYOUT.baseY - 8)).toBeLessThan(facade);
        // …and the keeper standing in the doorway is in front of it.
        expect(districtActorDepth(ANCHOR.y + WALKER_FEET_DY)).toBeGreaterThan(facade);
        // The light layer settles against the structure, never against a
        // body: its lift is inside one row and under the actors' tie-break.
        expect(ACTOR_TIE_BREAK).toBeGreaterThan(0.0005);
    });

    it('fades rather than swallowing a player who walks in behind it', () => {
        // The one cost of a walk-through arch: stand in its mouth and the
        // y-sort correctly draws 62px of structure over you. A solid post
        // would have fixed it and cost three approach octants.
        const inTheDoor = { x: ANCHOR.x, y: LAYOUT.baseY - WALKER_FEET_DY - 8 };
        expect(standsBehindMarquee(inTheDoor, LAYOUT, WALKER_FEET_DY)).toBe(true);
        // …and the keeper herself never triggers it: she stands in FRONT.
        expect(standsBehindMarquee(ANCHOR, LAYOUT, WALKER_FEET_DY)).toBe(false);
        // Nor does anyone walking past on either side of the hall.
        expect(
            standsBehindMarquee({ x: LAYOUT.roof.x - 2, y: inTheDoor.y }, LAYOUT, WALKER_FEET_DY),
        ).toBe(false);
        expect(
            standsBehindMarquee({ x: LAYOUT.roof.x + LAYOUT.roof.w + 2, y: inTheDoor.y }, LAYOUT, WALKER_FEET_DY),
        ).toBe(false);
        expect(standsBehindMarquee(null, LAYOUT, WALKER_FEET_DY)).toBe(false);
        // Faded, not hidden: the club is still a building while you are in it.
        expect(CLUB_MARQUEE.occludedAlpha).toBeGreaterThan(0.3);
        expect(CLUB_MARQUEE.occludedAlpha).toBeLessThan(1);
    });

    it('does not cover one of the map s 29 painted townsfolk', () => {
        // The prop layer silently DROPS a townsfolk a keeper stands on, and
        // the hall is the widest thing at this station.
        const structure = [LAYOUT.roof, LAYOUT.wall, LAYOUT.board, LAYOUT.canopy, LAYOUT.step];
        for (const npc of MAP.npcs) {
            const box = { x: npc.x - 16, y: npc.y - 16, w: 32, h: 32 };
            for (const part of structure) {
                const overlaps =
                    part.x < box.x + box.w &&
                    part.x + part.w > box.x &&
                    part.y < box.y + box.h &&
                    part.y + part.h > box.y;
                expect(overlaps, `${npc.name} at (${npc.x},${npc.y})`).toBe(false);
            }
        }
    });

    it('keeps its light on the west lawn, off the road and off the path', () => {
        // The lawn the club moved to (doc 32 §7) is bounded by the painted
        // tree cluster on the west (x≈69), the north-south path on the east
        // (x≈150) and the town road on the south (y≈561). Every cone, at
        // every angle it can reach, has to land inside that.
        let lowest = 0;
        let widest = 0;
        for (const [index, head] of LAYOUT.heads.entries()) {
            const sweep = CLUB_MARQUEE.sweeps[index]!;
            for (let t = 0; t < sweep.periodMs; t += 25) {
                const cone = coneTriangle(
                    head.x,
                    head.y,
                    sweepAngleDeg(sweep, t, false),
                    CLUB_MARQUEE.coneLength,
                    CLUB_MARQUEE.coneSpreadDeg,
                );
                lowest = Math.max(lowest, cone.y2, cone.y3);
                widest = Math.max(widest, cone.x2, cone.x3);
            }
        }
        // Off the road, and off the path a player walks north on.
        expect(lowest).toBeLessThan(561);
        expect(widest).toBeLessThan(150);
        // …and no beam ever reaches the light pool, which is what keeps the
        // deepest stack of hue-cycling washes at TWO rather than three. The
        // cone length is chosen for this, not for looks alone.
        expect(lowest).toBeLessThanOrEqual(LAYOUT.pool.y);
        expect(CLUB_MARQUEE.maxStackedWashes).toBe(2);
        // …and the whole rig, lights included, stays on the map AND inside
        // the lawn: clear of the tree crowns (x≈66) as well as the path and
        // the road (owner 2026-10-21: "not aligned that well with the map").
        expect(LAYOUT.bounds.x).toBeGreaterThanOrEqual(66);
        expect(LAYOUT.bounds.y).toBeGreaterThan(0);
        expect(LAYOUT.bounds.x + LAYOUT.bounds.w).toBeLessThan(150);
        expect(LAYOUT.bounds.y + LAYOUT.bounds.h).toBeLessThan(561);
        expect(LAYOUT.bounds.x + LAYOUT.bounds.w).toBeLessThan(MAP.widthPx);
        expect(LAYOUT.bounds.y + LAYOUT.bounds.h).toBeLessThan(MAP.heightPx);
    });

    it('is a small enough patch of screen that 2.3.1 s area clause never engages', () => {
        // The rule's own escape hatch is the "small safe area" — under 25% of
        // 10 degrees of visual field. At the Guild Grounds' zoom 3 on a
        // 1600x900 viewport the whole lit box is a couple of percent.
        const zoom = NORTH_DESCRIPTOR.zoom;
        const litFraction =
            (LAYOUT.bounds.w * zoom * (LAYOUT.bounds.h * zoom)) / (1600 * 900);
        expect(litFraction).toBeLessThan(0.25);
    });
});


describe('shared map and point-of-interest prop mounting', () => {
    const lightingControllers: DistrictLighting[] = [];
    afterEach(() => {
        for (const controller of lightingControllers.splice(0)) controller.destroy();
        vi.restoreAllMocks();
    });
    const point = (name: string, x: number, y: number, readableText = false): DistrictObject =>
        ({ name, x, y, props: { readableText } });
    function fixture() {
        const sprites: any[] = [];
        const scene = { textures: { exists: () => true }, add: { sprite: (x: number, y: number, texture: string, frame: string) => {
            const sprite = { x, y, texture, frame, displayHeight: y === 10 ? 32 : 48, depth: 0,
                setDepth: (depth: number) => { sprite.depth = depth; return sprite; },
                setFrame: vi.fn((value: string) => { sprite.frame = value; return sprite; }),
                play: vi.fn(), destroy: vi.fn() };
            sprites.push(sprite); return sprite;
        } } } as unknown as Phaser.Scene;
        const loader = { exists: (_category: string, key: string) => ['Stump_Table.None', 'Flowers_Town_1.Flip'].includes(key),
            ensureLoaded: vi.fn(async () => true), textureKey: (_category: string, key: string) => key,
            get: () => ({ rows: 1, frames_per_row: 4 }), resolveAnim: () => 'flowers' } as unknown as Parameters<typeof mountMapDecorations>[1];
        return { scene, loader, sprites };
    }

    it('supports feet-sorted props without changing the default flat decoration band', async () => {
        const points = [point('Stump_Table', 12, 10), point('Stump_Table.None', 32, 20)];
        const sorted = fixture();
        await mountMapDecorations(sorted.scene, sorted.loader, points, { ySort: true, depth: 999 });
        expect(sorted.sprites.map(sprite => sprite.depth)).toEqual([districtPropDepth(26), districtPropDepth(44)]);
        const flat = fixture();
        await mountMapDecorations(flat.scene, flat.loader, points, { depth: 999 });
        expect(flat.sprites.map(sprite => sprite.depth)).toEqual([999, 999]);
        expect(sorted.sprites.map(({ x, y }) => [x, y])).toEqual([[12, 10], [32, 20]]);
    });

    it('loads one strip, preserves indexed phase and excludes readable text from owned lighting', async () => {
        const f = fixture();
        const release = vi.fn();
        // Exercise the actual scene-owned bridge, rather than spying on a sealed
        // ESM export. Only the controller's returned registration is supplied.
        const environment = sceneFixture().scene;
        Object.assign(f.scene, { game: environment.game, events: environment.events });
        const controller = DistrictLighting.create(f.scene, { lighting: {} }, {
            now: () => new Date('2026-10-14T12:00:00Z'),
            profile: profile => profile, subscribe: () => () => undefined,
        })!;
        lightingControllers.push(controller);
        const lighting = vi.spyOn(controller, 'register').mockReturnValue({ destroy: release, setBaseTint: vi.fn() });
        const props = await mountMapDecorations(f.scene, f.loader, [point('Flowers_Town_1', 12, 10),
            point('Flowers_Town_1.Flip', 32, 20, true)], { ySort: true });
        expect(f.loader.ensureLoaded).toHaveBeenCalledTimes(1);
        expect(f.loader.ensureLoaded).toHaveBeenCalledWith(f.scene, 'objects', 'Flowers_Town_1.Flip', 6, -1);
        expect(f.sprites[0].play).toHaveBeenCalledWith({ key: 'flowers', delay: 0 });
        expect(f.sprites[1].play).toHaveBeenCalledWith({ key: 'flowers', delay: 167 });
        expect(lighting).toHaveBeenCalledExactlyOnceWith({ sprite: f.sprites[0], kind: 'actor' });
        props.destroy(); props.destroy();
        expect(release).toHaveBeenCalledTimes(1);
        expect(f.sprites.every(sprite => sprite.destroy.mock.calls.length === 1)).toBe(true);
        expect(props.count()).toBe(0);
        const reduced = fixture();
        await mountMapDecorations(reduced.scene, reduced.loader, [point('Flowers_Town_1', 12, 10)], { reducedMotion: true });
        expect(reduced.sprites[0].play).not.toHaveBeenCalled();
        expect(reduced.sprites[0].setFrame).toHaveBeenCalledWith('Flowers_Town_1.Flip_000_000.png');
    });

    it('allocates nothing after the owning visit ends during a held sheet load', async () => {
        const f = fixture(); let finish!: (ok: boolean) => void;
        f.loader.ensureLoaded = vi.fn(() => new Promise<boolean>(resolve => { finish = resolve; }));
        let alive = true;
        const mounting = mountMapDecorations(f.scene, f.loader, [point('Stump_Table', 12, 10)],
            { ySort: true, stillAlive: () => alive });
        alive = false; finish(true);
        const props = await mounting;
        expect(f.sprites).toEqual([]); expect(props.count()).toBe(0);
    });
});
