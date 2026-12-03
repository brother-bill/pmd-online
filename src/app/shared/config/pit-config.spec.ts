import {
    isPitBossFloor,
    pitEnemyLevel,
    pitSegmentDef,
    PIT_BOSS_INTERVAL,
    PIT_NAME,
    PIT_NAME_KEY,
    PIT_SEGMENT_FLOORS,
    pitName,
} from './pit-config';
import { DUNGEON_REGISTRY } from './dungeon-registry';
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

    it('ramps enemy levels with depth and caps at 100', () => {
        expect(pitEnemyLevel(1)).toBeLessThanOrEqual(5); // fair to level-5 entrants
        expect(pitEnemyLevel(50)).toBeGreaterThan(pitEnemyLevel(10));
        expect(pitEnemyLevel(500)).toBe(100);
    });
});
