import { Scenes } from '../../../shared/enums/scenes';
import { CANYON_BGM, CLIFF_BGM, FOREST_BGM, GARDEN_BGM, SNOW_BGM, SPRING_BGM } from '../../../shared/config/music-registry';
import type { DistrictDescriptor } from '../district/district-descriptor';
import type { DistrictPoi } from '../district/district-poi';

/**
 * The region maps (doc 68 §5, doc 69 R2/D7): one walkable map per region,
 * reached from the Dungeon Gate's **Visit [region]**. Act 2's two come
 * first, Saltlight (the Sealed Coast) and Skyreach Steps (the Spine of the
 * Sky).
 *
 * Both are friend-area paintings already on the CDN (`feature/zone/…`),
 * dressed with the 2026-11-03 PixelLab props (`objects/Lighthouse_Saltlight`,
 * `Bell_Waystation`, …) as points of interest, so a prop that has not reached
 * the CDN yet is a spot with one less thing on it and the map still walks
 * (`district-poi.ts`: "nothing here throws"). The collision is in-repo:
 * Saltlight's is Shallow Beach's (`zone-shallow-beach.json`), Skyreach's was
 * authored from a hand-drawn mask (`author:zone-collision`, the mask is the
 * plateau and the stair).
 *
 * Presence: a region map is a `zone` location whose `zoneId` is
 * `region:<id>`, so ghosts never cross into a friend area (or another
 * region), and `placeKey` names the region for party cards. Not a Zosma world
 * room yet: that needs the region in `WORLD_PUBLIC_ROOMS`
 * (`libs/pmd-contracts/src/world.ts`) and the relay, a contracts change.
 *
 * Phaser-free, so specs read it directly.
 */
export interface RegionMapDef {
    regionId: string;
    descriptor: DistrictDescriptor;
    pois: readonly DistrictPoi[];
}

/** The presence `zoneId` a region map sends. */
export function regionZoneId(regionId: string): string {
    return `region:${regionId}`;
}

const homeExit = { square: { to: Scenes.HubWorld, spawnOnArrival: 'region' } } as const;

/** The lighthouse's lamp, world px on Saltlight: where the glow is drawn. */
export const SALTLIGHT_LAMP_POINT = { x: 412, y: 170 } as const;

export const SALTLIGHT_MAP: RegionMapDef = {
    regionId: 'the-sealed-coast',
    descriptor: {
        key: Scenes.RegionSaltlight,
        lighting: {},
        mapJson: 'maps/region-saltlight.json',
        image: 'feature/zone/shallow-beach.png',
        zoom: 3,
        bgm: SPRING_BGM,
        presence: 'zone',
        placeKey: 'the-sealed-coast',
        spawnDefault: { x: 528, y: 148 },
        stationsOnMap: true,
        spawnFacings: { region: 'left' },
        exits: { ...homeExit, square: { ...homeExit.square, intent: 'right' } },
    },
    pois: [
        {
            // Lanturn's lighthouse, on the rock off the east shore. Drawn
            // centred on the anchor, so its rocks meet the water at y≈282.
            id: 'lighthouse',
            anchor: 'lighthouse',
            props: [{ sheet: 'Lighthouse_Saltlight', over: 'water' }],
            npcs: [
                {
                    id: 'lanturn',
                    species: 'Lanturn',
                    dexNo: 171,
                    dx: -24,
                    dy: -24,
                    facing: 'down',
                    response: {
                        kind: 'talk',
                        lines: ['story.region.saltlight.lanturn.1', 'story.region.saltlight.lanturn.2'],
                    },
                },
            ],
        },
        {
            id: 'shells',
            anchor: 'corsola',
            props: [{ sheet: 'Shell_Stall', dx: 0, dy: -10, solid: { x: -14, y: 2, w: 28, h: 8 } }],
            npcs: [
                {
                    id: 'corsola',
                    species: 'Corsola',
                    dexNo: 222,
                    dx: 20,
                    dy: 0,
                    facing: 'left',
                    response: {
                        kind: 'talk',
                        lines: ['story.region.saltlight.corsola.1', 'story.region.saltlight.corsola.2'],
                    },
                },
            ],
        },
        {
            id: 'wingulls',
            anchor: 'wingulls',
            npcs: [
                {
                    id: 'wingull-1',
                    species: 'Wingull',
                    dexNo: 278,
                    dx: -10,
                    facing: 'right',
                    response: { kind: 'talk', lines: ['story.region.saltlight.wingull.1'] },
                },
                {
                    id: 'wingull-2',
                    species: 'Wingull',
                    dexNo: 278,
                    dx: 10,
                    facing: 'left',
                    response: { kind: 'talk', lines: ['story.region.saltlight.wingull.2'] },
                },
            ],
        },
        {
            id: 'boats',
            anchor: 'boats',
            props: [
                { sheet: 'Rowboat_Beach', dx: -16, dy: 0 },
                { sheet: 'Rowboat_Beach', dx: 18, dy: 4 },
            ],
            inspect: {
                label: { key: 'story.region.saltlight.boats.name' },
                response: { kind: 'talk', lines: ['story.region.saltlight.boats.1'], faceSpeaker: false },
            },
        },
        {
            id: 'racks',
            anchor: 'racks',
            props: [{ sheet: 'Fish_Rack', solid: { x: -18, y: 12, w: 36, h: 8 } }],
        },
    ],
};

