import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import { BLUEPRINTS } from '../../../shared/config/restaurant/blueprints';
import { Scenes } from '../../../shared/enums/scenes';
import { initKitchen } from '../../../shared/lib/kitchen/kitchen-machine';
import { compileKitchenGrid, isChefFloor } from '../../../shared/lib/kitchen/kitchen-grid';
import { readDistrictMap } from '../district/district-map';
import {
    LOBBY_ANCHORS,
    ROOM_CELL_PX,
    lobbyWalkable,
    nearestLobbyCell,
    paletteFor,
    restaurantDescriptor,
    restaurantLayout,
    restaurantMap,
    restaurantStations,
    roomZoom,
    standOnCell,
    unitsToWorld,
} from './restaurant-map';
import type { RestaurantLayout } from './restaurant-map';

/**
 * The café as a map (doc 45 §4.1/§4.2): every launch blueprint compiles into
 * a room the district plumbing can stand in — a door you can walk out of, a
 * spawn you arrive on, two walk-ups a lobby walker can reach without one
 * opening on arrival, and a coordinate mapping the machine and the walker
 * agree on.
 */

const RADIUS = BALANCE.walkUpPromptRadiusPx;

/** Lobby cells reachable on foot from the spawn cell, 4-neighbour. */
function lobbyFlood(layout: RestaurantLayout): Set<number> {
    const start = cellOfSprite(layout, layout.spawn);
    const seen = new Set([start]);
    const queue = [start];
    for (let head = 0; head < queue.length; head++) {
        const at = queue[head];
        for (const next of [at - layout.w, at + 1, at + layout.w, at - 1]) {
            if (seen.has(next) || Math.abs((next % layout.w) - (at % layout.w)) > 1) continue;
            if (!lobbyWalkable(layout, next)) continue;
            seen.add(next);
            queue.push(next);
        }
    }
    return seen;
}

/** The cell a SPRITE position's feet box stands in. */
function cellOfSprite(layout: RestaurantLayout, p: { x: number; y: number }): number {
    return Math.floor((p.y + ROOM_CELL_PX / 2) / ROOM_CELL_PX) * layout.w + Math.floor(p.x / ROOM_CELL_PX);
}

