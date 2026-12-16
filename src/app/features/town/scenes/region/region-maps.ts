import { Scenes } from '../../../../shared/enums/scenes';
import {
    BOSS_ENDING_BGM,
    CANYON_BGM,
    CLIFF_BGM,
    FOREST_BGM,
    GARDEN_BGM,
    NIGHT_TOWN_BGM,
    SNOW_BGM,
    SPRING_BGM,
    STORY_BGM,
} from '../../../../shared/config/music-registry';
import { EVENSONG_PLACE_ID } from '../../../../shared/config/regions/story-places';
import type { LampLightDef } from '../../../../shared/lib/lighting/lamp-lights';
import type { DistrictDescriptor } from '../../../../core/scenes/district-kit/district-descriptor';
import type { DistrictStationDef } from '../../../../core/scenes/district-kit/district-stations';
import type { DistrictPoi } from '../district/district-poi';
import type { BulletinBoardDialogData, QuestBoardId } from '../../../../core/dialogs/bulletin-board.dialog';
import { REGION_PAINTINGS } from './region-paintings';

/**
 * The region maps (doc 68 §5, doc 69 R2/D7): one walkable map per region,
 * reached from the Dungeon Gate's **Visit [region]**. Act 2's two come
 * first, Saltlight (the Sealed Coast) and Skyreach Steps (the Spine of the
 * Sky).
 *
 * Every region now wears its own painting (PixelLab, `feature/region/…`):
 * Saltlight and Skyreach first borrowed friend-area paintings dressed with
 * the 2026-11-03 props, and art pass 2 (2026-11-04) painted them their own,
 * props and all, so the props stay staged for cutscenes. Collision is
 * in-repo, authored from a hand-drawn mask per painting
 * (`author:zone-collision`).
 *
 * Presence: a region map is a `zone` location whose `zoneId` is
 * `region:<id>`, so ghosts never cross into a friend area (or another
 * region), and `placeKey` names the region for party cards. That `zoneId` is
 * also the region's Zosma world room (doc 50 §5.1, `worldRoomKeyFor`), so
 * strangers on the map are drawn and named here. A new region map needs its
 * id in `WORLD_REGION_IDS` (`libs/pmd-shared/pmd-contracts/src/world.ts`) and
 * a relay deploy before it ships: `world-contract.spec.ts` fails until then.
 *
 * Phaser-free, so specs read it directly.
 */
export interface RegionMapDef {
    regionId: string;
    descriptor: DistrictDescriptor;
    pois: readonly DistrictPoi[];
    /**
     * This region's Luminous Spring, where its regional forms are evolved
     * into (`REGIONAL_SPRINGS`): the map's `spring` point, its fallback and
     * the keeper who stands at it. Absent on a region with no Spring.
     */
    spring?: RegionSpringDef;
    /**
     * This region's notice board (doc 68 §5: "a board with that region's
     * notices"): the map's `board` point and its fallback. Every region map
     * has one; a story place that is no `REGIONS` row (Evensong) has no
     * postings, and none.
     */
    board?: RegionBoardDef;
    /**
     * This region's trailhead (doc 68 §5: "that region's dungeons as doors
     * on the map"): the map's `trailhead` point, and its fallback. One per
     * map, where a path leads on out of the place; it opens Set Out Exploring
     * on this region, every dungeon of it listed there (operator, 2026-12-14:
     * one trailhead, not a door per dungeon, which these paintings have no
     * room for). Absent on a story place with no dungeons (Evensong).
     */
    trailhead?: { x: number; y: number };
}

/**
 * Where a region's notice board stands, and what it posts.
 *
 * Most regions' boards are the square's postings narrowed to the region
 * (`BulletinBoardDialogData.regionId`), on the shared notice-board prop
 * (`notice-board-prop.ts`). A region whose painting already shows a board
 * stands the station on the painted one and wears no prop (`painted`). When
 * that board is a place's own (`place`, doc 71 §15 item 16: Kirlia's at
 * Lastlight) it posts only the story quests homed there.
 */