export const SKYREACH_MAP: RegionMapDef = {
    regionId: 'the-spine-of-the-sky',
    descriptor: {
        key: Scenes.RegionSkyreach,
        lighting: {},
        mapJson: 'maps/region-skyreach.json',
        image: 'feature/zone/mt-faraway.png',
        zoom: 3,
        bgm: CLIFF_BGM,
        presence: 'zone',
        placeKey: 'the-spine-of-the-sky',
        spawnDefault: { x: 260, y: 376 },
        stationsOnMap: true,
        spawnFacings: { region: 'up' },
        exits: { ...homeExit, square: { ...homeExit.square, intent: 'down' } },
    },
    pois: [
        {
            // The waystation bell, which still rings (doc 68 §2.1).
            id: 'bell',
            anchor: 'bell',
            props: [{ sheet: 'Bell_Waystation', solid: { x: -30, y: 26, w: 60, h: 10 } }],
            inspect: {
                label: { key: 'story.region.skyreach.bell.name' },
                response: { kind: 'talk', lines: ['story.region.skyreach.bell.1'], faceSpeaker: false },
            },
            npcs: [
                {
                    id: 'bronzong',
                    species: 'Bronzong',
                    dexNo: 437,
                    dx: 44,
                    dy: 20,
                    facing: 'down',
                    response: {
                        kind: 'talk',
                        lines: ['story.region.skyreach.bronzong.1', 'story.region.skyreach.bronzong.2'],
                    },
                },
            ],
        },
        {
            id: 'swablu',
            anchor: 'swablu',
            npcs: [
                {
                    id: 'swablu',
                    species: 'Swablu',
                    dexNo: 333,
                    facing: 'up',
                    response: {
                        kind: 'talk',
                        lines: ['story.region.skyreach.swablu.1', 'story.region.skyreach.swablu.2'],
                    },
                },
            ],
        },
        {
            id: 'lookout',
            anchor: 'lookout',
            props: [{ sheet: 'Telescope_Brass', solid: { x: -8, y: 14, w: 16, h: 8 } }],
            inspect: {
                label: { key: 'story.region.skyreach.lookout.name' },
                response: { kind: 'talk', lines: ['story.region.skyreach.lookout.1'], faceSpeaker: false },
            },
        },
    ],
};

/**
 * Halfturn (doc 70 §2, the Riven Hours): the ferry village on the river that
 * runs both ways. Its own painting (PixelLab, 2026-11-03, in the Landing's
 * style), `feature/region/halfturn.png`; collision authored from a colour
 * mask with the houses, trees, sundial and river cut out by hand.
 */
