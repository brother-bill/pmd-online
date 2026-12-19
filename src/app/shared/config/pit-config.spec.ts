import {
    isPitBossFloor,
    pitBossLevel,
    pitEnemyLevel,
    pitFloorInBand,
    pitSegmentFloor,
    pitSegmentDef,
    PIT_BOSS_INTERVAL,
    PIT_NAME,
    PIT_NAME_KEY,
    PIT_SEGMENT_FLOORS,
    pitName,
} from './pit-config';
import { DUNGEON_REGISTRY } from './dungeon-registry';
import { BALANCE } from './balance.config';
import { MAX_LEVEL } from '../types/pokemon';
import { enInstant } from '../../../testing/en-pack';

describe('pit config (endless mode)', () => {
    it('names the pit after the registry size', () => {
        expect(PIT_NAME).toBe(`Pit of ${DUNGEON_REGISTRY.length} Trials`);
    });

    it('keys the name, and its English row says the registry size too', () => {
        expect(enInstant(PIT_NAME_KEY)).toBe(PIT_NAME);
        expect(pitName(key => enInstant(key))).toBe(PIT_NAME);
        // No pack (a raw key back): the English, never the key.
        expect(pitName(key => key)).toBe(PIT_NAME);
    });

    it('cycles a new registry dungeon every segment, wrapping at the end', () => {
        expect(pitSegmentDef(1)).toBe(DUNGEON_REGISTRY[0]);
        expect(pitSegmentDef(PIT_SEGMENT_FLOORS)).toBe(DUNGEON_REGISTRY[0]);
        expect(pitSegmentDef(PIT_SEGMENT_FLOORS + 1)).toBe(DUNGEON_REGISTRY[1]);
        // A full lap of all trials wraps back to the first dungeon
        const lap = DUNGEON_REGISTRY.length * PIT_SEGMENT_FLOORS;
        expect(pitSegmentDef(lap + 1)).toBe(DUNGEON_REGISTRY[0]);
    });

    it('places boss arenas exactly on interval multiples', () => {
        expect(isPitBossFloor(PIT_BOSS_INTERVAL)).toBe(true);
        expect(isPitBossFloor(PIT_BOSS_INTERVAL * 2)).toBe(true);
        expect(isPitBossFloor(PIT_BOSS_INTERVAL - 1)).toBe(false);
        expect(isPitBossFloor(PIT_BOSS_INTERVAL + 1)).toBe(false);
        expect(isPitBossFloor(0)).toBe(false);
    });

    it('the 50F boss is the shiny of the segment it lands in', () => {
        // Floor 50 sits in segment 9 (floors 46-50) → the 10th dungeon
        const def = pitSegmentDef(PIT_BOSS_INTERVAL);
        expect(def).toBe(DUNGEON_REGISTRY[Math.floor((PIT_BOSS_INTERVAL - 1) / PIT_SEGMENT_FLOORS)]);
    });

    it('numbers each floor within its segment, 1 to PIT_SEGMENT_FLOORS', () => {
        expect(pitSegmentFloor(1)).toBe(1);
        expect(pitSegmentFloor(PIT_SEGMENT_FLOORS)).toBe(PIT_SEGMENT_FLOORS);
        expect(pitSegmentFloor(PIT_SEGMENT_FLOORS + 1)).toBe(1);
        expect(pitSegmentFloor(246)).toBe(1);
        expect(pitSegmentFloor(250)).toBe(5);
    });

    it('walks a segment dungeon\'s bands across the segment, opening roster first', () => {
        // A 25-floor dungeon's bands, on Pit floors 246-250 (one segment)
        const floors = (band: [number, number]) =>
            [246, 247, 248, 249, 250].filter(floor => pitFloorInBand(floor, band, 25));
        expect(floors([1, 5])).toEqual([246]);
        expect(floors([21, 25])).toEqual([250]);
        expect(floors([1, 25])).toEqual([246, 247, 248, 249, 250]);
        // A one-floor band still lands somewhere, so nothing is unreachable
        for (let floor = 1; floor <= 25; floor++) {
            expect(floors([floor, floor]).length).toBeGreaterThan(0);
        }
        // Floorless entries spawn on every floor
        expect(pitFloorInBand(248, undefined, 25)).toBe(true);
        // A dungeon shorter than a segment (Tiny Woods' three floors) is stretched
        expect([1, 2, 3, 4, 5].filter(floor => pitFloorInBand(floor, [3, 3], 3))).toEqual([4, 5]);
    });

    it('ramps enemy levels with depth and caps at 100', () => {
        expect(pitEnemyLevel(1)).toBeLessThanOrEqual(5); // fair to level-5 entrants
        expect(pitEnemyLevel(50)).toBeGreaterThan(pitEnemyLevel(10));
        expect(pitEnemyLevel(500)).toBe(100);
    });

    it('keeps the trial boss over its floor and never above MAX_LEVEL (Discord 2026-12-12)', () => {
        expect(pitBossLevel(50)).toBe(pitEnemyLevel(50) + BALANCE.pitBossLevelBonus);
        // Floor 125 was a level-105 shiny prize.
        expect(pitEnemyLevel(125)).toBe(MAX_LEVEL);
        expect(pitBossLevel(125)).toBe(MAX_LEVEL);
        for (let floor = PIT_BOSS_INTERVAL; floor <= 2000; floor += PIT_BOSS_INTERVAL) {
            expect(pitBossLevel(floor)).toBeLessThanOrEqual(MAX_LEVEL);
        }
    });
});