export interface RegionBoardDef {
    /** Fallback point, the map's own `board` point's copy. */
    x: number;
    y: number;
    /** The walk-up prompt's name for it. */
    labelKey: string;
    /** The painting shows the board, so no prop is stood on the point. */
    painted?: boolean;
    /** A place's own board (never `square`), in place of the region's postings. */
    place?: Exclude<QuestBoardId, 'square'>;
}

/** The walk-up name of a region's notice board, where the region has no words of its own for it. */
export const REGION_BOARD_LABEL = 'story.region.board.name';

/** Where a region's Spring stands, and who keeps it. */
export interface RegionSpringDef {
    /** Fallback point, the map's own `spring` point's copy. */
    x: number;
    y: number;
    /** Padded dex id and species of the keeper. */
    npcId: string;
    npcName: string;
}

/** The station key of a region's Spring, the Landing's own. */
export const REGION_SPRING_STATION = 'spring';

/**
 * A region's Spring as a station (`DistrictScene.districtStations`), or
 * null. Named like the town's Spring, served by `LuminousSpringDialogComponent`
 * with the region passed in. The keeper stands on open ground, so walking
 * into them trades places (`swappable`).
 */
export function regionSpringStation(region: RegionMapDef): DistrictStationDef | null {
    const spring = region.spring;
    if (!spring) return null;
    return {
        key: REGION_SPRING_STATION,
        anchor: 'spring',
        x: spring.x,
        y: spring.y,
        labelKey: 'story.spring.title',
        npcId: spring.npcId,
        npcName: spring.npcName,
        swappable: true,
    };
}

/** The station key of a region's notice board. */
export const REGION_BOARD_STATION = 'board';

/**
 * A region's notice board as a station (`DistrictScene.districtStations`), or
 * null on a map with none. Nobody keeps it: the board is the prop (or the
 * painting's own), and the prompt stands at it.
 */
export function regionBoardStation(region: RegionMapDef): DistrictStationDef | null {
    if (!region.board) return null;
    const { x, y, labelKey } = region.board;
    return { key: REGION_BOARD_STATION, anchor: 'board', x, y, labelKey };
}

/**
 * What a region's board opens the bulletin board with: the region's postings
 * (`regionId`), or a place's own board (`board`), whose story quests are the
 * whole of what it posts (doc 71 §15 item 16).
 */
export function regionBoardDialogData(region: RegionMapDef): BulletinBoardDialogData {
    const place = region.board?.place;
    return place ? { board: place } : { regionId: region.regionId };
}

/** The station key of a region's trailhead. */
export const REGION_TRAILHEAD_STATION = 'trailhead';

/** The trailhead's walk-up name: the gate it opens ("Set Out Exploring"). */
export const REGION_TRAILHEAD_LABEL = 'story.region.trailhead.name';

/**
 * A region's trailhead as a station (`DistrictScene.districtStations`): a
 * signpost nobody keeps, or null on a map with none. Pressed, it opens Set
 * Out Exploring on the region (`RegionScene.openRegionGate`), and a run
 * chosen there is carried to the square, which starts it.
 */
export function regionTrailheadStation(region: RegionMapDef): DistrictStationDef | null {
    if (!region.trailhead) return null;
    const { x, y } = region.trailhead;
    return { key: REGION_TRAILHEAD_STATION, anchor: 'trailhead', x, y, labelKey: REGION_TRAILHEAD_LABEL };
}

/** The presence `zoneId` a region map sends. */
export function regionZoneId(regionId: string): string {
    return `region:${regionId}`;
}

const homeExit = { square: { to: Scenes.HubWorld, spawnOnArrival: 'region' } } as const;

