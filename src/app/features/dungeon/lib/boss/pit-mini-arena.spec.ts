import { describe, expect, it } from 'vitest';
import { TerrainType } from '../../../../shared/lib/floor-generator';
import { NEUTRAL_LOOT_KEY } from '../../../../shared/lib/items/floor-loot-pool';
import { floorSeedFrom } from '../../../../shared/lib/util/rng';
import type { GridPosition } from '../../../../shared/types/grid';
import { BALANCE } from '../../../../shared/config/balance.config';
import { DungeonConfig } from '../../../../shared/lib/floor-generator/tile-config';
import { isReachableOnFoot } from '../dungeon-generator/floor-reachability';
import { DungeonStateManager } from '../dungeon-state';
import { HUD_BAR_COVER_MAX } from '../../../../shared/lib/rendering/hud-bar-framing';
import { roomCameraBounds } from '../../../../shared/lib/rendering/room-camera-bounds';
import { arenaCameraRect, arenaZoom, buildPitMiniArena, type ArenaOverhead, type PitMiniArena } from './pit-mini-arena';

/** The Pit mini boss's own floor (doc 103 §2.1). */
describe('buildPitMiniArena', () => {
    const SEEDS = Array.from({ length: 80 }, (_, i) => floorSeedFrom(i + 1, 10));
    const terrain = ({ tiles }: PitMiniArena, x: number, y: number) => tiles[x][y].terrain_flags.terrain_type;
    const tilesOf = (arena: PitMiniArena, kind: TerrainType): GridPosition[] =>
        arena.tiles.flatMap((column, x) => column.flatMap((_, y) => (terrain(arena, x, y) === kind ? [{ x, y }] : [])));
    const each = (check: (arena: PitMiniArena, pools: boolean) => void) => {
        for (const seed of SEEDS) for (const pools of [true, false]) check(buildPitMiniArena(seed, { pools }), pools);
    };

    it('has the party in on the south, the boss on the north and the stairs right behind it', () => {
        each(arena => {
            const { spawn, boss, stairs } = arena;
            expect([boss.x, stairs.x]).toEqual([spawn.x, spawn.x]);
            expect(boss.y - stairs.y).toBe(2);
            expect(spawn.y - boss.y).toBe(2);
            // Straight up the middle, and wide enough to fight in
            for (let y = stairs.y; y <= spawn.y; y++) {
                for (let x = spawn.x - 3; x <= spawn.x + 3; x++) expect(terrain(arena, x, y)).toBe(TerrainType.TERRAIN_NORMAL);
            }
        });
    });

    /** The bars of a computer and of an upright phone as measured, a sideways phone's and the most the HUD ever measures below. */
    const SCREENS = [
        { name: 'no HUD', cssPerGamePx: 1, top: 0, bar: 0 },
        { name: 'a computer, 1280x720', cssPerGamePx: 0.667, top: 0.075, bar: 0.17 },
        { name: 'an upright phone, 390x844', cssPerGamePx: 0.1667, top: 0.13, bar: 0.345 },
        { name: 'the tallest bars', cssPerGamePx: 0.1667, top: 0.13, bar: HUD_BAR_COVER_MAX },
    ];
    const VIEW = 1080;
    /** The lines over a boss, in world px: a name, and with it the shout, each 16 CSS px on the screen or more, as a phone draws them. */
    const overhead = (cssPerGamePx: number, shout: boolean) => (zoom: number): ArenaOverhead => {
        const line = (worldPx: number) => Math.max(worldPx, 16 / (cssPerGamePx * zoom));
        return { head: 20, labels: line(10) + 2 + (shout ? line(8) * 0.625 + 12 : 0) };
    };

    it.each(SCREENS)('on $name, the leader, the boss, its name, the stairs and the shout all clear both bars', ({ cssPerGamePx, top, bar }) => {
        const side = DungeonConfig.TILE.TILE_SIZE;
        const arena = buildPitMiniArena(SEEDS[0], { pools: true });
        const foot = (arena.spawn.y + 1) * side;
        // Under the tallest bars the shout alone may pass under the HP bar
        for (const shout of bar === HUD_BAR_COVER_MAX ? [false] : [true, false]) {
            const over = overhead(cssPerGamePx, shout);
            const zoom = arenaZoom(arena, over, VIEW, { top, bar });
            const { head, labels } = over(zoom);
            const seen = VIEW / zoom;
            const bounds = roomCameraBounds(arenaCameraRect(arena, { head, labels }, seen, { top, bar }, foot), { width: 2340, height: VIEW, zoom });
            // The follow rests at the lowest the bounds let it, with the leader at the entrance
            const viewTop = bounds.y + bounds.height - seen;
            const clearTop = viewTop + top * seen;
            const clearBottom = viewTop + seen - bar * seen;
            expect(arena.stairs.y * side).toBeGreaterThanOrEqual(clearTop - 1);
            expect(arena.boss.y * side - head - labels).toBeGreaterThanOrEqual(clearTop - 1);
            expect(foot).toBeLessThanOrEqual(clearBottom + 1);
            // Nobody sees past the walls
            expect(viewTop).toBeGreaterThanOrEqual(0);
            expect(viewTop + seen).toBeLessThanOrEqual(arena.height * side);
            expect(2640 / zoom).toBeLessThanOrEqual(arena.width * side);
        }
    });

    it('keeps the dungeon\'s zoom where everything fits, and pulls back only as far as it must', () => {
        const arena = buildPitMiniArena(SEEDS[0], { pools: true });
        const at = ({ cssPerGamePx, top, bar }: (typeof SCREENS)[number], shout: boolean) => arenaZoom(arena, overhead(cssPerGamePx, shout), VIEW, { top, bar });
        expect([at(SCREENS[1], true), at(SCREENS[1], false)]).toEqual([BALANCE.dungeonZoom.base, BALANCE.dungeonZoom.base]);
        // On the phone the shout needs the most room, and the fight gets it back
        expect(at(SCREENS[2], true)).toBeLessThan(at(SCREENS[2], false));
        expect(at(SCREENS[2], true)).toBeGreaterThanOrEqual(3.5);
        expect(at(SCREENS[2], false)).toBeGreaterThanOrEqual(4.25);
        expect(arenaZoom(arena, () => ({ head: 900, labels: 900 }), VIEW, { top: 0, bar: 0 })).toBe(BALANCE.pitArenaCamera.minZoom);
    });

    it('goes along with a leader who steps back from the entrance', () => {
        const side = DungeonConfig.TILE.TILE_SIZE;
        const arena = buildPitMiniArena(SEEDS[0], { pools: true });
        const rect = (row: number) => arenaCameraRect(arena, { head: 20, labels: 14 }, 216, { top: 0.1, bar: 0.2 }, (row + 1) * side);
        expect(rect(arena.boss.y + 1)).toEqual(rect(arena.spawn.y));
        expect(rect(arena.spawn.y + 2).height - rect(arena.spawn.y).height).toBe(2 * side);
    });

    it('is one walled room, the same on both sides, with no ground cut off', () => {
        each(arena => {
            const { spawn, width, height } = arena;
            for (let x = 0; x < width; x++) {
                for (let y = 0; y < height; y++) {
                    expect(terrain(arena, x, y)).toBe(terrain(arena, width - 1 - x, y));
                    if (x === 0 || y === 0 || y === height - 1) expect(terrain(arena, x, y)).toBe(TerrainType.TERRAIN_WALL);
                }
            }
            for (const at of tilesOf(arena, TerrainType.TERRAIN_NORMAL)) expect(isReachableOnFoot(arena.tiles, spawn, at)).toBe(true);
        });
    });

    it('has the dungeon\'s water, lava or chasm beside the fight only where its floors have any', () => {
        each((arena, pools) => expect(tilesOf(arena, TerrainType.TERRAIN_SECONDARY).length > 0).toBe(pools));
    });

    it('holds no item, trap or Monster House, and one staircase', () => {
        each(arena => {
            const state = new DungeonStateManager();
            state.processGenerationResult(arena.tiles, NEUTRAL_LOOT_KEY);
            expect([state.getItemLocations(), state.getTrapLocations(), state.hasMonsterHouse()]).toEqual([[], [], false]);
            expect(state.getStairLocations().map(({ x, y, hidden }) => ({ x, y, hidden }))).toEqual([{ ...arena.stairs, hidden: false }]);
        });
    });

    it('has room for a full party by the entrance', () => {
        each(arena => {
            const near = tilesOf(arena, TerrainType.TERRAIN_NORMAL).filter(at => at.y >= arena.spawn.y && Math.abs(at.x - arena.spawn.x) <= 2);
            expect(near.length).toBeGreaterThanOrEqual(BALANCE.partyMaxPlayers);
        });
    });

    it('is the same floor for every client of the run, and not always the same shape', () => {
        const shape = (seed: number) => JSON.stringify(buildPitMiniArena(seed, { pools: true }).tiles);
        expect(shape(SEEDS[0])).toBe(shape(SEEDS[0]));
        expect(new Set(SEEDS.map(shape)).size).toBeGreaterThan(20);
    });
});
