import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import GUILD_HALL from '../../../../../../public/maps/guild-hall.json';
import GUILD_HALL_OBSTACLES from '../../../../../testing/fixtures/guild-hall-obstacles.json';
import { readDistrictMap, type TiledMapJson } from '../../../../core/scenes/district-kit/district-map';
import { arrivalPoint, districtCacheKey, districtExitRects } from '../../../../core/scenes/district-kit/district-descriptor';
import { DISTRICT_DEPTHS } from '../../../../core/scenes/district-kit/district-plumbing';
import { districtTexturePrefixes } from '../../../../shared/lib/rendering/district-texture-budget';
import { ZONE_REGISTRY } from '../../../../shared/config/zones/zone-registry';
import { Scenes } from '../../../../shared/enums/scenes';
import { LOADING_PLACE_KEYS, loadingTitleFor } from '../../../../shared/config/loading-titles';
import { presenceForScene, sceneEscOpensMenu, sceneHasHubMenu, sceneHasTownClock } from '../../../../shared/config/scene-registry';
import { GUILD_HALL_PLACE_KEY, TOWN_PLACE_LABEL_KEYS } from '../../../multiplayer/lib/location-label';
import {
    GUILD_DEX_NOS,
    GUILD_INTERIOR_MARKS,
    GUILD_INTERIOR_ROOM,
    GUILD_INTERIOR_ZONE,
} from '../hub-world/guild-induction-cutscene';
import { NORTH_DESCRIPTOR } from './guild-grounds-stations';
import {
    GUILD_HALL_DESCRIPTOR,
    GUILD_HALL_IMAGE,
    GUILD_HALL_NAMES_MARKS,
    GUILD_HALL_STATIONS,
    GUILD_HALL_ZONE_ID,
    SENTRET_GREETINGS,
} from './guild-hall-stations';
import {
    drawGuildHallStairFoot,
    GUILD_HALL_LADDER,
    GUILD_HALL_STAIR_FOOT,
    GUILD_HALL_STAIR_FOOT_TEXTURE,
    queueGuildHallStairFoot,
    type PaintingOverlayArt,
    type StairFootImage,
    type StairFootScene,
} from './guild-hall-stair-foot';
import { HUB_DESCRIPTOR } from '../hub-world/square-stations';
import { SQUARE_GUILD_STAIRS_ARRIVAL, SQUARE_V5_GUILD_STAIRS } from '../hub-world/square-guild-stairs';
import { v5Stations } from '../hub-world/square-v5-layout';

/**
 * The guild hall (R83): the induction's room, walkable, down the guild's
 * stairs in the square (doc 87 §3). The map is read here the way the scene reads it
 * (`readDistrictMap`, `arrivalPoint`, `districtExitRects`, the pure halves of
 * `mountDistrictMap`); whether its stations can be WALKED to is
 * `district-station-reach.spec.ts`'s, over the frozen collider fixture.
 */

const hall = readDistrictMap(GUILD_HALL as unknown as TiledMapJson);

function packValue(lang: string, key: string): unknown {
    const pack = JSON.parse(readFileSync(resolve('public/i18n', `${lang}.json`), 'utf8')) as Record<string, unknown>;
    return key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], pack);
}