export const HALFTURN_MAP: RegionMapDef = {
    regionId: 'the-riven-hours',
    descriptor: {
        key: Scenes.RegionHalfturn,
        lighting: {},
        mapJson: 'maps/region-halfturn.json',
        image: 'feature/region/halfturn.png',
        zoom: 3,
        bgm: GARDEN_BGM,
        presence: 'zone',
        placeKey: 'the-riven-hours',
        spawnDefault: { x: 257, y: 236 },
        stationsOnMap: true,
        spawnFacings: { region: 'up' },
        exits: { ...homeExit, square: { ...homeExit.square, intent: 'up' } },
    },
    pois: [
        {
            id: 'sundial',
            anchor: 'sundial',
            inspect: {
                label: { key: 'story.region.halfturn.sundial.name' },
                response: { kind: 'talk', lines: ['story.region.halfturn.sundial.1'], faceSpeaker: false },
            },
        },
        {
            id: 'bell',
            anchor: 'bell',
            inspect: {
                label: { key: 'story.region.halfturn.bell.name' },
                response: { kind: 'talk', lines: ['story.region.halfturn.bell.1'], faceSpeaker: false },
            },
        },
        {
            id: 'hoothoot',
            anchor: 'hoothoot',
            npcs: [{
                id: 'hoothoot', species: 'Hoothoot', dexNo: 163, facing: 'down',
                response: { kind: 'talk', lines: ['story.region.halfturn.hoothoot.1', 'story.region.halfturn.hoothoot.2'] },
            }],
        },
        {
            id: 'slowpoke',
            anchor: 'slowpoke',
            npcs: [{
                id: 'slowpoke', species: 'Slowpoke', dexNo: 79, facing: 'left',
                response: { kind: 'talk', lines: ['story.region.halfturn.slowpoke.1', 'story.region.halfturn.slowpoke.2'] },
            }],
        },
        {
            id: 'ferry',
            anchor: 'lapras',
            npcs: [{
                id: 'lapras', species: 'Lapras', dexNo: 131, facing: 'right',
                response: { kind: 'talk', lines: ['story.region.halfturn.lapras.1', 'story.region.halfturn.lapras.2'] },
            }],
        },
    ],
};

/** A place's inspectable spot: a name and one line, the scene's own voice. */
function inspectAt(id: string, anchor: string, base: string): DistrictPoi {
    return {
        id,
        anchor,
        inspect: {
            label: { key: `${base}.name` },
            response: { kind: 'talk', lines: [`${base}.1`], faceSpeaker: false },
        },
    };
}

/**
 * The Observatory (doc 70 §2.1, the Northern Reach): Team Alakazam's camp at
 * the foot of Vast Ice Mountain, three tents and a wall of maps under canvas.
 * Its own painting (PixelLab, art pass 2, 2026-11-04) drawn after the A3-7a
 * backdrop so the map and the cutscene agree, `feature/region/observatory.png`;
 * collision authored from a hand-drawn mask (`author:zone-collision`). The
 * road home leaves by the west path.
 */
export const OBSERVATORY_MAP: RegionMapDef = {
    regionId: 'the-northern-reach',
    descriptor: {
        key: Scenes.RegionObservatory,
        lighting: {},
        mapJson: 'maps/region-observatory.json',
        image: 'feature/region/observatory.png',
        zoom: 3,
        bgm: SNOW_BGM,
        presence: 'zone',
        placeKey: 'the-northern-reach',
        spawnDefault: { x: 24, y: 210 },
        stationsOnMap: true,
        spawnFacings: { region: 'right' },
        exits: { ...homeExit, square: { ...homeExit.square, intent: 'left' } },
    },
    pois: [
        {
            id: 'maps',
            anchor: 'maps',
            inspect: {
                label: { key: 'story.region.observatory.maps.name' },
                response: { kind: 'talk', lines: ['story.region.observatory.maps.1'], faceSpeaker: false },
            },
            npcs: [{
                id: 'cubchoo', species: 'Cubchoo', dexNo: 613, dx: 22, dy: 4, facing: 'left',
                response: { kind: 'talk', lines: ['story.region.observatory.cubchoo.1', 'story.region.observatory.cubchoo.2'] },
            }],
        },
        {
            id: 'campfire',
            anchor: 'campfire',
            npcs: [{
                id: 'deino', species: 'Deino', dexNo: 633, facing: 'left',
                response: { kind: 'talk', lines: ['story.region.observatory.deino.1', 'story.region.observatory.deino.2'] },
            }],
        },
        inspectAt('telescope', 'telescope', 'story.region.observatory.telescope'),
        inspectAt('kettle', 'tents', 'story.region.observatory.kettle'),
        inspectAt('pond', 'pier', 'story.region.observatory.pond'),
        inspectAt('stair', 'stair', 'story.region.observatory.stair'),
    ],
};

/**
 * Harrowfield (doc 71 §2, the Hollow Crown): the harvest village at the edge
 * of Apple Woods, where the first carrot goes on the old stone. Its own
 * painting (art pass 2), `feature/region/harrowfield.png`, after the A4-1a
 * backdrop; the road home leaves by the west.
 */