/**
 * Every region map fills the view at every supported aspect, 16:9 through
 * a phone's 22:9 (owner playtest 2026-11-29: "the riven hours map isn't
 * cut correctly, there are two white bars going vertically on both sides
 * of the map"). They take the Friend Area camera (`devicePixelFitZoom`):
 * the zoom rises from the authored 3 until the painting covers the camera,
 * up to `BALANCE.zoneZoomCeiling`. The 688×384 paintings cover a desktop
 * at 3 and a phone at 4; Halfturn's 505×288 (below) a desktop at 4 and a
 * phone at 5. `painted-maps-cover.spec.ts` sweeps them.
 */
const REGION_FILLS_VIEW = true;

/**
 * Halfturn's painting (512×288) carries a near-white generator border:
 * columns 0–3 on the left and 509–511 on the right, every row. The camera
 * never shows them (`paintingViewRect`). Re-cut, the art would be 505×288
 * with no border, or a 512×288 with those columns painted; either lets this
 * go.
 */
export const HALFTURN_PAINTING_INSET = { left: 4, right: 3 } as const;

/** The lighthouse's lamp, world px on Saltlight: where the glow is drawn. */
export const SALTLIGHT_LAMP_POINT = { x: 590, y: 68 } as const;

/**
 * Saltlight (doc 68 §2.1, the Sealed Coast): the fishing hamlet under the
 * lighthouse. Its own painting (PixelLab, art pass 2, 2026-11-04),
 * `feature/region/saltlight.png`, with the cottages, shell stall, drying racks,
 * rowboats, jetty and the lighthouse on its islet painted in, so the map wears
 * no props; collision from a hand-drawn mask (`author:zone-collision`), the
 * stepping stones walkable out to the lighthouse. The road home leaves west.
 */
