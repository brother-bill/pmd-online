import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { BALANCE } from '../../../shared/config/balance.config';
import { CAMPS } from '../../../shared/config/terrain-registry';
import { ZONE_REGISTRY } from '../../../shared/config/zones/zone-registry';
import { Scenes } from '../../../shared/enums/scenes';
import { HUB_DESCRIPTOR } from '../../../features/town/scenes/hub-world/square-stations';
import { REGION_MAPS } from '../../../features/town/scenes/region/region-maps';
import { zoneDescriptor } from './zone-descriptor';
import type { DistrictDescriptor, DistrictExit } from './district-descriptor';
import {
    EXIT_ARROWS,
    exitChevronLanes,
    exitChevronRows,
    exitChevronTips,
    exitDirection,
    exitDirectionKey,
    exitNameOfPromptKey,
    exitPathRect,
    exitPromptKey,
    exitPromptPoint,
    exitSigns,
    isExitPromptKey,
} from './district-exit-signs';
import type { ExitSign } from './district-exit-signs';
import { readDistrictMap } from './district-map';
import type { MapRect, TiledMapJson } from './district-map';
import { NORTH_DESCRIPTOR } from '../../../features/town/scenes/district/guild-grounds-stations';
import { SOUTH_DESCRIPTOR } from '../../../features/town/scenes/district/landing-stations';

/**
 * Every way out of every outdoor map is drawn and named (owner playtest
 * 2026-11-13: "I can't tell how to return to the pokemon square on the right
 * side since the hitbox is hard to tell since its invisible").
 *
 * What was seen before the fix, from these same maps: the Guild Grounds'
 * road to the square is a 96×16 trigger on the map's bottom row behind a
 * tree band, and every camp's road home is an 8 px strip against its tree
 * wall (the Forest's is 8×16 at x 383 of a 504 px clearing, with no path in
 * the painting at all). Nothing drew any of them.
 *
 * The signs are built from the exit rects the overlap fires on, exactly as
 * `mountDistrictMap` resolves them, over the real `public/maps/*.json`, so
 * the table here is every exit a player can take.
 */

const APP_ROOT = ['.', 'apps/pmd-online']
    .map(path => join(process.cwd(), path))
    .find(root => existsSync(join(root, 'public/maps/north.json')))!;
const EN = JSON.parse(readFileSync(join(APP_ROOT, 'public/i18n/en.json'), 'utf8')) as Record<string, unknown>;

function en(key: string): string | undefined {
    let node: unknown = EN;
    for (const part of key.split('.')) node = (node as Record<string, unknown> | undefined)?.[part];
    return typeof node === 'string' ? node : undefined;
}

function mapJson(descriptor: DistrictDescriptor): TiledMapJson {
    return JSON.parse(readFileSync(join(APP_ROOT, 'public', descriptor.mapJson), 'utf8')) as TiledMapJson;
}

/** The exits a scene puts in play, as `mountDistrictMap` (and the zone's `onMapRead`) resolve them. */
function mounted(descriptor: DistrictDescriptor, options: { everyMapExit?: boolean } = {}) {
    const data = readDistrictMap(mapJson(descriptor));
    const exits: Record<string, DistrictExit> = { ...descriptor.exits };
    const rects = new Map<string, MapRect>();
    for (const [name, exit] of Object.entries(descriptor.exits)) {
        const rect = data.exits.get(name) ?? exit.rect;
        if (rect) rects.set(name, rect);
    }
    if (options.everyMapExit) {
        for (const [name, rect] of data.exits) {
            exits[name] ??= descriptor.exits['square'];
            rects.set(name, rect);
        }
    }
    const map = { width: data.widthPx, height: data.heightPx };
    return { data, exits, rects, map, signs: exitSigns(exits, rects, map) };
}

const TOWN: [string, DistrictDescriptor][] = [
    ['Pokémon Square', HUB_DESCRIPTOR],
    ['the Guild Grounds', NORTH_DESCRIPTOR],
    ['the Landing', SOUTH_DESCRIPTOR],
    ...CAMPS.map(camp => [`the West Road on the ${camp.id} camp`, camp.descriptor] as [string, DistrictDescriptor]),
    ...REGION_MAPS.map(region => [`the ${region.regionId} region map`, region.descriptor] as [string, DistrictDescriptor]),
];
const ZONES: [string, DistrictDescriptor][] = ZONE_REGISTRY
    .filter(row => existsSync(join(APP_ROOT, 'public/maps', `zone-${row.slug}.json`)))
    .map(row => [`the ${row.slug} friend area`, zoneDescriptor(row)]);

function inside(inner: MapRect, outer: { width: number; height: number }): boolean {
    return inner.x >= 0 && inner.y >= 0 && inner.x + inner.w <= outer.width && inner.y + inner.h <= outer.height;
}