export const HARROWFIELD_MAP: RegionMapDef = {
    regionId: 'the-hollow-crown',
    descriptor: {
        key: Scenes.RegionHarrowfield,
        lighting: {},
        mapJson: 'maps/region-harrowfield.json',
        image: 'feature/region/harrowfield.png',
        zoom: 3,
        bgm: FOREST_BGM,
        presence: 'zone',
        placeKey: 'the-hollow-crown',
        spawnDefault: { x: 20, y: 200 },
        stationsOnMap: true,
        spawnFacings: { region: 'right' },
        exits: { ...homeExit, square: { ...homeExit.square, intent: 'left' } },
    },
    pois: [
        {
            id: 'stone',
            anchor: 'stone',
            inspect: {
                label: { key: 'story.region.harrowfield.stone.name' },
                response: { kind: 'talk', lines: ['story.region.harrowfield.stone.1'], faceSpeaker: false },
            },
        },
        {
            id: 'miltank',
            anchor: 'miltank',
            npcs: [{
                id: 'miltank', species: 'Miltank', dexNo: 241, facing: 'left',
                response: { kind: 'talk', lines: ['story.region.harrowfield.miltank.1', 'story.region.harrowfield.miltank.2'] },
            }],
        },
        {
            id: 'skwovet',
            anchor: 'skwovet',
            npcs: [{
                id: 'skwovet', species: 'Skwovet', dexNo: 819, facing: 'down',
                response: { kind: 'talk', lines: ['story.region.harrowfield.skwovet.1', 'story.region.harrowfield.skwovet.2'] },
            }],
        },
        {
            id: 'applin',
            anchor: 'applin',
            npcs: [{
                id: 'applin', species: 'Applin', dexNo: 840, facing: 'right',
                response: { kind: 'talk', lines: ['story.region.harrowfield.applin.1', 'story.region.harrowfield.applin.2'] },
            }],
        },
        inspectAt('barn', 'barn', 'story.region.harrowfield.barn'),
    ],
};

/** Lastlight's lamp head, world px: where the glow is drawn once it is lit (A4-2a). */
export const LASTLIGHT_LAMP_POINT = { x: 453, y: 177 } as const;

/**
 * Lastlight (doc 71 §2, the World's Edge): the Lampkeepers' farthest outpost,
 * a single lamp at the end of the cliff road, unlit for years until Lampent
 * lights it in A4-2a. Its own painting (art pass 2), drawn unlit,
 * `feature/region/lastlight.png`; the road home leaves by the west.
 */
export const LASTLIGHT_MAP: RegionMapDef = {
    regionId: 'the-worlds-edge',
    descriptor: {
        key: Scenes.RegionLastlight,
        lighting: {},
        mapJson: 'maps/region-lastlight.json',
        image: 'feature/region/lastlight.png',
        zoom: 3,
        bgm: CANYON_BGM,
        presence: 'zone',
        placeKey: 'the-worlds-edge',
        spawnDefault: { x: 22, y: 124 },
        stationsOnMap: true,
        spawnFacings: { region: 'right' },
        exits: { ...homeExit, square: { ...homeExit.square, intent: 'left' } },
    },
    pois: [
        inspectAt('lamp', 'lamp', 'story.region.lastlight.lamp'),
        {
            id: 'board',
            anchor: 'board',
            inspect: {
                label: { key: 'story.region.lastlight.board.name' },
                response: { kind: 'talk', lines: ['story.region.lastlight.board.1'], faceSpeaker: false },
            },
        },
        {
            id: 'kirlia',
            anchor: 'kirlia',
            npcs: [{
                id: 'kirlia', species: 'Kirlia', dexNo: 281, facing: 'left',
                response: { kind: 'talk', lines: ['story.region.lastlight.kirlia.1', 'story.region.lastlight.kirlia.2'] },
            }],
        },
        {
            id: 'spiritomb',
            anchor: 'spiritomb',
            npcs: [{
                id: 'spiritomb', species: 'Spiritomb', dexNo: 442, facing: 'left',
                response: { kind: 'talk', lines: ['story.region.lastlight.spiritomb.1', 'story.region.lastlight.spiritomb.2'] },
            }],
        },
    ],
};

export const REGION_MAPS: readonly RegionMapDef[] = [
    SALTLIGHT_MAP,
    SKYREACH_MAP,
    HALFTURN_MAP,
    OBSERVATORY_MAP,
    HARROWFIELD_MAP,
    LASTLIGHT_MAP,
];
