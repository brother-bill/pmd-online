import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';

import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats, createRosterStats } from './entity-stats-factory';
import { permanentTravelSpeed } from './iq-skills';
import { statsAfterRebuild, type PartyCarry } from './leader-switch';
import { addTimedTravelSpeed } from './travel-speed';
import { wholeFloorTiles } from './whole-floor-tiles';
import { pushLog } from '../../../../../testing/log-text';
import type { EntityStats } from './entity-types';

/**
 * Two IQ skills from Discord #bugs (2026-12-10).
 *
 * Map Surveyor showed only the left half of the minimap on floor entry: its
 * reveal walked the column-major `terrain[x][y]` as `terrain[y][x]`, so a
 * 56x32 floor got its first 32 columns and nothing east of them.
 *
 * Time Tripper (group I, 950 IQ: Dialga, Darkrai) worked only on floor 1:
 * the stairs' floor-scoped reset (`statsAfterRebuild`) put the speed back
 * to a bare 1, wiping the skill's permanent level with the timed ones.
 */

/** A dungeon floor's terrain as the scene builds it: `terrain[x][y]`, walls 0. */
function floorTerrain(width: number, height: number): number[][] {
    return Array.from({ length: width }, (_, x) =>
        Array.from({ length: height }, (_, y) => (x === 0 || y === 0 ? 0 : 1)),
    );
}

describe('Map Surveyor reveals the whole floor', () => {
    it('wholeFloorTiles reads the terrain column-major: every tile of a 56x32 floor, once', () => {
        const tiles = wholeFloorTiles(floorTerrain(56, 32));
        expect(tiles).toHaveLength(56 * 32);
        expect(new Set(tiles.map(t => `${t.x},${t.y}`)).size).toBe(56 * 32);
        expect(Math.max(...tiles.map(t => t.x))).toBe(55);
        expect(Math.max(...tiles.map(t => t.y))).toBe(31);
    });

    function surveyorArrival(width: number, height: number) {
        const explored = new Set<string>();
        const terrain = floorTerrain(width, height);
        const store = {
            terrainData: () => terrain,
            markExplored: (tiles: { x: number; y: number }[]) => {
                for (const t of tiles) explored.add(`${t.x},${t.y}`);
            },
            setMinimapPois: vi.fn(),
            addMessage: pushLog([]),
        };
        // Dialga's group I has no Map Surveyor; a group-G 580 does (AGJ).
        const leaderStats: EntityStats = { ...createEntityStats('Turtwig', 30), iq: 580, iqGroup: 'G' };
        const leader = {
            id: 'player', position: { x: 2, y: 3 }, direction: 'down' as const,
            isPlayer: true, isAlly: false, moves: ['Tackle'], statuses: [], stats: leaderStats,
        };
        const grid = new EntityGrid();
        grid.add(leader as never);
        const dungeonState = {
            getStairLocations: () => [],
            getItemLocations: () => [],
            getTrapLocations: () => [],
            getBuriedItemLocations: () => [],
            revealHiddenStairs: () => false,
        };
        const engine = new TurnEngine(store as never, grid, {} as never, leader as never, dungeonState as never);
        (engine as unknown as { applyFloorEntryIqSkills(): void }).applyFloorEntryIqSkills();
        return explored;
    }

    it.each([
        [56, 32],
        [32, 56],
        [40, 40],
    ])('on floor entry every tile of a %ix%i floor is explored, the east half included', (width, height) => {
        const explored = surveyorArrival(width, height);
        expect(explored.size).toBe(width * height);
        expect(explored.has(`${width - 1},${height - 1}`)).toBe(true);
        expect(explored.has(`${width - 1},0`)).toBe(true);
    });
});

describe('Time Tripper applies on every floor', () => {
    /** Dialga, IQ 950: group I, Time Tripper on. */
    function dialga(): EntityStats {
        return createRosterStats({ species: 'Dialga', dexNo: 483, level: 50, xp: 0, iq: 950 });
    }

    const carry = (stats: EntityStats): PartyCarry => ({ stats, moves: ['Roar of Time'], pp: [5] });

    it('a run (or a resumed parked run) starts at double speed', () => {
        // A resume is a fresh entry: the leader and allies are rebuilt from
        // the roster by this same function.
        expect(dialga().travelSpeed).toBe(2);
        expect(permanentTravelSpeed(dialga())).toBe(2);
    });

    it('the stairs keep it, floor after floor', () => {
        let stats = dialga();
        for (let floor = 2; floor <= 5; floor++) {
            stats = statsAfterRebuild(carry(stats));
            expect(stats.travelSpeed, `floor ${floor}`).toBe(2);
        }
    });

    it('the stairs still wipe the timed changes, down to Time Tripper and no further', () => {
        const slowed = dialga();
        addTimedTravelSpeed(slowed, -1);
        addTimedTravelSpeed(slowed, -1);
        expect(slowed.travelSpeed).toBe(0.5);
        const next = statsAfterRebuild(carry(slowed));
        expect(next.travelSpeed).toBe(2);
        expect(next.travelSpeedChanges).toBeUndefined();
        expect(next.travelSpeedBase).toBeUndefined();

        const hasted = dialga();
        addTimedTravelSpeed(hasted, 2);
        expect(statsAfterRebuild(carry(hasted)).travelSpeed).toBe(2);
    });

    it('a body without it still goes back to normal speed on the stairs', () => {
        const plain = createRosterStats({ species: 'Dialga', dexNo: 483, level: 50, xp: 0, iq: 949 });
        expect(plain.travelSpeed).toBe(1);
        addTimedTravelSpeed(plain, 1);
        expect(statsAfterRebuild(carry(plain)).travelSpeed).toBe(1);
    });
});