/** The path patch touches the trigger on the side a walker comes from. */
function leadsIn(sign: ExitSign): boolean {
    const { trigger: t, path: p } = sign;
    switch (sign.dir) {
        case 'right': return p.x + p.w === t.x;
        case 'left': return p.x === t.x + t.w;
        case 'down': return p.y + p.h === t.y;
        case 'up': return p.y === t.y + t.h;
    }
}

describe('every exit on every outdoor map has a sign', () => {
    it.each([...TOWN, ...ZONES])('%s', (_name, descriptor) => {
        const everyMapExit = descriptor.key === Scenes.Zone;
        const { rects, signs, map } = mounted(descriptor, { everyMapExit });
        expect(rects.size, 'a map with no way out').toBeGreaterThan(0);
        // One sign per distinct road: two names on one rect bound for one place are one road.
        const distinct = new Set([...rects.values()].map(r => `${r.x},${r.y},${r.w},${r.h}`));
        expect(signs).toHaveLength(distinct.size);
        for (const sign of signs) {
            // (3) What is drawn is exactly what fires.
            expect(sign.trigger).toEqual(rects.get(sign.name));
            // (1) A road patch into it, inside the map, at least a walker wide.
            expect(inside(sign.path, map), `${sign.name}'s patch leaves the map`).toBe(true);
            expect(sign.path.w * sign.path.h).toBeGreaterThan(0);
            expect(leadsIn(sign), `${sign.name}'s patch does not lead into its trigger`).toBe(true);
            // (2) Named after the place the curtain names, in English at least.
            expect(en(sign.placeKey), sign.placeKey).toBeTruthy();
        }
    });

    it('takes the walking intent where the exit has one', () => {
        for (const [, descriptor] of TOWN) {
            for (const sign of mounted(descriptor).signs) {
                const intent = descriptor.exits[sign.name]?.intent;
                if (intent) expect(sign.dir).toBe(intent);
            }
        }
    });

    it('offers the prompt from anywhere on the road patch (the walk-up radius reaches the trigger)', () => {
        for (const [, descriptor] of TOWN) {
            for (const sign of mounted(descriptor).signs) {
                const { path } = sign;
                for (const [x, y] of [[path.x, path.y], [path.x + path.w, path.y + path.h], [path.x + path.w / 2, path.y + path.h / 2]]) {
                    const at = exitPromptPoint(sign, x, y);
                    expect(Math.hypot(at.x - x, at.y - y)).toBeLessThan(BALANCE.walkUpPromptRadiusPx);
                }
            }
        }
    });
});

describe('the two exits the owner could not find (playtest 2026-11-13)', () => {
    it('the Guild Grounds: the road south to Pokémon Square, pointing down', () => {
        const [sign] = mounted(NORTH_DESCRIPTOR).signs;
        expect(sign).toMatchObject({ name: 'hub', to: Scenes.HubWorld, dir: 'down', trigger: { x: 112, y: 680, w: 96, h: 16 } });
        expect(sign.path).toEqual({ x: 112, y: 640, w: 96, h: 40 });
        expect(en(sign.placeKey)).toBe('Pokémon Square');
        expect(EXIT_ARROWS[sign.dir]).toBe('↓');
    });

    it.each(CAMPS.map(camp => [camp.id, camp.descriptor] as const))('the West Road on the %s camp: east, to Pokémon Square', (_id, descriptor) => {
        const { signs, data } = mounted(descriptor);
        expect(signs).toHaveLength(1);
        const [sign] = signs;
        expect(sign).toMatchObject({ name: 'hub', to: Scenes.HubWorld, dir: 'right' });
        expect(sign.trigger).toEqual(data.exits.get('hub'));
        expect(en(sign.placeKey)).toBe('Pokémon Square');
    });

    it('the English prompt reads "To Pokémon Square" with the arrow', () => {
        const prompt = en('story.district.exit.prompt')!;
        const text = prompt.replace('{{place}}', en('story.loading.place.hub')!).replace('{{arrow}}', EXIT_ARROWS.right);
        expect(text).toBe('To Pokémon Square →');
        for (const dir of ['left', 'right', 'up', 'down'] as const) expect(en(exitDirectionKey(dir))).toBeTruthy();
        expect(en('story.district.exit.announce')).toContain('{{place}}');
    });
});

