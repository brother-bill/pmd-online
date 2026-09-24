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
    recordsBoardWall,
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

function overlaps(
    a: { x: number; y: number; w: number; h: number },
    b: { x: number; y: number; w: number; h: number },
): boolean {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function cellOfDoor(layout: RestaurantLayout): { x: number; y: number } {
    return { x: layout.door % layout.w, y: Math.floor(layout.door / layout.w) };
}

/**
 * The feet box of a walker stopped by the wall around the door: flush with
 * the wall's inner face, `off` px along it from the doorway's line.
 */
function againstDoor(layout: RestaurantLayout, door: { x: number; y: number }, off: number) {
    const C = ROOM_CELL_PX;
    switch (layout.doorSide) {
        case 'right':
            return { x: door.x * C - C, y: door.y * C + off, w: C, h: C };
        case 'left':
            return { x: (door.x + 1) * C, y: door.y * C + off, w: C, h: C };
        case 'down':
            return { x: door.x * C + off, y: door.y * C - C, w: C, h: C };
        case 'up':
            return { x: door.x * C + off, y: (door.y + 1) * C, w: C, h: C };
    }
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
        expect(map.anchors.get('records')).toEqual(layout.anchors.records);
        expect(map.exits.get('door')).toEqual(layout.exit);
    });

    it('arrives two cells inside the door, facing into the room, on ground the walker can stand on', () => {
        const spawnCell = cellOfSprite(layout, layout.spawn);
        expect(lobbyWalkable(layout, spawnCell)).toBe(true);
        expect(layout.spawn).toEqual(standOnCell(layout.w, spawnCell));
        const door = { x: layout.door % layout.w, y: Math.floor(layout.door / layout.w) };
        const at = { x: spawnCell % layout.w, y: Math.floor(spawnCell / layout.w) };
        expect(Math.abs(door.x - at.x) + Math.abs(door.y - at.y)).toBe(2);
        // …and the path between is aisle a walker can cross.
        const between = (spawnCell + layout.door) / 2;
        expect(lobbyWalkable(layout, between)).toBe(true);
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
        // The arrival's feet box is clear of the trigger, so arriving never
        // departs — only walking into the door does.
        const feet = { x: layout.spawn.x - 8, y: layout.spawn.y, w: 16, h: 16 };
        expect(overlaps(feet, layout.exit)).toBe(false);
        // A walker pressed against the wall a few px off the aisle's line —
        // blocked by the wall beside the door, not in the doorway — still
        // reaches the trigger (the probe's pixel-alignment trap).
        const door = cellOfDoor(layout);
        for (const off of [-5, 0, 5]) {
            expect(overlaps(againstDoor(layout, door, off), layout.exit), `off by ${off}px`).toBe(true);
        }
        // The Grounds' door hands `from: DistrictNorth`, and that lands on the spawn.
        expect(descriptor.spawns?.[Scenes.DistrictNorth]).toBe('spawn');
    });

    it('puts both walk-ups on dining-room floor, reachable, apart, and out of range of the arrival', () => {
        const flood = lobbyFlood(layout);
        const anchors = LOBBY_ANCHORS[id];
        const [tx, ty] = anchors.chefTable;
        for (const [x, y] of [anchors.chefTable, [tx + 1, ty], anchors.spinda, anchors.records] as const) {
            expect(layout.kinds[y * layout.w + x], `${x},${y}`).toBe('floor');
        }
        // Spinda stands on floor the walker reaches (she is `swappable`)…
        expect(flood.has(anchors.spinda[1] * layout.w + anchors.spinda[0])).toBe(true);
        // …and so is the records board's spot, beside the wall it hangs on.
        expect(flood.has(anchors.records[1] * layout.w + anchors.records[0])).toBe(true);
        expect(layout.kinds[recordsBoardWall(layout)]).toBe('wall');
        // …and the table, which is solid, has floor in reach of its prompt.
        const table = layout.anchors['chef-table'];
        const near = [...flood].some(c => {
            const at = standOnCell(layout.w, c);
            return Math.hypot(at.x - table.x, at.y - table.y) < RADIUS;
        });
        expect(near).toBe(true);
        const stations = restaurantStations(layout);
        expect(stations.map(s => s.key)).toEqual(['chef-table', 'spinda', 'records']);
        for (const a of stations) {
            for (const b of stations) {
                if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y), `${a.key}–${b.key}`).toBeGreaterThanOrEqual(64);
            }
        }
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
