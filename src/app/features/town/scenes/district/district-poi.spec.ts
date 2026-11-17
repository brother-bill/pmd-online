import { afterEach, describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import type { SheetLoaderService } from '../../../../core/services/sheet-loader/sheet-loader.service';
import { TALK_TO_KEY, isInteractableKey } from '../../../../core/scenes/district-kit/district-interactables';
import type { DistrictInteractable } from '../../../../core/scenes/district-kit/district-interactables';
import type { MapPoint, MapRect } from '../../../../core/scenes/district-kit/district-map';
import { districtPropDepth } from '../../../../core/scenes/district-kit/district-plumbing';
import {
    mountDistrictPois,
    poiNpcInteractable,
    poiSolidRects,
    resolvePoiAnchor,
} from './district-poi';
import type { DistrictPoi, PlacedPoiNpc, PoiMountHost } from './district-poi';
import { mapReach } from '../../../../../testing/station-reach';
import type { ObstacleFixture, PromptTarget } from '../../../../../testing/station-reach';
import { POI_STATION_CLEARANCE, poiPlacementProblems } from '../../../../../testing/poi-placement';
import type { PoiPlacementMap } from '../../../../../testing/poi-placement';

/**
 * Points of interest, the system (#1887): one mount and one judge, against a
 * fixture table — no map's content lives here (that is each map's own spec).
 *
 * The mount is driven against a scene double and a sheet loader that knows
 * one sheet, which is the whole of what the prop draw asks of either
 * for a still prop. The judge runs on a hand-drawn 320×240 obstacle fixture
 * whose every rect is there for one case below.
 */

// ─── the mount ───

const KNOWN_SHEET = 'Stump_Table.None';

interface FakeSprite {
    x: number;
    y: number;
    displayHeight: number;
    depth: number;
    destroyed: boolean;
    setDepth(depth: number): FakeSprite;
    destroy(): void;
}

function fakeScene(log: string[]): { scene: Phaser.Scene; sprites: FakeSprite[] } {
    const sprites: FakeSprite[] = [];
    const scene = {
        textures: { exists: () => true },
        add: {
            sprite: (x: number, y: number) => {
                const sprite: FakeSprite = {
                    x,
                    y,
                    displayHeight: 32,
                    depth: 0,
                    destroyed: false,
                    setDepth(depth: number) {
                        this.depth = depth;
                        return this;
                    },
                    destroy() {
                        this.destroyed = true;
                    },
                };
                log.push(`sprite ${x},${y}`);
                sprites.push(sprite);
                return sprite;
            },
        },
    };
    return { scene: scene as unknown as Phaser.Scene, sprites };
}

function fakeLoader(log: string[]): SheetLoaderService {
    return {
        exists: (_category: string, key: string) => key === KNOWN_SHEET,
        ensureLoaded: (_scene: unknown, _category: string, key: string) => {
            log.push(`load ${key}`);
            return Promise.resolve(true);
        },
        textureKey: (_category: string, key: string) => `objects:${key}`,
    } as unknown as SheetLoaderService;
}

interface Body {
    species: string;
}

function host(
    log: string[],
    opts: { anchors?: Record<string, MapPoint>; alive?: () => boolean; drop?: string } = {},
): PoiMountHost<Body> & { solids: MapRect[]; registered: DistrictInteractable[] } {
    const solids: MapRect[] = [];
    const registered: DistrictInteractable[] = [];
    return {
        solids,
        registered,
        map: 'TestMap',
        anchors: new Map(Object.entries(opts.anchors ?? { well: { x: 100, y: 100 } })),
        loader: fakeLoader(log),
        alive: opts.alive ?? (() => true),
        addSolid: rect => {
            log.push(`solid ${rect.x},${rect.y},${rect.w},${rect.h}`);
            solids.push(rect);
        },
        addInteractable: (def, body) => {
            log.push(`interactable ${def.key}${body ? ' (body)' : ''}`);
            registered.push(def);
        },
        standNpc: async ({ npc, x, y }: PlacedPoiNpc) => {
            await Promise.resolve();
            log.push(`npc ${npc.species} ${x},${y}`);
            return npc.species === opts.drop ? null : { species: npc.species };
        },
    };
}

const WELL: DistrictPoi = {
    id: 'well',
    anchor: 'well',
    props: [
        { sheet: 'Stump_Table', solid: { x: -8, y: -4, w: 16, h: 8 } },
        // Not in the manifest: drawn as nothing, and walled as nothing.
        { sheet: 'Not_A_Sheet', dx: 20, solid: { x: 0, y: 0, w: 99, h: 99 } },
        { sheet: KNOWN_SHEET, dx: -30, dy: 10 },
    ],
    npcs: [
        {
            species: 'Lotad',
            dexNo: 270,
            dx: 30,
            facing: 'left',
            response: { kind: 'talk', lines: ['story.test.lotad.1'] },
        },
        {
            id: 'singer',
            species: 'Jigglypuff',
            dexNo: 39,
            dy: 40,
            facing: 'down',
            response: { kind: 'emote', emoteId: 'emoji.note' },
        },
    ],
    inspect: {
        label: { key: 'story.test.well.name' },
        response: { kind: 'talk', lines: ['story.test.well.1'], faceSpeaker: false },
    },
};

const CART: DistrictPoi = {
    id: 'cart',
    anchor: { x: 300, y: 50 },
    npcs: [
        {
            species: 'Sentret',
            dexNo: 161,
            facing: 'up',
            response: { kind: 'talk', lines: ['story.test.sentret.1'] },
        },
    ],
};

const NOWHERE: DistrictPoi = {
    id: 'nowhere',
    anchor: 'no_such_point',
    props: [{ sheet: KNOWN_SHEET, solid: { x: 0, y: 0, w: 8, h: 8 } }],
    inspect: { label: { key: 'story.test.nowhere' }, response: { kind: 'emote', emoteId: 'x' } },
};

describe('mountDistrictPois', () => {
    afterEach(() => vi.restoreAllMocks());

    it('walls and inspects first, then the art, then the townsfolk in row order', async () => {
        const log: string[] = [];
        const { scene } = fakeScene(log);
        const mount = host(log);

        await mountDistrictPois(scene, [WELL, NOWHERE, CART], mount);

        expect(log).toEqual([
            // Synchronous, before any await: the footprint and the inspect.
            'solid 92,96,16,8',
            'interactable poi:TestMap:well',
            // One load per SHEET, then every prop drawn from it.
            `load ${KNOWN_SHEET}`,
            'sprite 100,100',
            'sprite 70,110',
            // Townsfolk one at a time, each registered once drawn.
            'npc Lotad 130,100',
            'interactable npc:TestMap:well.0 (body)',
            'npc Jigglypuff 100,140',
            'interactable npc:TestMap:well.singer (body)',
            'npc Sentret 300,50',
            'interactable npc:TestMap:cart.0 (body)',
        ]);
    });

    it('skips a sheet the manifest does not have, silently, with its footprint', async () => {
        const warn = vi.spyOn(console, 'warn');
        const error = vi.spyOn(console, 'error');
        const log: string[] = [];
        const { scene, sprites } = fakeScene(log);
        const mount = host(log);

        const props = await mountDistrictPois(scene, [WELL], mount);

        expect(log.filter(line => line.startsWith('load'))).toEqual([`load ${KNOWN_SHEET}`]);
        expect(props.count()).toBe(2);
        expect(sprites.some(sprite => sprite.x === 120)).toBe(false);
        expect(mount.solids).toEqual([{ x: 92, y: 96, w: 16, h: 8 }]);
        expect(warn).not.toHaveBeenCalled();
        expect(error).not.toHaveBeenCalled();
    });

    it('sorts its art by the feet, in the districts’ one band', async () => {
        const { scene, sprites } = fakeScene([]);
        await mountDistrictPois(scene, [WELL], host([]));
        for (const sprite of sprites) {
            expect(sprite.depth).toBe(districtPropDepth(sprite.y + sprite.displayHeight / 2));
        }
        // South of the well is in front of it.
        expect(sprites[1].depth).toBeGreaterThan(sprites[0].depth);
    });

    it('registers nobody it could not draw', async () => {
        const log: string[] = [];
        const mount = host(log, { drop: 'Lotad' });
        await mountDistrictPois(fakeScene(log).scene, [WELL], mount);
        expect(mount.registered.map(row => row.key)).toEqual([
            'poi:TestMap:well',
            'npc:TestMap:well.singer',
        ]);
    });

    it('stops when the visit ends, and lets go of the art it drew', async () => {
        const log: string[] = [];
        const { scene, sprites } = fakeScene(log);
        // The visit ends while the first townsfolk is loading.
        const mount = host(log, { alive: () => !log.some(line => line.startsWith('npc')) });
        const props = await mountDistrictPois(scene, [WELL, CART], mount);
        expect(log.filter(line => line.startsWith('npc'))).toEqual(['npc Lotad 130,100']);
        expect(mount.registered.map(row => row.key)).toEqual(['poi:TestMap:well']);
        expect(sprites).toHaveLength(2);
        expect(sprites.every(sprite => sprite.destroyed)).toBe(true);
        expect(props.count()).toBe(0);
    });

    it('keeps independently mounted prop sets separate when an old owner retires', async () => {
        const log: string[] = [], { scene, sprites } = fakeScene(log);
        const oldProps = await mountDistrictPois(scene, [WELL], host(log));
        const newProps = await mountDistrictPois(scene, [{ ...CART, props: [{ sheet: KNOWN_SHEET }] }], host(log));
        oldProps.destroy(); oldProps.destroy();
        expect(sprites.slice(0, 2).every(sprite => sprite.destroyed)).toBe(true);
        expect(sprites[2].destroyed).toBe(false);
        expect(newProps.count()).toBe(1);
        expect(sprites[2].depth).toBe(districtPropDepth(sprites[2].y + sprites[2].displayHeight / 2));
        newProps.destroy();
        expect(newProps.count()).toBe(0);
    });

    it('draws nothing for a visit that ended during the art load', async () => {
        const log: string[] = [];
        let alive = true;
        const { scene, sprites } = fakeScene(log);
        const done = mountDistrictPois(scene, [WELL, CART], host(log, { alive: () => alive }));
        alive = false;
        await done;
        expect(sprites).toEqual([]);
        expect(log.some(line => line.startsWith('npc'))).toBe(false);
    });
});

describe('point-of-interest rows', () => {
    it('anchor by name or by pixels, and a missing name stands nowhere', () => {
        const anchors = new Map([['well', { x: 100, y: 100 }]]);
        expect(resolvePoiAnchor(WELL, anchors)).toEqual({ x: 100, y: 100 });
        expect(resolvePoiAnchor(CART, anchors)).toEqual({ x: 300, y: 50 });
        expect(resolvePoiAnchor(NOWHERE, anchors)).toBeNull();
        expect(poiSolidRects([WELL, NOWHERE, CART], anchors)).toEqual([
            { x: 92, y: 96, w: 16, h: 8 },
            { x: 120, y: 100, w: 99, h: 99 },
        ]);
    });

    it('a townsfolk talks in their own face unless the row names another', () => {
        const at = { x: 100, y: 100 };
        const lotad = poiNpcInteractable('TestMap', WELL, WELL.npcs![0], 0, at);
        expect(isInteractableKey(lotad.key)).toBe(true);
        expect(lotad).toMatchObject({
            x: 130,
            y: 100,
            label: { key: TALK_TO_KEY, speciesParams: { name: 'Lotad' } },
            response: { kind: 'talk', speaker: { species: 'Lotad', dexNo: 270 } },
        });
        const voiced = poiNpcInteractable(
            'TestMap',
            WELL,
            {
                ...WELL.npcs![0],
                response: {
                    kind: 'talk',
                    lines: ['story.test.x'],
                    speaker: { species: 'Chatot', dexNo: 441 },
                },
            },
            0,
            at,
        );
        expect(voiced.response).toMatchObject({ speaker: { species: 'Chatot' } });
        // An emote has no face to give.
        expect(poiNpcInteractable('TestMap', WELL, WELL.npcs![1], 1, at).response).toEqual({
            kind: 'emote',
            emoteId: 'emoji.note',
        });
    });
});

// ─── the judge ───

/**
 * A 320×240 test map, every rect placed for one case:
 *
 * - the top wall (y 0–60) with an alcove at x 260–300 running to the edge,
 *   where `nook` stands — a footprint across its mouth seals it;
 * - `shop` on the wall's face at (100,60), and `sign` set INTO the wall at
 *   (40,40), so anything just in front of it is nearer from every spot;
 * - a pond (x 120–180, y 100–150), the water props' collider;
 * - a sealed pocket in the bottom-right corner, 40px of wall thick.
 */
const FIXTURE: ObstacleFixture = {
    source: 'district-poi.spec',
    mapWidth: 320,
    mapHeight: 240,
    colliders: [
        { kind: 'rect', x: 0, y: 0, w: 260, h: 60 },
        { kind: 'rect', x: 300, y: 0, w: 20, h: 60 },
        { kind: 'rect', x: 120, y: 100, w: 60, h: 50 },
        { kind: 'rect', x: 210, y: 160, w: 40, h: 80 },
        { kind: 'rect', x: 250, y: 160, w: 70, h: 40 },
    ],
    stations: [{ name: 'square', x: 80, y: 180 }],
};

const STATIONS: PromptTarget[] = [
    { key: 'shop', x: 100, y: 60 },
    { key: 'sign', x: 40, y: 40 },
    { key: 'nook', x: 280, y: 10 },
];

const MAP: PoiPlacementMap = {
    map: 'TestMap',
    fixture: FIXTURE,
    spawn: { x: 40, y: 200 },
    stations: STATIONS,
};

const talk = { kind: 'talk', lines: ['story.test.1'] } as const;

/** A table that stands: every rule satisfied at once. */
const GOOD: DistrictPoi[] = [
    {
        id: 'square',
        anchor: 'square',
        props: [
            { sheet: 'Stump_Table', solid: { x: -8, y: -4, w: 16, h: 8 } },
            { sheet: 'Sea_Cradle', dx: 70, dy: -55, over: 'water' },
        ],
        npcs: [{ species: 'Lotad', dexNo: 270, dx: 40, facing: 'left', response: talk }],
        inspect: { label: { key: 'story.test.square' }, response: talk },
    },
    {
        id: 'post',
        anchor: { x: 200, y: 80 },
        inspect: { label: { key: 'story.test.post' }, response: talk },
    },
];

describe('poiPlacementProblems', () => {
    it('the fixture map is what the cases below assume', () => {
        const reach = mapReach(FIXTURE, MAP.spawn);
        for (const station of STATIONS) {
            expect(reach.approach(station).octants.length, station.key).toBeGreaterThan(0);
            expect(reach.promptSpot(station.key, STATIONS), station.key).not.toBeNull();
        }
        expect(reach.approach({ x: 290, y: 225 }).octants).toEqual([]);
    });

    it('passes a table that stands', () => {
        expect(poiPlacementProblems(GOOD, MAP)).toEqual([]);
    });

    it('names a missing anchor and a repeated id', () => {
        const problems = poiPlacementProblems(
            [...GOOD, { id: 'post', anchor: { x: 60, y: 120 } }, { id: 'lost', anchor: 'atlantis' }],
            MAP,
        );
        expect(problems.map(p => [p.subject, p.rule])).toEqual([
            ['post', 'duplicate'],
            ['lost', 'anchor'],
        ]);
    });

    it('keeps ground props out of the walls and water props on the water', () => {
        const problems = poiPlacementProblems(
            [
                {
                    id: 'bad',
                    anchor: { x: 60, y: 120 },
                    props: [
                        { sheet: 'Flowers', dy: -100 }, // (60,20): in the top wall
                        { sheet: 'Sea_Cradle', over: 'water' }, // (60,120): on the grass
                        { sheet: 'Flowers', dx: 300 }, // (360,120): off the map
                    ],
                },
            ],
            MAP,
        );
        expect(problems.map(p => p.rule)).toEqual(['ground', 'water', 'off-map']);
    });

    it(`keeps props and townsfolk ${POI_STATION_CLEARANCE}px off a station`, () => {
        const problems = poiPlacementProblems(
            [
                {
                    id: 'crowd',
                    anchor: { x: 100, y: 80 },
                    props: [{ sheet: 'Flowers' }],
                    npcs: [{ species: 'Starly', dexNo: 396, dx: 40, facing: 'up', response: talk }],
                },
            ],
            MAP,
        );
        expect(problems).toEqual([
            {
                subject: 'crowd',
                rule: 'covers-station',
                detail: "prop 0 (Flowers) at (100,80) is 20.0px from 'shop' (at least 24)",
            },
        ]);
    });

    it('fails an interactable nobody can walk up to, or that is never offered', () => {
        const problems = poiPlacementProblems(
            [
                // In the sealed pocket.
                { id: 'pocket', anchor: { x: 290, y: 225 }, inspect: { label: { key: 'k' }, response: talk } },
                // Behind the shop counter: the shop is nearer from every spot.
                { id: 'behind', anchor: { x: 100, y: 30 }, inspect: { label: { key: 'k' }, response: talk } },
            ],
            MAP,
        );
        expect(problems.map(p => [p.subject, p.rule])).toEqual([
            ['poi:TestMap:pocket', 'unreachable'],
            ['poi:TestMap:behind', 'never-offered'],
        ]);
    });

    it('fails a footprint that walls a station off, or covers the spawn', () => {
        const mouth: DistrictPoi = {
            id: 'gate',
            anchor: { x: 280, y: 70 },
            props: [{ sheet: 'Fence', solid: { x: -20, y: -10, w: 40, h: 20 } }],
        };
        expect(poiPlacementProblems([mouth], MAP).map(p => [p.subject, p.rule])).toEqual([
            ['station:nook', 'station-sealed'],
        ]);

        const onSpawn: DistrictPoi = {
            id: 'crate',
            anchor: { x: 60, y: 200 },
            props: [{ sheet: 'Crate', solid: { x: -30, y: -10, w: 40, h: 30 } }],
        };
        expect(poiPlacementProblems([onSpawn], MAP).map(p => [p.subject, p.rule])).toEqual([
            ['*', 'spawn'],
        ]);
    });

    it('fails a row that takes a station’s prompt from every spot', () => {
        const problems = poiPlacementProblems(
            [{ id: 'notice', anchor: { x: 40, y: 62 }, inspect: { label: { key: 'k' }, response: talk } }],
            MAP,
        );
        expect(problems.map(p => [p.subject, p.rule])).toEqual([['station:sign', 'station-unoffered']]);
    });

    it('counts a footprint the map flood would otherwise never see', () => {
        // Same wall, passed straight to the flood: the alcove is closed.
        const sealed = mapReach(FIXTURE, MAP.spawn, undefined, [{ x: 260, y: 60, w: 40, h: 20 }]);
        expect(sealed.approach({ x: 280, y: 10 }).octants).toEqual([]);
        expect(mapReach(FIXTURE, MAP.spawn).approach({ x: 280, y: 10 }).octants.length).toBeGreaterThan(0);
    });
});
