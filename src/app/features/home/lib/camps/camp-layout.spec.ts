import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { devicePixelFitZoom } from '../../../../core/scenes/district-kit/district-letterbox';
import { FRIEND_AREA_SCREENS, screenGame } from '../../../../../testing/friend-area-screens';
import { PROMPT_LIFT_PX, readDistrictMap, type TiledMapJson } from '../../../../core/scenes/district-kit/district-map';
import { safeGroundSurfaces, supportedGroundColliders } from '../../../../core/scenes/district-kit/district-ground-surfaces';
import BODIES from '../../../../../testing/fixtures/sprite-bodies.json';
import FRAMES from '../../../../../testing/fixtures/sprite-frame-sizes.json';
import type { SpriteFrameSizes } from '../../../../../testing/sprite-frames';
import { BALANCE } from '../../../../shared/config/balance.config';
import { FRIEND_AREA_SLUGS, type FriendAreaSlug } from '../../../../shared/lib/camp-housing/camps.config';
import { allPokemonList } from '../../../../shared/config/pokemon.config';
import { getPMDSpriteInfo } from '../../../../shared/lib/pokemon-data/pmd-species-adapter';
import { campSwims, habitatOf } from '../../../../shared/lib/camp-housing/camp-housing';
import {
    CAMP_BUBBLE,
    CAMP_CLEARANCE,
    CAMP_NO_EXTENT,
    CAMP_ARRIVAL_BOX,
    CAMP_SHORE_SPACING,
    bodyFits,
    campBubbleBox,
    campBubbleFits,
    campCast,
    campDrawnBox,
    campExtentOf,
    campGroundOf,
    campLettersFit,
    campRandom,
    campReach,
    campSpotAllowed,
    campShowsWhole,
    campSpots,
    campLookOffset,
    campLooksDown,
    campOpenWater,
    campShoreView,
    campWalkClear,
    campWanderTarget,
    type CampExtent,
    type CampGround,
    type CampRect,
} from './camp-layout';

function ground(slug: string, view?: { width: number; height: number }): CampGround {
    const json = JSON.parse(readFileSync(`public/maps/zone-${slug}.json`, 'utf8')) as TiledMapJson;
    const map = readDistrictMap(json);
    const spawn = map.anchors.get('spawn');
    expect(spawn, `${slug} has a spawn`).toBeDefined();
    // The geometry a visit walks on once its bridges and stepping stones
    // render (the scene reads the same `map.colliders` after mounting them).
    const surfaces = safeGroundSurfaces(map.rawColliders, map.groundSurfaces, map.supportableWater);
    const colliders = supportedGroundColliders(map.rawColliders, surfaces, map.supportableWater);
    return campGroundOf({ ...map, colliders }, spawn!, view);
}

/**
 * The camera's window on a camp at a visit, world px, on each screen the
 * Friend Area zoom is chosen for (#4613 item 1): the camera size over the
 * zoom `ZoneScene`'s viewport fit gives that painting there
 * (`devicePixelFitZoom`), which is what `mountResidents` hands
 * `campGroundOf`. A wider camera than before on a 2560×1440 screen (zoom 3)
 * and an upright phone (zoom 4, was 5).
 */
function visitViews(slug: string): { screen: string; zoom: number; width: number; height: number }[] {
    const json = JSON.parse(readFileSync(`public/maps/zone-${slug}.json`, 'utf8')) as TiledMapJson;
    const painting = { width: json.width * json.tilewidth, height: json.height * json.tileheight };
    return FRIEND_AREA_SCREENS.map(screen => {
        const { view, renderScale } = screenGame(screen);
        const zoom = devicePixelFitZoom(BALANCE.zoneZoom, view, painting, BALANCE.outdoorFitMaxZoomBoost, renderScale);
        return { screen: screen.name, zoom, width: view.width / zoom, height: view.height / zoom };
    });
}

const VISITABLE = FRIEND_AREA_SLUGS;