describe('the guild hall is the induction room (R83)', () => {
    it("draws the induction's own painting, 1:1, and loads the image its map names", () => {
        const row = ZONE_REGISTRY.find(entry => entry.slug === GUILD_INTERIOR_ZONE)!;
        expect(GUILD_HALL_IMAGE).toBe(row.image);
        expect(GUILD_HALL_DESCRIPTOR.image).toBe(GUILD_HALL_IMAGE);
        expect(hall.belowImage).toBe(GUILD_HALL_IMAGE);
        expect(GUILD_HALL_DESCRIPTOR.mapJson).toBe('maps/guild-hall.json');
        // The painting's own size (`guild-induction-cutscene.spec.ts` measures
        // the room inside it), drawn at the town's zoom.
        expect([hall.widthPx, hall.heightPx]).toEqual([696, 456]);
        expect(GUILD_HALL_DESCRIPTOR.zoom).toBe(3);
        // An interior: no outdoor lighting cycle.
        expect(GUILD_HALL_DESCRIPTOR.lighting).toBeUndefined();
    });

    it('keeps every collider and point inside the room the painting draws', () => {
        expect(hall.colliders.length).toBeGreaterThan(0);
        const room = GUILD_INTERIOR_ROOM;
        for (const station of hall.stations) {
            expect(station.x, station.name).toBeGreaterThan(room.x);
            expect(station.x, station.name).toBeLessThan(room.x + room.width);
            expect(station.y, station.name).toBeGreaterThan(room.y);
            expect(station.y, station.name).toBeLessThan(room.y + room.height);
        }
    });

    it('anchors every station to a point on the map, Sentret on its induction mark', () => {
        for (const station of GUILD_HALL_STATIONS) {
            const anchor = hall.anchors.get(station.anchor);
            expect(anchor, station.key).toEqual({ x: station.x, y: station.y });
        }
        const clerk = GUILD_HALL_STATIONS.find(station => station.key === 'clerk')!;
        expect({ x: clerk.x, y: clerk.y }).toEqual(GUILD_INTERIOR_MARKS.clerk);
        expect(clerk.npcName).toBe('Sentret');
        // The induction's clerk, the same species the scene stages there.
        expect(Number(clerk.npcId)).toBe(161);
        expect(GUILD_DEX_NOS).toContain(161);
    });

    it('keeps the floor for Sentret: Ampharos has no station in the hall (doc 87 §3.2)', () => {
        // He keeps his desk in the square and comes in only in scenes.
        expect(GUILD_HALL_STATIONS.map(station => station.key).sort()).toEqual(['clerk', 'guildRoll', 'noticeboard']);
        expect(GUILD_HALL_STATIONS.some(station => station.npcName === 'Ampharos')).toBe(false);
        expect(hall.anchors.has('ampharos')).toBe(false);
    });

    it("Sentret's greetings point out both boards on the back wall", () => {
        expect(SENTRET_GREETINGS).toHaveLength(3);
        for (const key of SENTRET_GREETINGS) {
            const line = packValue('en', key) as string;
            expect(line, key).toMatch(/left/i);
            expect(line, key).toMatch(/right/i);
        }
    });

    it('keeps the Guild Roll on the right-hand board, the Team Log board\'s twin (doc 87 §6)', () => {
        const left = GUILD_HALL_STATIONS.find(station => station.key === 'noticeboard')!;
        const right = GUILD_HALL_STATIONS.find(station => station.key === 'guildRoll')!;
        // Same height on the back wall, across the ladder from the Team Log.
        expect(right.y).toBe(left.y);
        expect(right.x).toBeGreaterThan(GUILD_INTERIOR_MARKS.master.x);
        expect(left.x).toBeLessThan(GUILD_INTERIOR_MARKS.master.x);
        // A board, not a keeper: nobody stands there to swap with.
        expect(right.npcId).toBeUndefined();
        expect(right.swappable).toBeUndefined();
    });

    it('greets in all three languages, and names the board and the hall in them', () => {
        const keys = [
            ...SENTRET_GREETINGS,
            ...GUILD_HALL_STATIONS.map(station => station.labelKey!),
            LOADING_PLACE_KEYS[Scenes.GuildHall]!,
            TOWN_PLACE_LABEL_KEYS[GUILD_HALL_PLACE_KEY],
        ];
        for (const lang of ['en', 'es', 'ja']) {
            for (const key of keys) expect(typeof packValue(lang, key), `${lang}: ${key}`).toBe('string');
        }
        expect(loadingTitleFor(Scenes.GuildHall)).toEqual({ place: { key: 'story.loading.place.guildHall' } });
    });
});

