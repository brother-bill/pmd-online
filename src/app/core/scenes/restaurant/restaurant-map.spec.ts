import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import { BLUEPRINTS } from '../../../shared/config/restaurant/blueprints';
import { Scenes } from '../../../shared/enums/scenes';
import { initKitchen } from '../../../shared/lib/kitchen/kitchen-machine';
import { compileKitchenGrid, isChefWay } from '../../../shared/lib/kitchen/kitchen-grid';
import { DmaNeighbor, DungeonTileSelector } from '../../../shared/lib/dungeon/dungeon-renderer/dungeon-tile-selector';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readDistrictMap } from '../district/district-map';
import {
    LOBBY_ANCHORS,
    ROOM_CELL_PX,
    UNITS_PER_PX,
    lobbyWalkable,
    nearestLobbyCell,
    paletteFor,
    restaurantDescriptor,
    restaurantLayout,
    restaurantMap,
    recordsBoardWall,
    restaurantStations,
    roomTiles,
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
            if (!isChefWay(kind)) return;
            expect(lobbyWalkable(layout, c), `chef way ${c}`).toBe(!underTable.has(c));
        });
    });

    it('never brings a chef who ended the service in the doorway back standing in the exit', () => {
        const out = nearestLobbyCell(layout, layout.door);
        expect(out).not.toBe(layout.door);
        expect(lobbyWalkable(layout, out)).toBe(true);
        expect(Math.abs((out % layout.w) - (layout.door % layout.w)) + Math.abs(Math.floor(out / layout.w) - Math.floor(layout.door / layout.w))).toBe(1);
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

describe('one walking pace, lobby and shift (playtest 2026-09-27)', () => {
    const R = BALANCE.restaurant;
    /** Machine units a tick → world px a second. */
    const pxPerSecond = (units: number) => (units * R.tickHz) / UNITS_PER_PX;

    it('walks a chef on shift exactly as fast as the lobby walker walks the same room', () => {
        expect(UNITS_PER_PX * ROOM_CELL_PX).toBe(R.cellUnits);
        expect(pxPerSecond(R.chefSpeedStraight)).toBe(BALANCE.walkerWalkPxPerSecond);
        // The walker normalises a diagonal to the same speed; the machine
        // floors it per axis, so it is never faster and never a unit slower.
        const diagonal = Math.hypot(R.chefSpeedDiagonal, R.chefSpeedDiagonal);
        expect(pxPerSecond(diagonal)).toBeLessThanOrEqual(BALANCE.walkerWalkPxPerSecond);
        expect(pxPerSecond(Math.hypot(R.chefSpeedDiagonal + 1, R.chefSpeedDiagonal + 1))).toBeGreaterThan(
            BALANCE.walkerWalkPxPerSecond,
        );
        // ≈ 10 cells a second, the number the owner felt in the lobby.
        expect(BALANCE.walkerWalkPxPerSecond / ROOM_CELL_PX).toBe(10);
    });

    it('keeps Running Shoes a bonus on top of that walk, and the walker reading the same knob', () => {
        const shoes = Math.floor(R.chefSpeedStraight * R.upgrades.running_shoes.speedMult);
        expect(pxPerSecond(shoes)).toBe(BALANCE.walkerWalkPxPerSecond * R.upgrades.running_shoes.speedMult);
        const cwd = (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '';
        const walker = readFileSync(join(cwd, 'src/app/shared/class/HubWorldPlayer.ts'), 'utf8');
        expect(walker).toContain('BALANCE.walkerWalkPxPerSecond');
        expect(walker).toContain('BALANCE.walkerRunPxPerSecond');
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

/**
 * Walls and floor autotile (R21) through the dungeon renderer's own DTEF
 * rule: every cell names the frame its 8 neighbours pick, so corners, edges,
 * inside walls and the doorway join rather than repeating one tile.
 */
describe('the café\'s walls and floor (DTEF, R21)', () => {
    const { NORTH: N, SOUTH: S, EAST: E, WEST: Wt, NORTH_EAST: NE, NORTH_WEST: NW, SOUTH_EAST: SE, SOUTH_WEST: SW } =
        DmaNeighbor;
    const frame = (mask: number) => new DungeonTileSelector().getTileIndexFromMask(mask);
    const layout = restaurantLayout('open');
    const tiles = roomTiles(layout.w, layout.h, layout.kinds);
    const tile = (x: number, y: number) => tiles[y * layout.w + x];

    it('paints walls from the wall section and everything else — furniture stands on it — from the floor', () => {
        layout.kinds.forEach((kind, c) => {
            expect(tiles[c].section, `${kind} at ${c}`).toBe(kind === 'wall' || kind === 'partition' ? 'wall' : 'floor');
        });
    });

    it('resolves the open floor, the back wall, a corner and the doorway to their own frames', () => {
        expect(tile(12, 6).index).toBe(frame(N | NE | E | SE | S | SW | Wt | NW));
        // Past the edge is more wall, so the back wall faces the room.
        expect(tile(5, 0).index).toBe(frame(NW | N | NE | Wt | E));
        expect(tile(0, 0).index).toBe(frame(NW | N | NE | Wt | E | SW | S));
        // The doorway's floor runs on out into the street: a corridor.
        const door = { x: layout.door % layout.w, y: Math.floor(layout.door / layout.w) };
        expect(tile(door.x, door.y)).toEqual({ section: 'floor', index: frame(N | S) });
        // …the floor along the side wall shows its edge, and under a counter
        // it is plain floor: furniture stands ON the floor.
        expect(tile(1, 5).index).toBe(frame(N | NE | E | SE | S));
        expect(tile(12, 2).index).toBe(tile(12, 6).index);
        expect(new Set(tiles.map(t => `${t.section}${t.index}`)).size).toBeGreaterThan(6);
    });

    it('tiles an inside wall as wall, joined to the ring it meets', () => {
        const split = restaurantLayout('split');
        const at = (x: number, y: number) => roomTiles(split.w, split.h, split.kinds)[y * split.w + x];
        expect(split.kinds[5 * split.w + 5]).toBe('partition');
        expect(at(5, 5)).toEqual({ section: 'wall', index: frame(Wt | E) });
        expect(at(11, 1)).toEqual({ section: 'wall', index: frame(NW | N | NE) });
    });
});