describe.each(BLUEPRINTS.map(b => [b.id] as const))('the %s room', id => {
    const layout = restaurantLayout(id);

    it('is framed whole at ×4 on the 1920×1080 canvas, above the HUD (§4.4)', () => {
        expect(layout.zoom).toBe(4);
        expect(roomZoom(layout.w, layout.h)).toBe(4);
    });

    it('reads back through the district map reader: obstacles, the spawn, both walk-ups, the door', () => {
        const map = readDistrictMap(restaurantMap(layout));
        expect(map.widthPx).toBe(layout.w * ROOM_CELL_PX);
        expect(map.heightPx).toBe(layout.h * ROOM_CELL_PX);
        expect(map.colliders).toHaveLength(layout.colliders.length);
        expect(map.anchors.get('spawn')).toEqual(layout.spawn);
        expect(map.anchors.get('chef-table')).toEqual(layout.anchors['chef-table']);
        expect(map.anchors.get('spinda')).toEqual(layout.anchors.spinda);
        expect(map.exits.get('door')).toEqual(layout.exit);
    });

    it('arrives just inside the door, facing into the room, on ground the walker can stand on', () => {
        const spawnCell = cellOfSprite(layout, layout.spawn);
        expect(lobbyWalkable(layout, spawnCell)).toBe(true);
        expect(layout.spawn).toEqual(standOnCell(layout.w, spawnCell));
        const door = { x: layout.door % layout.w, y: Math.floor(layout.door / layout.w) };
        const at = { x: spawnCell % layout.w, y: Math.floor(spawnCell / layout.w) };
        expect(Math.abs(door.x - at.x) + Math.abs(door.y - at.y)).toBe(1);
        const inward = { left: 'right', right: 'left', up: 'down', down: 'up' } as const;
        expect(layout.spawnFacing).toBe(inward[layout.doorSide]);
    });

    it('walks out through the door cell, walking INTO it, back to the Guild Grounds', () => {
        const descriptor = restaurantDescriptor(layout);
        expect(descriptor.key).toBe(Scenes.Restaurant);
        expect(descriptor.presence).toBe('restaurant');
        expect(descriptor.exits['door']).toMatchObject({
            to: Scenes.DistrictNorth,
            spawnOnArrival: Scenes.Restaurant,
            intent: layout.doorSide,
        });
        expect(lobbyWalkable(layout, layout.door)).toBe(true);
        expect(lobbyFlood(layout).has(layout.door)).toBe(true);
        // The Grounds' door hands `from: DistrictNorth`, and that lands on the spawn.
        expect(descriptor.spawns?.[Scenes.DistrictNorth]).toBe('spawn');
    });

    it('puts both walk-ups on dining-room floor, reachable, apart, and out of range of the arrival', () => {
        const flood = lobbyFlood(layout);
        const anchors = LOBBY_ANCHORS[id];
        const [tx, ty] = anchors.chefTable;
        for (const [x, y] of [anchors.chefTable, [tx + 1, ty], anchors.spinda] as const) {
            expect(layout.kinds[y * layout.w + x], `${x},${y}`).toBe('floor');
        }
        // Spinda stands on floor the walker reaches (she is `swappable`)…
        expect(flood.has(anchors.spinda[1] * layout.w + anchors.spinda[0])).toBe(true);
        // …and the table, which is solid, has floor in reach of its prompt.
        const table = layout.anchors['chef-table'];
        const near = [...flood].some(c => {
            const at = standOnCell(layout.w, c);
            return Math.hypot(at.x - table.x, at.y - table.y) < RADIUS;
        });
        expect(near).toBe(true);
        const stations = restaurantStations(layout);
        expect(stations.map(s => s.key)).toEqual(['chef-table', 'spinda']);
        const [a, b] = stations;
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(64);
        for (const station of stations) {
            expect(
                Math.hypot(station.x - layout.spawn.x, station.y - layout.spawn.y),
                `${station.key} would prompt on arrival`,
            ).toBeGreaterThanOrEqual(RADIUS);
        }
    });

    it('lets the lobby walk every cell a chef can, bar the chef’s table itself', () => {
        const grid = compileKitchenGrid(id, [], BLUEPRINTS.find(b => b.id === id)!.defaultMenu);
        const [tx, ty] = LOBBY_ANCHORS[id].chefTable;
        const underTable = new Set([ty * layout.w + tx, ty * layout.w + tx + 1]);
        grid.kinds.forEach((kind, c) => {
            if (!isChefFloor(kind)) return;
            expect(lobbyWalkable(layout, c), `chef floor ${c}`).toBe(!underTable.has(c));
        });
    });

    it('brings a chef who ended the service under the chef’s table back beside it', () => {
        const [tx, ty] = LOBBY_ANCHORS[id].chefTable;
        const under = ty * layout.w + tx;
        expect(lobbyWalkable(layout, under)).toBe(false);
        const out = nearestLobbyCell(layout, under);
        expect(lobbyWalkable(layout, out)).toBe(true);
        expect(Math.abs((out % layout.w) - tx) + Math.abs(Math.floor(out / layout.w) - ty)).toBe(1);
        const free = layout.spawn;
        const freeCell = cellOfSprite(layout, free);
        expect(nearestLobbyCell(layout, freeCell)).toBe(freeCell);
    });

    it('draws a chef where the machine stands them: a spawned chef fills its spawn cell', () => {
        const blueprint = BLUEPRINTS.find(b => b.id === id)!;
        const state = initKitchen({
            seed: 1,
            blueprintId: id,
            menu: blueprint.defaultMenu,
            chefs: [{ peer: 'a', species: '0001' }],
        });
        const chef = state.chefs[0];
        const [sx, sy] = blueprint.chefSpawns[0];
        expect(unitsToWorld(chef.x, chef.y)).toEqual(standOnCell(layout.w, sy * layout.w + sx));
    });
});

describe('the café palette (doc 45 §4.2)', () => {
    it('paints Tiny Woods from the same swatch rows the Wares counter sells', () => {
        const palette = paletteFor('tiny-woods');
        expect(palette.wallpaper).toEqual({ tileset: 'TinyWoods', variant: '0' });
        expect(palette.floor).toEqual({ tileset: 'TinyWoods', variant: '0' });
    });

    it('falls back to flat colour, never a throw, for a dungeon it does not know', () => {
        expect(paletteFor('nowhere')).toEqual({ dungeonId: 'nowhere', wallpaper: undefined, floor: undefined });
    });
});