/**
 * Each camp's biggest possible resident: of every species that lives there
 * (`habitatOf`), the one whose Idle, Walk and sleep frames (the real sizes,
 * frozen off the CDN in `sprite-frame-sizes.json`) cover the most.
 */
function largestResidents(): Map<FriendAreaSlug, { species: string; extent: CampExtent }> {
    const sprites = (FRAMES as SpriteFrameSizes).sprites;
    const area = (e: CampExtent) => e.halfWidth * (e.up + e.down);
    const largest = new Map<FriendAreaSlug, { species: string; extent: CampExtent }>();
    for (const { name } of allPokemonList) {
        const frames = sprites[getPMDSpriteInfo(name).spriteId] ?? sprites['0000'];
        const extent = campExtentOf([frames.idle, frames.walk, frames.sleep]);
        const camp = habitatOf(name);
        const best = largest.get(camp);
        if (!best || area(extent) > area(best.extent)) largest.set(camp, { species: name, extent });
    }
    return largest;
}
const LARGEST = largestResidents();
/** A camp no species lives in shows only gifts of any kind: an ordinary 32px frame. */
const ORDINARY = campExtentOf([[32, 32]]);

function insideRect(box: CampRect, g: CampGround): boolean {
    return box.x >= 0 && box.y >= 0 && box.x + box.w <= g.width && box.y + box.h <= g.height;
}

describe('camp layout over every shipped camp map (doc 65 §5, the owner\'s art bar)', () => {
    it('has a walkable map for every camp', () => {
        for (const slug of FRIEND_AREA_SLUGS) expect(existsSync(`public/maps/zone-${slug}.json`), slug).toBe(true);
    });

    it.each(VISITABLE)('%s: the arrival stands clear and the way back out is walkable', slug => {
        const g = ground(slug);
        const reach = campReach(g);
        expect(reach.size, `${slug} floods from its arrival`).toBeGreaterThan(40);
        // Some reachable body overlaps an exit: the road home has no snag.
        const touchesExit = [...reach].some(id => {
            const [x, y] = id.split(',').map(Number);
            return g.exits.some(r => x + 8 > r.x && x - 8 < r.x + r.w && y + 16 > r.y && y < r.y + r.h);
        });
        expect(touchesExit, `${slug} can walk into an exit`).toBe(true);
    });

    it.each(VISITABLE)('%s: a full camp stands apart, on open ground the player can reach', slug => {
        const g = ground(slug);
        const reach = campReach(g);
        const spots = campSpots(g, BALANCE.camps.residentsShown, 7);
        // Some camps are mostly water or cliff (Waterfall Lake is a shore
        // strip): they show fewer residents, never residents in the water.
        expect(spots.length, `${slug} has room for somebody`).toBeGreaterThanOrEqual(1);
        for (const p of spots) {
            expect(campSpotAllowed(p, g, reach), `${slug} ${p.x},${p.y}`).toBe(true);
            expect(bodyFits(p, g)).toBe(true);
            expect(p.y).toBeGreaterThanOrEqual(CAMP_CLEARANCE.top);
        }
        for (let i = 0; i < spots.length; i++) {
            for (let j = i + 1; j < spots.length; j++) {
                expect(Math.hypot(spots[i].x - spots[j].x, spots[i].y - spots[j].y)).toBeGreaterThanOrEqual(CAMP_CLEARANCE.neighbour);
            }
        }
        // Deterministic: the same seed stands the same camp.
        expect(campSpots(g, BALANCE.camps.residentsShown, 7)).toEqual(spots);
    });

    it('stands a full crowd in nearly every camp', () => {
        const full = VISITABLE.filter(slug => campSpots(ground(slug), BALANCE.camps.residentsShown, 7).length === BALANCE.camps.residentsShown);
        expect(full.length / VISITABLE.length).toBeGreaterThanOrEqual(0.85);
    });

    // The five authored last (2026-10-26), from paintings that are mostly
    // water, lava or cloud: each holds a full camp, but Rainbow Peak, whose
    // ground is one stair up a cliff to Ho-Oh's summit.
    it.each(['tadpole-pond', 'volcanic-pit', 'mystic-lake', 'stratos-lookout'])('%s: stands a full camp', slug => {
        expect(campSpots(ground(slug), BALANCE.camps.residentsShown, 7)).toHaveLength(BALANCE.camps.residentsShown);
    });

    it('Rainbow Peak: residents stand on the summit, never on the one stair up to it', () => {
        const spots = campSpots(ground('rainbow-peak'), BALANCE.camps.residentsShown, 7);
        expect(spots.length).toBeGreaterThanOrEqual(3);
        for (const p of spots) expect(p.y, `${p.x},${p.y}`).toBeLessThan(140);
    });

    it('keeps residents off the stepping stones and stairs a map marks keep-clear', () => {
        for (const slug of ['tadpole-pond', 'rainbow-peak']) {
            const g = ground(slug);
            const json = JSON.parse(readFileSync(`public/maps/zone-${slug}.json`, 'utf8')) as TiledMapJson;
            const marks = readDistrictMap(json).stations.filter(s => s.name === 'keep-clear');
            expect(marks.length, slug).toBeGreaterThan(0);
            for (const p of campSpots(g, BALANCE.camps.residentsShown, 7)) {
                for (const m of marks) expect(Math.hypot(p.x - m.x, p.y - m.y), `${slug} ${p.x},${p.y}`).toBeGreaterThanOrEqual(CAMP_CLEARANCE.station);
            }
        }
    });

    it.each(VISITABLE)('%s: a stroll never leaves walkable ground', slug => {
        const g = ground(slug);
        const reach = campReach(g);
        const [home] = campSpots(g, 1, 3);
        const rand = campRandom(11);
        let at = home;
        for (let beat = 0; beat < 20; beat++) {
            const next = campWanderTarget(at, home, BALANCE.camps.wanderRadiusPx, g, reach, [], rand);
            if (!next) continue;
            expect(campSpotAllowed(next, g, reach)).toBe(true);
            expect(campWalkClear(at, next, reach)).toBe(true);
            expect(Math.hypot(next.x - home.x, next.y - home.y)).toBeLessThanOrEqual(BALANCE.camps.wanderRadiusPx + 4);
            at = next;
        }
    });
});

