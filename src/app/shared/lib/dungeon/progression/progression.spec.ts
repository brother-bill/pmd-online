import { levelForXp, shareXp, xpForLevel, xpYield } from './xp-engine';
import { applyLevelUps } from './level-up';
import { movesLearnedAtLevel } from './move-learn';
import { createEntityStats } from '../turn-system/entity-stats-factory';

describe('xp-engine', () => {
    it('yields BST- and level-scaled XP', () => {
        // BST 300 → baseExp 300²/1500 = 60; level 10 → floor(600/15) + 1 = 41
        // (/15 + flat 1, regen-era retune 2026-07-15 — see xpYield docs)
        expect(xpYield(300, 10)).toBe(41);
        expect(xpYield(300, 1)).toBe(5);
    });

    it('scales by receiver level (Gen 5/7 scaled experience)', () => {
        // Equal levels → factor 1, same as the two-arg form
        expect(xpYield(300, 10, 10)).toBe(xpYield(300, 10));
        // Overleveled receiver gets less, underleveled gets more
        expect(xpYield(300, 10, 20)).toBeLessThan(xpYield(300, 10));
        expect(xpYield(300, 10, 5)).toBeGreaterThan(xpYield(300, 10));
        // Monotonic damping: more overleveled → strictly less (until the floor)
        expect(xpYield(300, 3, 13)).toBeLessThan(xpYield(300, 3, 8));
        // Never zero, even massively overleveled (floor(0) + 1)
        expect(xpYield(200, 1, 100)).toBe(1);
    });

    it('gives the killer full XP and others half', () => {
        expect(shareXp(100, true)).toBe(100);
        expect(shareXp(100, false)).toBe(50);
        expect(shareXp(1, false)).toBe(1); // never zero
    });

    it('inverts the medium-fast curve', () => {
        expect(xpForLevel(10)).toBe(1000);
        expect(levelForXp(1000)).toBe(10);
        expect(levelForXp(999)).toBe(9);
        expect(levelForXp(0)).toBe(1);
        expect(levelForXp(101 ** 3)).toBe(100); // cap
    });
});

describe('applyLevelUps', () => {
    it('recomputes stats at the new level and grows current HP by the max-HP delta', () => {
        const stats = createEntityStats('Charmander', 5);
        stats.hp -= 3; // took some damage
        const damagedHp = stats.hp;
        const oldMax = stats.maxHp;
        const oldAtk = stats.atk;

        const result = applyLevelUps(stats, 'Charmander', 10);

        expect(result.levelsGained).toBe(5);
        expect(stats.level).toBe(10);
        expect(stats.maxHp).toBeGreaterThan(oldMax);
        expect(stats.atk).toBeGreaterThan(oldAtk);
        // Damage is preserved: hp rose exactly by the max-HP gain
        expect(stats.hp).toBe(damagedHp + result.hpGained);
        expect(stats.maxHp - stats.hp).toBe(3);
    });

    it('is a no-op for equal or lower levels', () => {
        const stats = createEntityStats('Charmander', 10);
        const result = applyLevelUps(stats, 'Charmander', 10);
        expect(result.levelsGained).toBe(0);
    });
});

describe('movesLearnedAtLevel', () => {
    it('returns exactly the PMD (Explorers of Sky) level-up moves for that level', async () => {
        // EoS learnset (not mainline): Ember @7, Dragon Rage @16.
        expect(await movesLearnedAtLevel('Charmander', 7)).toEqual(['Ember']);
        expect(await movesLearnedAtLevel('Charmander', 16)).toEqual(['Dragon Rage']);
        expect(await movesLearnedAtLevel('Charmander', 4)).toEqual([]); // nothing at 4 in EoS
    });

    it('returns L1 moves at level 1', async () => {
        const moves = await movesLearnedAtLevel('Charmander', 1);
        expect(moves).toContain('Scratch');
        expect(moves).toContain('Growl');
    });

    it('returns empty for unknown species', async () => {
        expect(await movesLearnedAtLevel('NotARealPokemon', 5)).toEqual([]);
    });
});
