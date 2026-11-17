import { describe, expect, it } from 'vitest';
import {
    DUNGEON_REGISTRY,
    bossLevel,
    clampSpawnLevel,
    dungeonLevel,
    enemyLevelForFloor,
} from '../../../shared/config/dungeon-registry';
import { DUNGEON_SPAWN_TABLES } from './dungeon-spawn-tables.generated';

/**
 * Explicit spawn levels come from the EoS import, which copies the ORIGINAL
 * games' absolute levels whenever a dungeon name matches. Our dungeon order
 * is the 104-entry dex-order map, which has no relationship to EoS
 * progression — so Surrounded Sea (EoS late-game, our 10th dungeon) shipped
 * level-43 mobs onto a DL-12 floor whose own boss is level 17. Ten other
 * dungeons had the same overshoot.
 */
describe('clampSpawnLevel — an explicit level is relative, never absolute', () => {
    it('reins in an EoS late-game level on an early dungeon floor', () => {
        // Surrounded Sea: index 10 → DL 12, floors 12..16, boss 17
        const dl = dungeonLevel(10);
        expect(dl).toBe(12);
        expect(clampSpawnLevel(43, dl, 1)).toBe(enemyLevelForFloor(dl, 1) + 2);
        expect(clampSpawnLevel(43, dl, 1)).toBeLessThan(bossLevel(dl));
    });

    it('never lets a mob reach the dungeon boss', () => {
        for (const dungeon of DUNGEON_REGISTRY) {
            const dl = dungeonLevel(dungeon.index);
            for (let floor = 1; floor <= dungeon.floors; floor++) {
                expect(
                    clampSpawnLevel(999, dl, floor, dungeon.floors),
                ).toBeLessThan(bossLevel(dl));
            }
        }
    });

    it('keeps a floor-appropriate level untouched', () => {
        const dl = dungeonLevel(30);
        const onCurve = enemyLevelForFloor(dl, 3);
        expect(clampSpawnLevel(onCurve, dl, 3)).toBe(onCurve);
    });

    it('lifts an absurdly LOW level up to the floor band', () => {
        // EoS lists level-1 Shellder in Surrounded Sea; a level-1 mob on a
        // DL-12 floor is just as wrong as a level-43 one
        const dl = dungeonLevel(10);
        expect(clampSpawnLevel(1, dl, 1)).toBe(enemyLevelForFloor(dl, 1) - 2);
        expect(clampSpawnLevel(1, dl, 1)).toBeGreaterThan(1);
    });

    it('never returns a level below 1 for the earliest dungeons', () => {
        const dl = dungeonLevel(1);
        expect(clampSpawnLevel(1, dl, 1)).toBeGreaterThanOrEqual(1);
        expect(clampSpawnLevel(0, dl, 1)).toBeGreaterThanOrEqual(1);
    });

    it('preserves relative order within a floor (weakly)', () => {
        const dl = dungeonLevel(10);
        const weak = clampSpawnLevel(1, dl, 2);
        const mid = clampSpawnLevel(enemyLevelForFloor(dl, 2), dl, 2);
        const tough = clampSpawnLevel(47, dl, 2);
        expect(weak).toBeLessThanOrEqual(mid);
        expect(mid).toBeLessThanOrEqual(tough);
    });
});

/**
 * The data guard: regenerating or hand-tuning the spawn tables must never
 * reintroduce a mob that out-levels its own dungeon once clamped.
 */
describe('every shipped spawn table fits its dungeon', () => {
    it('no clamped spawn level reaches its dungeon boss', () => {
        const offenders: string[] = [];
        for (const dungeon of DUNGEON_REGISTRY) {
            const entries = DUNGEON_SPAWN_TABLES[dungeon.id];
            if (!entries) continue;
            const dl = dungeonLevel(dungeon.index);
            for (const entry of entries) {
                if (entry.level === undefined) continue;
                const [from, to] = entry.floors ?? [1, dungeon.floors];
                for (let floor = from; floor <= Math.min(to, dungeon.floors); floor++) {
                    const level = clampSpawnLevel(entry.level, dl, floor, dungeon.floors);
                    if (level >= bossLevel(dl)) {
                        offenders.push(
                            `${dungeon.id} F${floor} ${entry.species} L${level} >= boss L${bossLevel(dl)}`,
                        );
                    }
                }
            }
        }
        expect(offenders).toEqual([]);
    });

    it('every raw explicit level would be within 2 of its floor once clamped', () => {
        for (const dungeon of DUNGEON_REGISTRY) {
            const entries = DUNGEON_SPAWN_TABLES[dungeon.id];
            if (!entries) continue;
            const dl = dungeonLevel(dungeon.index);
            for (const entry of entries) {
                if (entry.level === undefined) continue;
                const [from] = entry.floors ?? [1, dungeon.floors];
                const floor = Math.max(1, Math.min(from, dungeon.floors));
                const level = clampSpawnLevel(entry.level, dl, floor, dungeon.floors);
                expect(
                    Math.abs(level - enemyLevelForFloor(dl, floor, dungeon.floors)),
                ).toBeLessThanOrEqual(2);
            }
        }
    });
});