describe('every camp with its biggest resident (doc 65 §5: nothing past the painting)', () => {
    it.each(FRIEND_AREA_SLUGS)('%s: its largest resident stands, strolls, sleeps and speaks inside the painting', slug => {
        const g = ground(slug);
        const reach = campReach(g);
        const { species, extent } = LARGEST.get(slug) ?? { species: 'an ordinary resident', extent: ORDINARY };
        const swims = campSwims(species, slug);
        const placed = campCast(g, Array.from({ length: BALANCE.camps.residentsShown }, () => extent), 7,
            Array.from({ length: BALANCE.camps.residentsShown }, () => swims))
            .filter((p): p is NonNullable<typeof p> => p !== null);
        // Every camp shows its biggest resident: none is left out for want of room.
        expect(placed.length, `${slug} has room for ${species}`).toBeGreaterThanOrEqual(1);
        const rand = campRandom(5);
        for (const p of placed) {
            const at = `${slug} ${species} at ${p.x},${p.y}`;
            const allowed = p.talk ? campOpenWater(g, reach, extent) : reach;
            expect(campSpotAllowed(p, g, allowed), at).toBe(true);
            // Every frame it can show, inside the painting's rect.
            expect(insideRect(campDrawnBox(p, extent), g), at).toBe(true);
            // Its bubble, wherever it is allowed to speak.
            if (campBubbleFits(p, extent, g)) expect(insideRect(campBubbleBox(p, extent, g), g), at).toBe(true);
            // Its strolls.
            let from = p;
            for (let beat = 0; beat < 12; beat++) {
                const next = campWanderTarget(from, p, BALANCE.camps.wanderRadiusPx, g, allowed, [], rand, extent);
                if (!next) continue;
                expect(insideRect(campDrawnBox(next, extent), g), `${at} → ${next.x},${next.y}`).toBe(true);
                from = next;
            }
        }
    });

    it.each(FRIEND_AREA_SLUGS)('%s: on every screen\'s camera, its largest residents stand inside the painting and swimmers in view', slug => {
        const { species, extent } = LARGEST.get(slug) ?? { species: 'an ordinary resident', extent: ORDINARY };
        // What it really draws, as the scene measures it (`residentBody`); a
        // species the fixture lacks falls back to its frames.
        const body = (BODIES.sprites as Record<string, CampExtent | undefined>)[getPMDSpriteInfo(species).spriteId] ?? extent;
        const n = BALANCE.camps.residentsShown;
        const swims = Array.from({ length: n }, () => campSwims(species, slug));
        for (const camera of visitViews(slug)) {
            const g = ground(slug, camera);
            const reach = campReach(g);
            const view = campShoreView(g, reach);
            const placed = campCast(g, Array.from({ length: n }, () => extent), 7, swims, Array.from({ length: n }, () => body))
                .filter((p): p is NonNullable<typeof p> => p !== null);
            const at = `${slug} ${species}, ${camera.screen} at zoom ${camera.zoom}`;
            expect(placed.length, at).toBeGreaterThanOrEqual(1);
            for (const p of placed) {
                const where = `${at}: ${p.x},${p.y}`;
                // Every frame it can show, inside the painting's rect.
                expect(insideRect(campDrawnBox(p, extent), g), where).toBe(true);
                expect(campSpotAllowed(p, g, p.talk ? campOpenWater(g, reach, body) : reach), where).toBe(true);
                if (p.talk) {
                    // A swimmer is seen whole from the shore through this camera.
                    const box = campDrawnBox(p, body);
                    expect(box.x >= view.x && box.x + box.w <= view.x + view.w, where).toBe(true);
                    expect(box.y >= view.y && box.y + box.h <= view.y + view.h, where).toBe(true);
                }
            }
        }
    });

    it('lets at least one of the largest residents speak in nearly every camp', () => {
        const speaking = FRIEND_AREA_SLUGS.filter(slug => {
            const g = ground(slug);
            const { species, extent } = LARGEST.get(slug) ?? { species: '', extent: ORDINARY };
            const swims = Array.from({ length: BALANCE.camps.residentsShown }, () => campSwims(species, slug));
            return campCast(g, Array.from({ length: BALANCE.camps.residentsShown }, () => extent), 7, swims)
                .some(p => p !== null && campBubbleFits(p, extent, g));
        });
        expect(speaking.length / FRIEND_AREA_SLUGS.length).toBeGreaterThanOrEqual(0.9);
    });
});