describe('the stairs lead in and back out (R83, doc 87 §3)', () => {
    it('arriving down the stairs stands on the spawn at the front, looking in', () => {
        const { spawn, facing } = arrivalPoint(GUILD_HALL_DESCRIPTOR, hall, Scenes.HubWorld);
        expect(spawn).toEqual(hall.anchors.get('spawn'));
        expect(spawn).toEqual(GUILD_HALL_DESCRIPTOR.spawnDefault);
        expect(facing).toBe('up');
    });

    it('walks down off the front of the hall, up the stairs to the square (doc 87 §3.2)', () => {
        const exit = GUILD_HALL_DESCRIPTOR.exits['grounds'];
        expect(exit.to).toBe(Scenes.HubWorld);
        expect(exit.intent).toBe('down');
        // The map's own rect, the descriptor's fallback the same one.
        const rects = districtExitRects(GUILD_HALL_DESCRIPTOR, hall);
        expect(rects.get('grounds')).toEqual(hall.exits.get('grounds'));
        expect(hall.exits.get('grounds')).toEqual(exit.rect);
        // Below the spawn, and the spawn not inside it.
        const spawn = hall.anchors.get('spawn')!;
        const rect = exit.rect!;
        expect(rect.y).toBeGreaterThan(spawn.y);
        expect(spawn.x).toBeGreaterThanOrEqual(rect.x);
        expect(spawn.x).toBeLessThanOrEqual(rect.x + rect.w);
    });

    it("the square stands the player at the stairs' top, facing out into it, on each square's own point", () => {
        const back = GUILD_HALL_DESCRIPTOR.exits['grounds'].spawnOnArrival;
        expect(back).toBe(Scenes.GuildHall);
        // The shipped square (no map point by that name): on the gate road a step north of the station.
        expect(HUB_DESCRIPTOR.spawns?.[back]).toBe('guild-stairs-arrival');
        expect(HUB_DESCRIPTOR.spawnFallbacks?.[back]).toEqual(SQUARE_GUILD_STAIRS_ARRIVAL);
        expect(HUB_DESCRIPTOR.spawnFacings?.[back]).toBe('up');
        // v5 (and v4): the stair head the square places from code.
        const stations = v5Stations({ stations: {} });
        expect(stations['stairs']).toEqual(SQUARE_V5_GUILD_STAIRS);
    });

    it("coming down the stairs from the square lands on the hall's spawn at their foot, and nothing comes in from the Grounds", () => {
        const { spawn, facing } = arrivalPoint(GUILD_HALL_DESCRIPTOR, hall, Scenes.HubWorld);
        expect(spawn).toEqual(hall.anchors.get('spawn'));
        expect(facing).toBe('up');
        // The Grounds' door is the post office's since G-5 (doc 87 §2): the
        // hall has one way in, the stairs, and the Grounds no row for it.
        expect(Object.keys(GUILD_HALL_DESCRIPTOR.spawns ?? {})).toEqual([Scenes.HubWorld]);
        expect(NORTH_DESCRIPTOR.spawns?.[Scenes.GuildHall]).toBeUndefined();
        expect(NORTH_DESCRIPTOR.spawnFallbacks?.[Scenes.GuildHall]).toBeUndefined();
    });
});

describe('the hall is a town map (R83)', () => {
    it('has the menu, Escape, the clock, and a zone presence of its own', () => {
        expect(sceneHasHubMenu(Scenes.GuildHall)).toBe(true);
        expect(sceneEscOpensMenu(Scenes.GuildHall)).toBe(true);
        expect(sceneHasTownClock(Scenes.GuildHall)).toBe(true);
        expect(presenceForScene(Scenes.GuildHall)).toBe('zone');
        expect(GUILD_HALL_DESCRIPTOR.presence).toBe('zone');
        expect(GUILD_HALL_DESCRIPTOR.placeKey).toBe(GUILD_HALL_PLACE_KEY);
        // Not a region's `region:<id>` and not a friend area's slug.
        expect(GUILD_HALL_ZONE_ID).not.toMatch(/^region:/);
        expect(ZONE_REGISTRY.some(row => row.slug === GUILD_HALL_ZONE_ID)).toBe(false);
    });
});

