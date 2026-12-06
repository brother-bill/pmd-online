import { describe, expect, it } from 'vitest';
import { BOARD_REWARD_POOLS, generateDailyBoard } from '@singularity/pmd-contracts';
import type { Mission } from '@singularity/pmd-contracts';
import { BALANCE } from '../../config/balance.config';
import { evolutionItemsInBand } from './evolution-bands';
import { boardTreasure } from './board-treasure';

/**
 * The treasure a 5-star daily notice can carry (owner ruling 2026-12-04):
 * the only place besides a tier-2 box where Sun Ribbon, Lunar Ribbon or
 * Beauty Scarf can come from, as on Explorers of Sky's top-rank jobs.
 */

type Notice = Pick<Mission, 'id' | 'kind' | 'difficulty'>;
const notice = (id: string, difficulty = 5, kind: Mission['kind'] = 'daily'): Notice => ({ id, kind, difficulty });
const IDS = Array.from({ length: 20000 }, (_, i) => `daily-2026-${String(1 + (i % 12)).padStart(2, '0')}-${i}`);

describe('boardTreasure', () => {
    it('pays only treasure-band items, at the tuned rate on a top-rank notice', () => {
        const treasure = new Set(evolutionItemsInBand('treasure'));
        const paid = IDS.map(id => boardTreasure(notice(id))).filter((t): t is string => t !== null);
        for (const item of paid) expect(treasure.has(item), item).toBe(true);
        expect(paid.length / IDS.length).toBeCloseTo(BALANCE.evolutionItems.boardTreasureChance, 2);
        // All three turn up, none of them crowds the others out.
        expect(new Set(paid)).toEqual(treasure);
    });

    it('never pays on a notice under the minimum star rating', () => {
        for (let difficulty = 1; difficulty < BALANCE.evolutionItems.boardTreasureMinDifficulty; difficulty++) {
            for (const id of IDS.slice(0, 2000)) expect(boardTreasure(notice(id, difficulty))).toBeNull();
        }
    });

    it('never pays on a story quest or a player rescue', () => {
        for (const id of IDS.slice(0, 2000)) {
            expect(boardTreasure(notice(id, 5, 'story'))).toBeNull();
            expect(boardTreasure(notice(id, 5, 'player-rescue'))).toBeNull();
        }
    });

    it("is the notice's own: the same id gives the same answer, so a second press cannot reroll", () => {
        for (const id of IDS.slice(0, 500)) expect(boardTreasure(notice(id))).toBe(boardTreasure(notice(id)));
    });

    it('rides on real boards, on their top-rank notices only', () => {
        const missions: Mission[] = [];
        for (let d = 0; d < 365; d++) {
            const date = new Date(Date.UTC(2026, 0, 1 + d)).toISOString().slice(0, 10);
            missions.push(...generateDailyBoard(date));
        }
        const carrying = missions.filter(m => boardTreasure(m) !== null);
        expect(carrying.length).toBeGreaterThan(0);
        for (const m of carrying) expect(m.difficulty).toBeGreaterThanOrEqual(BALANCE.evolutionItems.boardTreasureMinDifficulty);
    });

    it("stays out of the board's own reward pools, which api-time re-rolls", () => {
        // The treasure is the client's extra; the notice's server-checked
        // reward still never names an evolution item.
        const pooled = new Set(Object.values(BOARD_REWARD_POOLS).flat());
        for (const id of evolutionItemsInBand('treasure')) expect(pooled.has(id), id).toBe(false);
    });
});
