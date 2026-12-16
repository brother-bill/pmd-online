import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import NORTH from '../../../../../../public/maps/north.json';
import GUILD_HALL from '../../../../../../public/maps/guild-hall.json';
import { readDistrictMap, type TiledMapJson } from '../../../../core/scenes/district-kit/district-map';
import { arrivalPoint, districtExitRects } from '../../../../core/scenes/district-kit/district-descriptor';
import { ZONE_REGISTRY } from '../../../../shared/config/zones/zone-registry';
import { BALANCE } from '../../../../shared/config/balance.config';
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
import { NORTH_DESCRIPTOR, NORTH_STATIONS } from './guild-grounds-stations';
import {
    GUILD_HALL_DESCRIPTOR,
    GUILD_HALL_IMAGE,
    GUILD_HALL_STATIONS,
    GUILD_HALL_ZONE_ID,
    SENTRET_GREETINGS,
} from './guild-hall-stations';
import { HUB_DESCRIPTOR } from '../hub-world/square-stations';
import { SQUARE_GUILD_STAIRS_ARRIVAL, SQUARE_V5_GUILD_STAIRS } from '../hub-world/square-guild-stairs';
import { v5Stations } from '../hub-world/square-v5-layout';

/**
 * The guild hall (R83): the induction's room, walkable, behind the Guild
 * Grounds' tree-hut door. The map is read here the way the scene reads it
 * (`readDistrictMap`, `arrivalPoint`, `districtExitRects`, the pure halves of
 * `mountDistrictMap`); whether its stations can be WALKED to is
 * `district-station-reach.spec.ts`'s, over the frozen collider fixture.
 */

const hall = readDistrictMap(GUILD_HALL as unknown as TiledMapJson);
const north = readDistrictMap(NORTH as unknown as TiledMapJson);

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

describe('the tree-hut door leads in and back out (R83)', () => {
    it('arriving from the Guild Grounds stands on the spawn at the front, looking in', () => {
        const { spawn, facing } = arrivalPoint(GUILD_HALL_DESCRIPTOR, hall, Scenes.DistrictNorth);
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

    it('coming down the stairs from the square, or through the door, lands on the hall\'s spawn at their foot', () => {
        for (const from of [Scenes.HubWorld, Scenes.DistrictNorth]) {
            const { spawn, facing } = arrivalPoint(GUILD_HALL_DESCRIPTOR, hall, from);
            expect(spawn).toEqual(hall.anchors.get('spawn'));
            expect(facing).toBe('up');
        }
    });

    it('the Grounds still put a player who came out of the door outside it, out of its prompt, facing away', () => {
        const back = GUILD_HALL_DESCRIPTOR.exits['grounds'].spawnOnArrival;
        expect(back).toBe(Scenes.GuildHall);
        const { spawn, facing } = arrivalPoint(NORTH_DESCRIPTOR, north, back);
        expect(spawn).toEqual(NORTH_DESCRIPTOR.spawnFallbacks![back]);
        expect(spawn).not.toEqual(NORTH_DESCRIPTOR.spawnDefault);
        expect(facing).toBe('down');
        const door = north.anchors.get(NORTH_STATIONS.find(station => station.key === 'guildhall')!.anchor)!;
        expect(spawn.y).toBeGreaterThan(door.y);
        // Out of every station's walk-up radius: a press held from the hall
        // must not walk straight back in, nor into the quiz tent beside it.
        for (const station of NORTH_STATIONS) {
            const at = north.anchors.get(station.anchor)!;
            expect(Math.hypot(spawn.x - at.x, spawn.y - at.y), station.key).toBeGreaterThanOrEqual(
                BALANCE.walkUpPromptRadiusPx,
            );
        }
        // Named for a re-cut of `north.json` to honour, as the quiz tent's is.
        expect(north.anchors.has(NORTH_DESCRIPTOR.spawns![back])).toBe(false);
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