describe("the stairs' foot in the ladder alcove (doc 87 §3.5.4)", () => {
    const published: PaintingOverlayArt = { ...GUILD_HALL_STAIR_FOOT, shipped: true };

    /** The hall's scene as the foot sees it: its loader, its textures, and what it adds. */
    function stage(held: boolean) {
        const textures = new Set(held ? [GUILD_HALL_STAIR_FOOT_TEXTURE] : []);
        const image: StairFootImage & { origin?: [number, number]; depth?: number } = {
            setOrigin(x, y) {
                image.origin = [x, y];
                return image;
            },
            setDepth(depth) {
                image.depth = depth;
                return image;
            },
        };
        const scene = {
            textures: { exists: (key: string) => textures.has(key) },
            load: { image: vi.fn<(key: string, url: string) => unknown>() },
            add: { image: vi.fn<(x: number, y: number, key: string) => StairFootImage>(() => image) },
        } satisfies StairFootScene;
        return { scene, image };
    }

    it('waits on the upload: until it is published nothing is asked for or drawn, and the painting stands as it is', () => {
        expect(GUILD_HALL_STAIR_FOOT.file).toBe('feature/district/guild-hall-stair-foot.png');
        expect(GUILD_HALL_STAIR_FOOT.shipped).toBe(false);
        const { scene } = stage(false);
        expect(queueGuildHallStairFoot(scene, path => `https://cdn.test/${path}`)).toBe(false);
        expect(scene.load.image).not.toHaveBeenCalled();
        expect(drawGuildHallStairFoot(scene)).toBeNull();
        expect(scene.add.image).not.toHaveBeenCalled();
    });

    it('once published, loads its sheet as the hall\'s own art and lays it over the painting, under everyone', () => {
        const { scene } = stage(false);
        expect(queueGuildHallStairFoot(scene, path => `https://cdn.test/${path}`, published)).toBe(true);
        expect(scene.load.image).toHaveBeenCalledWith(GUILD_HALL_STAIR_FOOT_TEXTURE, 'https://cdn.test/feature/district/guild-hall-stair-foot.png');
        // In the hall's texture namespace, so the budget sweep counts it as this map's.
        const prefixes = districtTexturePrefixes(districtCacheKey(GUILD_HALL_DESCRIPTOR));
        expect(prefixes.some(prefix => GUILD_HALL_STAIR_FOOT_TEXTURE.startsWith(prefix))).toBe(true);

        const loaded = stage(true);
        expect(drawGuildHallStairFoot(loaded.scene, published)).toBe(loaded.image);
        expect(loaded.scene.add.image).toHaveBeenCalledWith(306, 28, GUILD_HALL_STAIR_FOOT_TEXTURE);
        expect(loaded.image.origin).toEqual([0, 0]);
        // Over the painting, under the props and every body that stands.
        expect(loaded.image.depth).toBe(DISTRICT_DEPTHS.patch);
        expect(loaded.image.depth).toBeGreaterThan(DISTRICT_DEPTHS.below);
        expect(loaded.image.depth).toBeLessThan(DISTRICT_DEPTHS.prop);
        // Held already (a second visit): nothing fetched again.
        expect(queueGuildHallStairFoot(loaded.scene, path => path, published)).toBe(false);
        expect(loaded.scene.load.image).not.toHaveBeenCalled();
    });

    it('draws nothing when its published sheet failed to load: the ladder, never a missing-texture box', () => {
        const { scene } = stage(false);
        expect(drawGuildHallStairFoot(scene, published)).toBeNull();
        expect(scene.add.image).not.toHaveBeenCalled();
    });

    it("hides the painting's ladder: the sheet covers it, top to foot, inside the alcove (x 306 to 360)", () => {
        const { x, y, size } = GUILD_HALL_STAIR_FOOT;
        const ladder = GUILD_HALL_LADDER;
        expect(x).toBe(306);
        expect(x + size.w).toBe(360);
        expect(ladder.x).toBeGreaterThanOrEqual(x);
        expect(ladder.y).toBeGreaterThanOrEqual(y);
        expect(ladder.x + ladder.w).toBeLessThanOrEqual(x + size.w);
        expect(ladder.y + ladder.h).toBeLessThanOrEqual(y + size.h);
        // On the painting, and on the room's back wall above Ampharos's mark at the alcove's foot.
        expect(x + size.w).toBeLessThanOrEqual(hall.widthPx);
        expect(y + size.h).toBeLessThanOrEqual(GUILD_HALL_NAMES_MARKS.ampharos.at.y);
    });

    it('is art only: it lies inside the walled-off back of the room, so the obstacle fixture is unchanged', () => {
        const { x, y, size } = GUILD_HALL_STAIR_FOOT;
        // The fixture is the map's colliders, frozen: one solid rect holds the whole sheet.
        expect(GUILD_HALL_OBSTACLES.source).toBe('public/maps/guild-hall.json');
        expect([GUILD_HALL_OBSTACLES.mapWidth, GUILD_HALL_OBSTACLES.mapHeight]).toEqual([hall.widthPx, hall.heightPx]);
        const holding = GUILD_HALL_OBSTACLES.colliders.filter(
            rect => rect.x <= x && rect.y <= y && rect.x + rect.w >= x + size.w && rect.y + rect.h >= y + size.h,
        );
        expect(holding).toEqual([{ kind: 'rect', x: 0, y: 0, w: 696, h: 184 }]);
        // No station, spawn or exit of the hall is under it.
        const inside = (point: { x: number; y: number }) =>
            point.x >= x && point.x < x + size.w && point.y >= y && point.y < y + size.h;
        expect(GUILD_HALL_STATIONS.filter(station => inside(station))).toEqual([]);
        expect(inside(GUILD_HALL_DESCRIPTOR.spawnDefault)).toBe(false);
        const exit = GUILD_HALL_DESCRIPTOR.exits['grounds'].rect!;
        expect(exit.y).toBeGreaterThan(y + size.h);
    });
});