describe('Waterfall Lake: its swimmers are out on the lake, on a camp visit only', () => {
    const slug = 'waterfall-lake';
    const json = () => JSON.parse(readFileSync(`public/maps/zone-${slug}.json`, 'utf8')) as TiledMapJson;
    const sprites = (FRAMES as SpriteFrameSizes).sprites;
    const extentOf = (species: string) => {
        const frames = sprites[getPMDSpriteInfo(species).spriteId];
        return campExtentOf([frames.idle, frames.walk, frames.sleep]);
    };
    /** What it really draws (`residentBody`, measured off the sheets). */
    const bodyOf = (species: string): CampExtent =>
        (BODIES.sprites as Record<string, CampExtent>)[getPMDSpriteInfo(species).spriteId];
    /**
     * The camera's window at the game sizes players get (`phaser-game`: 1080
     * tall, as wide as the screen's aspect), at the zoom a Friend Area visit
     * gives each screen (`visitViews`, #4613): one per distinct window.
     */
    const VIEWS = [...new Map(visitViews(slug).map(v => [`${v.width}x${v.height}`, { width: v.width, height: v.height }])).values()];
    const overlap = (a: CampRect, b: CampRect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    /** Every 4px cell of `box` is camp water. */
    const wholeInWater = (box: CampRect, water: readonly CampRect[]) => {
        for (let y = box.y; y < box.y + box.h; y += 4) {
            for (let x = box.x; x < box.x + box.w; x += 4) {
                if (!water.some(r => x + 2 >= r.x && x + 2 < r.x + r.w && y + 2 >= r.y && y + 2 < r.y + r.h)) return false;
            }
        }
        return true;
    };
    const CASTS: Record<string, string[]> = {
        'two Gyarados': ['Gyarados', 'Gyarados'],
        'a full camp': Array.from({ length: BALANCE.camps.residentsShown }, (_, i) => ['Gyarados', 'Magikarp', 'Feebas', 'Milotic'][i % 4]),
    };

    it('leaves the zone itself as walkable as it was: the water is not collision, and not the player\'s', () => {
        const map = readDistrictMap(json());
        expect(map.campWater.length).toBeGreaterThan(0);
        const g = ground(slug);
        const reach = campReach(g);
        const open = campOpenWater(g, reach, bodyOf('Gyarados'));
        expect(open.size).toBeGreaterThan(0);
        for (const id of open) expect(reach.has(id), id).toBe(false);
        // Without the camp-only layer the ground the player walks is the same.
        const dry = campReach({ ...g, water: [] });
        expect([...dry].sort()).toEqual([...reach].sort());
    });

    it.each(Object.keys(CASTS).flatMap(name => VIEWS.map(view => [name, view] as const)))('%s, seen %o: out in open water, spread apart, seen from the shore and each talkable', (name, camera) => {
        const g = { ...ground(slug), view: camera };
        const reach = campReach(g);
        const view = campShoreView(g, reach);
        const species = CASTS[name];
        const extents = species.map(extentOf);
        const bodies = species.map(bodyOf);
        for (const seed of [1, 7, 42, 2026]) {
            const spots = campCast(g, extents, seed, species.map(s => campSwims(s, slug)), bodies);
            const placed = spots.flatMap((p, i) => (p ? [{ p, species: species[i], box: campDrawnBox(p, bodies[i]) }] : []));
            // A Gyarados is shown, and the lake is used: a full camp shows
            // at least four.
            expect(placed.filter(r => r.species === 'Gyarados').length, `${name} seed ${seed}`).toBeGreaterThanOrEqual(1);
            expect(placed.length, `${name} seed ${seed}`).toBeGreaterThanOrEqual(species.length > 2 ? 4 : 1);
            const arrival = campDrawnBox(g.spawn, CAMP_ARRIVAL_BOX);
            for (const r of placed) {
                const at = `${name} seed ${seed}: ${r.species} at ${r.p.x},${r.p.y}`;
                // Out in the water, its whole drawing over it: not on the
                // grass, a cliff or the waterfall.
                expect(r.p.talk, at).toBeDefined();
                expect(reach.has(`${r.p.x},${r.p.y}`), at).toBe(false);
                expect(wholeInWater(r.box, g.water!), at).toBe(true);
                // Seen from the shore, clear of the player at the arrival.
                expect(r.box.x >= view.x && r.box.x + r.box.w <= view.x + view.w, at).toBe(true);
                expect(r.box.y >= view.y && r.box.y + r.box.h <= view.y + view.h, at).toBe(true);
                expect(insideRect(campDrawnBox(r.p, extents[species.indexOf(r.species)]), g), at).toBe(true);
                expect(overlap(r.box, arrival), at).toBe(false);
                // Talked to from a shore point the player can stand on.
                expect(reach.has(`${r.p.talk!.x},${r.p.talk!.y}`), at).toBe(true);
                for (const o of placed) {
                    if (o === r) continue;
                    expect(overlap(r.box, o.box), `${at} overlaps ${o.species} at ${o.p.x},${o.p.y}`).toBe(false);
                    expect(Math.hypot(r.p.talk!.x - o.p.talk!.x, r.p.talk!.y - o.p.talk!.y), `${at} shares a shore point`)
                        .toBeGreaterThanOrEqual(CAMP_SHORE_SPACING);
                }
            }
            // The cast is spread across the lake, not bunched at the shore.
            if (placed.length > 1) {
                const xs = placed.map(r => r.p.x);
                expect(Math.max(...xs) - Math.min(...xs), `${name} seed ${seed}`).toBeGreaterThanOrEqual(view.w / 3);
            }
        }
    });

    it('keeps its strolls in the water and off its neighbours', () => {
        const g = { ...ground(slug), view: VIEWS[0] };
        const reach = campReach(g);
        const extent = extentOf('Gyarados');
        const body = bodyOf('Gyarados');
        const open = campOpenWater(g, reach, body);
        const small = bodyOf('Feebas');
        const [a, b] = campCast(g, [extent, extentOf('Feebas')], 7, [true, true], [body, small]);
        const rand = campRandom(3);
        let from = a!;
        for (let beat = 0; beat < 40; beat++) {
            const next = campWanderTarget(from, a!, BALANCE.camps.wanderRadiusPx, g, open, [b!], rand, extent, [campDrawnBox(b!, small)], body);
            if (!next) continue;
            expect(open.has(`${next.x},${next.y}`)).toBe(true);
            expect(overlap(campDrawnBox(next, body), campDrawnBox(b!, small))).toBe(false);
            from = next;
        }
    });

    it('keeps a resident that does not swim on the shore', () => {
        expect(campSwims('Charmander', slug)).toBe(false);
        const g = ground(slug);
        const reach = campReach(g);
        const spots = campCast(g, [ORDINARY, ORDINARY, ORDINARY], 7, [false, false, false]);
        for (const p of spots) {
            if (!p) continue;
            expect(p.talk).toBeUndefined();
            expect(reach.has(`${p.x},${p.y}`), `${p.x},${p.y}`).toBe(true);
        }
    });

    it('looks the camera down at the lake: the player stays on screen, the water fills the rest', () => {
        const g = ground(slug);
        const reach = campReach(g);
        expect(campLooksDown(g, reach)).toBe(true);
        for (const camera of VIEWS) {
            const offset = campLookOffset(camera.height);
            for (const id of reach) {
                const y = Number(id.split(',')[1]);
                const top = Math.min(Math.max(0, y + offset - camera.height / 2), g.height - camera.height);
                // The player, and the walk-up label over its head (a line
                // of text, about 12px), stay in view as far as the painting
                // goes: looking down never pushes them off its top.
                const label = Math.max(0, y - PROMPT_LIFT_PX.player - 12);
                expect(label - top, `${id} in a ${camera.width}px view`).toBeGreaterThanOrEqual(0);
            }
        }
        expect(campLooksDown(ground('energetic-forest'), campReach(ground('energetic-forest')))).toBe(false);
    });

    it('gives no other camp water to swim in: their maps carry no camp-only layer', () => {
        for (const other of FRIEND_AREA_SLUGS.filter(s => s !== slug)) {
            expect(readDistrictMap(JSON.parse(readFileSync(`public/maps/zone-${other}.json`, 'utf8')) as TiledMapJson).campWater, other).toEqual([]);
        }
    });
});

describe('camp layout rules', () => {
    const open: CampGround = { width: 200, height: 160, colliders: [], exits: [{ x: 190, y: 60, w: 10, h: 40 }], stations: [{ x: 40, y: 80 }], spawn: { x: 170, y: 80 } };

    it('keeps residents off walls, exits, stations, the arrival and the painting\'s top edge', () => {
        const walled: CampGround = { ...open, colliders: [{ kind: 'rect', x: 80, y: 0, w: 8, h: 160 }] };
        const reach = campReach(walled);
        // The wall cuts the west half off: nobody stands where the player cannot walk.
        expect(campSpotAllowed({ x: 40, y: 120 }, walled, reach)).toBe(false);
        const free = campReach(open);
        expect(campSpotAllowed({ x: 120, y: 120 }, open, free)).toBe(true);
        expect(campSpotAllowed({ x: 120, y: 20 }, open, free)).toBe(false);
        expect(campSpotAllowed({ x: 172, y: 84 }, open, free)).toBe(false);
        expect(campSpotAllowed({ x: 44, y: 84 }, open, free)).toBe(false);
        expect(campSpotAllowed({ x: 176, y: 108 }, open, free)).toBe(false);
    });

    it('never walks through a wall', () => {
        const walled: CampGround = { ...open, colliders: [{ kind: 'rect', x: 100, y: 40, w: 8, h: 80 }] };
        const reach = campReach(walled);
        expect(campWalkClear({ x: 80, y: 80 }, { x: 128, y: 80 }, reach)).toBe(false);
        expect(campWalkClear({ x: 80, y: 128 }, { x: 128, y: 128 }, reach)).toBe(true);
    });

    it('places the biggest first, and leaves out one the ground has no room for whole', () => {
        const giant: CampExtent = { halfWidth: 48, up: 56, down: 56 };
        const huge: CampExtent = { halfWidth: 120, up: 20, down: 20 };
        const small = campExtentOf([[32, 32]]);
        const spots = campCast(open, [small, huge, giant], 3);
        expect(spots[1]).toBeNull();
        expect(spots[0]).not.toBeNull();
        expect(spots[2]).not.toBeNull();
        expect(campShowsWhole(spots[2]!, giant, open)).toBe(true);
        expect(campDrawnBox(spots[2]!, giant)).toEqual({ x: spots[2]!.x - 48, y: spots[2]!.y - 56, w: 96, h: 112 });
        // Without sizes, the cast is the plain spread.
        expect(campCast(open, [CAMP_NO_EXTENT, CAMP_NO_EXTENT], 9)).toEqual(campSpots(open, 2, 9));
    });

    it('slides a bubble along the painting as far as its tail allows, and says where it cannot fit', () => {
        const e: CampExtent = { halfWidth: 16, up: 16, down: 16 };
        const half = CAMP_BUBBLE.width / 2;
        // Centred where there is room.
        expect(campBubbleBox({ x: 100, y: 120 }, e, open).x).toBe(100 - half);
        // Near an edge it slides in to the edge...
        expect(campBubbleBox({ x: 30, y: 120 }, e, open).x).toBe(0);
        expect(campBubbleBox({ x: 180, y: 120 }, e, open).x + CAMP_BUBBLE.width).toBe(open.width);
        // ...unless the tail would leave the box: then it does not fit.
        expect(campBubbleFits({ x: CAMP_BUBBLE.tailReach, y: 120 }, e, open)).toBe(true);
        expect(campBubbleFits({ x: CAMP_BUBBLE.tailReach - 4, y: 120 }, e, open)).toBe(false);
        // Too close under the top edge: the bubble would leave it.
        const top = e.up + CAMP_BUBBLE.gap + CAMP_BUBBLE.height;
        expect(campBubbleFits({ x: 100, y: top }, e, open)).toBe(true);
        expect(campBubbleFits({ x: 100, y: top - 1 }, e, open)).toBe(false);
        // A sleeper's letters need room up and to its right.
        expect(campLettersFit({ x: 100, y: 120 }, e, open)).toBe(true);
        expect(campLettersFit({ x: open.width - 10, y: 120 }, e, open)).toBe(false);
    });

    it('never strolls a giant to where its frame would be cut', () => {
        const reach = campReach(open);
        const giant: CampExtent = { halfWidth: 48, up: 56, down: 56 };
        const rand = campRandom(3);
        for (let i = 0; i < 50; i++) {
            const p = campWanderTarget({ x: 56, y: 120 }, { x: 56, y: 120 }, 40, open, reach, [], rand, giant);
            if (p) expect(campShowsWhole(p, giant, open), `${p.x},${p.y}`).toBe(true);
        }
    });
});