export const SALTLIGHT_MAP: RegionMapDef = {
    regionId: 'the-sealed-coast',
    descriptor: {
        key: Scenes.RegionSaltlight,
        lighting: {},
        mapJson: 'maps/region-saltlight.json',
        image: REGION_PAINTINGS[Scenes.RegionSaltlight],
        zoom: 3,
        wholeDevicePixelZoom: REGION_FILLS_VIEW,
        bgm: SPRING_BGM,
        presence: 'zone',
        placeKey: 'the-sealed-coast',
        spawnDefault: { x: 18, y: 137 },
        stationsOnMap: true,
        spawnFacings: { region: 'right' },
        exits: { ...homeExit, square: { ...homeExit.square, intent: 'left' } },
    },
    // The Alolan Spring, on the open sand west of the nets; Primarina keeps it.
    spring: { x: 180, y: 270, npcId: '0730', npcName: 'Primarina' },
    // On the sand in front of the cottages, east of the shell stall.
    board: { x: 322, y: 140, labelKey: REGION_BOARD_LABEL },
    // At the east end of the beach, past the boats, where the shore runs on.
    trailhead: { x: 444, y: 188 },
    pois: [
        {
            // Lanturn keeps the lighthouse from the water off its islet.
            id: 'lighthouse',
            anchor: 'lighthouse',
            npcs: [
                {
                    id: 'lanturn',
                    species: 'Lanturn',
                    dexNo: 171,
                    dx: -50,
                    dy: 36,
                    facing: 'right',
                    response: {
                        kind: 'talk',
                        lines: ['story.region.saltlight.lanturn.1', 'story.region.saltlight.lanturn.2'],
                    },
                },
            ],
        },
        {
            // Corsola minds the painted shell stall from the sand in front.
            id: 'shells',
            anchor: 'corsola',
            npcs: [
                {
                    id: 'corsola',
                    species: 'Corsola',
                    dexNo: 222,
                    facing: 'up',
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
            inspect: {
                label: { key: 'story.region.saltlight.boats.name' },
                response: { kind: 'talk', lines: ['story.region.saltlight.boats.1'], faceSpeaker: false },
            },
        },
    ],
};

/**
 * Skyreach (doc 68 §2.1, the Spine of the Sky): the waystation on the
 * mountain stair, its bell under the gate, the moss-roofed hut and the
 * lookout over the clouds. Its own painting (PixelLab, art pass 2,
 * 2026-11-04), `feature/region/skyreach.png`, bell and telescope painted in;
 * collision from a hand-drawn mask. The road home goes back down the stair.
 */
export const SKYREACH_MAP: RegionMapDef = {
    regionId: 'the-spine-of-the-sky',
    descriptor: {
        key: Scenes.RegionSkyreach,
        lighting: {},
        mapJson: 'maps/region-skyreach.json',
        image: REGION_PAINTINGS[Scenes.RegionSkyreach],
        zoom: 3,
        wholeDevicePixelZoom: REGION_FILLS_VIEW,
        bgm: CLIFF_BGM,
        presence: 'zone',
        placeKey: 'the-spine-of-the-sky',
        spawnDefault: { x: 345, y: 360 },
        stationsOnMap: true,
        spawnFacings: { region: 'up' },
        exits: { ...homeExit, square: { ...homeExit.square, intent: 'down' } },
    },
    // The Hisuian Spring, on the plaza's west flagstones by the hut; Wyrdeer keeps it.
    spring: { x: 300, y: 210, npcId: '0899', npcName: 'Wyrdeer' },
    // On the plaza's east flagstones, on the way to the lookout.
    board: { x: 406, y: 220, labelKey: REGION_BOARD_LABEL },
    // By the painted signposts at the plaza's north-east corner.
    trailhead: { x: 476, y: 164 },
    pois: [
        {
            // The waystation bell, which still rings (doc 68 §2.1).
            id: 'bell',
            anchor: 'bell',
            inspect: {
                label: { key: 'story.region.skyreach.bell.name' },
                response: { kind: 'talk', lines: ['story.region.skyreach.bell.1'], faceSpeaker: false },
            },
            npcs: [
                {
                    id: 'bronzong',
                    species: 'Bronzong',
                    dexNo: 437,
                    dx: 30,
                    dy: 48,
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
        image: REGION_PAINTINGS[Scenes.RegionHalfturn],
        zoom: 3,
        wholeDevicePixelZoom: REGION_FILLS_VIEW,
        paintingInset: HALFTURN_PAINTING_INSET,
        bgm: GARDEN_BGM,
        presence: 'zone',
        placeKey: 'the-riven-hours',
        spawnDefault: { x: 257, y: 236 },
        stationsOnMap: true,
        spawnFacings: { region: 'up' },
        exits: { ...homeExit, square: { ...homeExit.square, intent: 'up' } },
    },
    // On the green where the west lane leaves the road up from the ferry.
    board: { x: 224, y: 196, labelKey: REGION_BOARD_LABEL },
    // On the lane north-east of the sundial: the one open ground clear of
    // the townsfolk's prompts on this small map.
    trailhead: { x: 292, y: 92 },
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
function inspectAt(id: string, anchor: DistrictPoi['anchor'], nameKey: string, lineKey: string): DistrictPoi {
    return {
        id,
        anchor,
        inspect: {
            label: { key: nameKey },
            response: { kind: 'talk', lines: [lineKey], faceSpeaker: false },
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
        image: REGION_PAINTINGS[Scenes.RegionObservatory],
        zoom: 3,
        wholeDevicePixelZoom: REGION_FILLS_VIEW,
        bgm: SNOW_BGM,
        presence: 'zone',
        placeKey: 'the-northern-reach',
        spawnDefault: { x: 24, y: 204 },
        stationsOnMap: true,
        spawnFacings: { region: 'right' },
        exits: { ...homeExit, square: { ...homeExit.square, intent: 'left' } },
    },
    // On the snow where the west path opens into the camp.
    board: { x: 102, y: 212, labelKey: REGION_BOARD_LABEL },
    // Where the east path leaves the camp.
    trailhead: { x: 676, y: 204 },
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
        inspectAt('telescope', 'telescope', 'story.region.observatory.telescope.name', 'story.region.observatory.telescope.1'),
        inspectAt('kettle', 'tents', 'story.region.observatory.kettle.name', 'story.region.observatory.kettle.1'),
        inspectAt('pond', 'pier', 'story.region.observatory.pond.name', 'story.region.observatory.pond.1'),
        inspectAt('stair', 'stair', 'story.region.observatory.stair.name', 'story.region.observatory.stair.1'),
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
        image: REGION_PAINTINGS[Scenes.RegionHarrowfield],
        zoom: 3,
        wholeDevicePixelZoom: REGION_FILLS_VIEW,
        bgm: FOREST_BGM,
        presence: 'zone',
        placeKey: 'the-hollow-crown',
        spawnDefault: { x: 20, y: 188 },
        stationsOnMap: true,
        spawnFacings: { region: 'right' },
        exits: { ...homeExit, square: { ...homeExit.square, intent: 'left' } },
    },
    // The Galarian Spring, in the field east of the old stone; Eldegoss keeps it.
    spring: { x: 330, y: 320, npcId: '0830', npcName: 'Eldegoss' },
    // On the green north of the village road, under the cottages.
    board: { x: 236, y: 174, labelKey: REGION_BOARD_LABEL },
    // On the village road, east, where it turns down to the fields.
    trailhead: { x: 476, y: 196 },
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
        inspectAt('barn', 'barn', 'story.region.harrowfield.barn.name', 'story.region.harrowfield.barn.1'),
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
        image: REGION_PAINTINGS[Scenes.RegionLastlight],
        zoom: 3,
        wholeDevicePixelZoom: REGION_FILLS_VIEW,
        bgm: CANYON_BGM,
        presence: 'zone',
        placeKey: 'the-worlds-edge',
        spawnDefault: { x: 22, y: 124 },
        stationsOnMap: true,
        spawnFacings: { region: 'right' },
        exits: { ...homeExit, square: { ...homeExit.square, intent: 'left' } },
    },
    // Kirlia's board (doc 71 §15 item 16), painted by the hut: the region's
    // board is that one, so it wears no prop. It carries the Loyal Three's
    // two quests from A4-2a; before that, and once they are taken, it says
    // what the prop used to (`story.region.lastlight.board.1`, the board's
    // empty line).
    board: { x: 183, y: 112, labelKey: 'story.region.lastlight.board.name', painted: true, place: 'lastlight' },
    // On the cliff road, on the way out to the lamp.
    trailhead: { x: 396, y: 156 },
    pois: [
        inspectAt('lamp', 'lamp', 'story.region.lastlight.lamp.name', 'story.region.lastlight.lamp.1'),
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

/**
 * Evensong's lamps (doc 71 A4-7c: "a lamp for every name that is gone, door
 * by door"): the iron posts painted at the doors of the lane, three on each
 * side, and the two lanterns on the tower's plaza. The painting carries the
 * posts; this is where each lantern's flame is, read off
 * `feature/region/evensong.png` (688×384), and the post's foot below it.
 * They light through the town's `LampLightLayer` (`EvensongScene`): each comes
 * on at its own seeded moment as dusk falls, so the lane lights door by door,
 * burns through the night and is out by day.
 */
export const EVENSONG_LAMPS: readonly LampLightDef[] = [
    // The north row, beside the doors of the three houses east of the bakery (the blue step's is the middle one).
    { id: 'north-w', x: 303, y: 182, light: { x: 298, y: 157 } },
    { id: 'north-step', x: 400, y: 182, light: { x: 400, y: 157 } },
    { id: 'north-e', x: 485, y: 182, light: { x: 485, y: 157 } },
    // The south row, between the dark houses.
    { id: 'south-w', x: 205, y: 230, light: { x: 205, y: 205 } },
    { id: 'south-mid', x: 300, y: 230, light: { x: 300, y: 205 } },
    { id: 'south-e', x: 403, y: 230, light: { x: 403, y: 205 } },
    // The tower's two lanterns, at its door and by the crate on its plaza.
    { id: 'tower-door', x: 560, y: 204, light: { x: 560, y: 197 } },
    { id: 'tower-plaza', x: 604, y: 230, light: { x: 604, y: 224 } },
];

/**
 * Evensong (doc 71 A4-7c, §15 item 14): the Partner's town after the
 * epilogue, back on the map without its lost years. Not a `REGIONS` row (it
 * has no dungeons, no postings and no place on the gate's strip), so it keeps
 * no board, trailhead or Spring; its name is a story place's
 * (`story-places.ts`). Its own painting (PixelLab, 2026-12-15,
 * `docs/reference/region-paintings/`), at dusk; collision from a hand mask.
 * The lane comes in from the square on the left.
 *
 * Its people are the scene's, now living here: Slurpuff at the bakery door,
 * someone small (a Togekiss now, doc 71 §17 Q1) on the blue step, Whiscash
 * on the bench by the river and Chime at the tower's door. The Darkrai on
 * the hill road is not staged: it "comes no closer". The tower sings
 * "Goodnight" at every dusk (`duskBgm`); the rest of the day is the evening
 * theme the scene opens on, and the night the town's own.
 */
export const EVENSONG_MAP: RegionMapDef = {
    regionId: EVENSONG_PLACE_ID,
    descriptor: {
        key: Scenes.RegionEvensong,
        lighting: {},
        mapJson: 'maps/region-evensong.json',
        image: REGION_PAINTINGS[Scenes.RegionEvensong],
        zoom: 3,
        wholeDevicePixelZoom: REGION_FILLS_VIEW,
        bgm: STORY_BGM.endOfDay,
        duskBgm: BOSS_ENDING_BGM.goodnight,
        nightBgm: NIGHT_TOWN_BGM,
        presence: 'zone',
        placeKey: EVENSONG_PLACE_ID,
        spawnDefault: { x: 20, y: 188 },
        stationsOnMap: true,
        spawnFacings: { region: 'right' },
        exits: { ...homeExit, square: { ...homeExit.square, intent: 'left' } },
    },
    pois: [
        {
            id: 'bakery',
            anchor: 'bakery',
            npcs: [{
                id: 'slurpuff', species: 'Slurpuff', dexNo: 685, dx: 16, facing: 'down',
                response: { kind: 'talk', lines: ['story.region.evensong.slurpuff.1', 'story.region.evensong.slurpuff.2'] },
            }],
        },
        {
            id: 'step',
            anchor: 'step',
            npcs: [{
                id: 'someone-small', species: 'Togekiss', dexNo: 468, facing: 'down',
                response: { kind: 'talk', lines: ['story.region.evensong.small.1', 'story.region.evensong.small.2'] },
            }],
        },
        {
            id: 'river',
            anchor: 'river',
            npcs: [{
                id: 'whiscash', species: 'Whiscash', dexNo: 340, facing: 'down',
                response: { kind: 'talk', lines: ['story.region.evensong.whiscash.1', 'story.region.evensong.whiscash.2'] },
            }],
        },
        {
            id: 'tower',
            anchor: 'tower',
            npcs: [{
                id: 'chime', species: 'Chimecho', dexNo: 358, facing: 'down',
                response: { kind: 'talk', lines: ['story.region.evensong.chime.1', 'story.region.evensong.chime.2'] },
            }],
        },
        // One of the lamps at the doors, on the lane in front of the north row's west house.
        inspectAt('lamps', { x: 320, y: 196 }, 'story.region.evensong.lamp.name', 'story.region.evensong.lamp.1'),
    ],
};

export const REGION_MAPS: readonly RegionMapDef[] = [
    SALTLIGHT_MAP,
    SKYREACH_MAP,
    HALFTURN_MAP,
    OBSERVATORY_MAP,
    HARROWFIELD_MAP,
    LASTLIGHT_MAP,
    EVENSONG_MAP,
];