describe('the sign geometry', () => {
    const map = { width: 400, height: 300 };

    it('infers the way out from the nearest map edge when an exit takes any direction', () => {
        expect(exitDirection({}, { x: 392, y: 100, w: 8, h: 32 }, map)).toBe('right');
        expect(exitDirection({}, { x: 0, y: 100, w: 8, h: 32 }, map)).toBe('left');
        expect(exitDirection({}, { x: 180, y: 292, w: 32, h: 8 }, map)).toBe('down');
        expect(exitDirection({}, { x: 180, y: 0, w: 32, h: 8 }, map)).toBe('up');
        expect(exitDirection({ intent: 'up' }, { x: 392, y: 100, w: 8, h: 32 }, map)).toBe('up');
    });

    it('leads the patch in from the walkable side, at least a walker wide, held on the map', () => {
        expect(exitPathRect({ x: 383, y: 204, w: 8, h: 16 }, 'right', map, 40, 16)).toEqual({ x: 343, y: 204, w: 40, h: 16 });
        expect(exitPathRect({ x: 0, y: 100, w: 8, h: 8 }, 'left', map, 40, 16)).toEqual({ x: 8, y: 96, w: 40, h: 16 });
        expect(exitPathRect({ x: 200, y: 0, w: 20, h: 16 }, 'up', map, 40, 16)).toEqual({ x: 200, y: 16, w: 20, h: 40 });
        expect(exitPathRect({ x: 0, y: 284, w: 10, h: 16 }, 'down', map, 40, 16)).toEqual({ x: 0, y: 244, w: 13, h: 40 });
    });

    it('is one sign for two names on one rect bound for one place', () => {
        const rect = { x: 392, y: 100, w: 8, h: 32 };
        const exit: DistrictExit = { to: Scenes.HubWorld, spawnOnArrival: 'zone' };
        const signs = exitSigns({ hub: exit, square: exit }, new Map([['hub', rect], ['square', { ...rect }]]), map);
        expect(signs.map(sign => sign.name)).toEqual(['hub']);
    });

    it('draws nothing for a rect no exit row sends anywhere', () => {
        expect(exitSigns({}, new Map([['west_exit', { x: 0, y: 0, w: 4, h: 300 }]]), map)).toEqual([]);
    });

    it('measures the prompt to the nearest point of the trigger, so a long road offers itself along its length', () => {
        const sign = { trigger: { x: 775, y: 248, w: 8, h: 216 } };
        expect(exitPromptPoint(sign, 740, 400)).toEqual({ x: 775, y: 400 });
        expect(exitPromptPoint(sign, 740, 100)).toEqual({ x: 775, y: 248 });
        expect(exitPromptPoint(sign, 779, 300)).toEqual({ x: 779, y: 300 });
    });

    it('points its chevrons the way out, the last one at the trigger', () => {
        const sign = { dir: 'right' as const, path: { x: 343, y: 304, w: 40, h: 16 } };
        const tips = exitChevronTips(sign, 12);
        expect(tips).toHaveLength(3);
        expect(tips.at(-1)).toEqual({ x: 383, y: 312 });
        expect(tips.map(tip => tip.x)).toEqual([...tips.map(tip => tip.x)].sort((a, b) => a - b));
        expect(exitChevronTips({ dir: 'up', path: { x: 0, y: 16, w: 20, h: 40 } }, 12).at(-1)).toEqual({ x: 10, y: 16 });
        expect(exitChevronTips({ dir: 'down', path: { x: 0, y: 0, w: 20, h: 6 } }, 12)).toHaveLength(1);
    });

    it('marks a wide road across its width, a narrow one down its middle', () => {
        // The Guild Grounds' road south: 96 px across, three columns 32 apart, centered.
        const guildRoad = { dir: 'down' as const, path: { x: 112, y: 640, w: 96, h: 40 } };
        expect(exitChevronLanes(guildRoad, 32)).toEqual([-32, 0, 32]);
        const rows = exitChevronRows(guildRoad, 14, 32);
        expect(rows).toHaveLength(2);
        expect(rows.at(-1)).toEqual([{ x: 128, y: 680 }, { x: 160, y: 680 }, { x: 192, y: 680 }]);
        // A camp's 16 px road home keeps one column on its middle line.
        const narrow = { dir: 'right' as const, path: { x: 343, y: 304, w: 40, h: 16 } };
        expect(exitChevronLanes(narrow, 32)).toEqual([0]);
        expect(exitChevronRows(narrow, 14, 32).map(row => row.map(tip => tip.y))).toEqual([[312], [312]]);
    });

    it('files its prompt under a key no station or interactable uses', () => {
        expect(exitPromptKey('hub')).toBe('exit:hub');
        expect(isExitPromptKey('exit:hub')).toBe(true);
        expect(isExitPromptKey('npc:x:y')).toBe(false);
        expect(isExitPromptKey(null)).toBe(false);
        expect(exitNameOfPromptKey('exit:north_exit')).toBe('north_exit');
        expect(exitNameOfPromptKey('shop')).toBeNull();
    });
});
