import {
    BOARD_REWARD_DRAWS,
    BOARD_REWARD_POOLS,
    BOARD_REWARD_TUNING,
    TRADE_RULES,
    generateDailyBoard,
    mulberry32,
    rollBoardReward,
} from '@singularity/pmd-contracts';
import type { BoardDifficulty, Mission, TradeBand } from '@singularity/pmd-contracts';
import { getItemDef } from '../../../../shared/config/item-registry';

/**
 * What the board PAYS (playtest 2026-09-12: "the dailies all have the same
 * rewards (exp and money)"). Two properties are load-bearing and both are
 * asserted here:
 *
 *  - DETERMINISM. The reward rides the same seeded stream as the rest of the
 *    board, so the client's offline board and api-time's must agree down to
 *    the item id. A `Math.random` anywhere in the roll shows up here as two
 *    boards for one date.
 *  - VARIETY WITH A CEILING. Notices must differ from each other, and a
 *    trivial notice must not be able to pay a progression-breaking item.
 */

const DIFFICULTIES: BoardDifficulty[] = [1, 2, 3, 4, 5];

/**
 * Half a year of boards. A rate needs a season, not a day: 1★ notices are
 * roughly one per board, so a month of them is too few to tell 35% from 45%.
 * Nothing here is flaky despite the sampling — the dates are fixed and the
 * generator is seeded, so these numbers are the same on every machine.
 */
function sampleBoards(days = 180): Mission[] {
    const missions: Mission[] = [];
    for (let d = 0; d < days; d++) {
        const date = new Date(Date.UTC(2026, 2, 1 + d)).toISOString().slice(0, 10);
        missions.push(...generateDailyBoard(date));
    }
    return missions;
}

describe('bulletin-board rewards (board-rewards.ts, shared with api-time)', () => {
    describe('determinism', () => {
        it('pays the same money, RP and item for the same seed', () => {
            const a = generateDailyBoard('2026-09-12');
            const b = generateDailyBoard('2026-09-12');
            expect(a.map(m => m.reward)).toEqual(b.map(m => m.reward));
        });

        it('pays something else on another date (the board actually rotates)', () => {
            const a = generateDailyBoard('2026-09-12').map(m => m.reward);
            const b = generateDailyBoard('2026-09-13').map(m => m.reward);
            expect(a).not.toEqual(b);
        });

        it('consumes a fixed draw count whether or not an item is rolled', () => {
            // The item draws happen even when the chance roll says no —
            // otherwise retuning `itemChance` would shift every LATER mission
            // on the board, and a client on an older build would disagree.
            for (const source of [() => 0, () => 0.999] as (() => number)[]) {
                let draws = 0;
                const counting = () => {
                    draws++;
                    return source();
                };
                rollBoardReward(counting, 3, 2);
                expect(draws).toBe(BOARD_REWARD_DRAWS);
            }
        });

        it('leaves the rest of the stream where the next mission expects it', () => {
            const after = (difficulty: BoardDifficulty) => {
                const rng = mulberry32(1234);
                rollBoardReward(rng, difficulty, 3);
                return rng();
            };
            // Same seed in, same stream position out, regardless of what the
            // reward turned out to be.
            expect(after(1)).toBe(after(5));
        });
    });

    describe('variety — the board is a set of choices, not one repeated quest', () => {
        it('gives the notices on one board different payouts', () => {
            const board = generateDailyBoard('2026-09-12');
            const payouts = new Set(board.map(m => `${m.reward.money}/${m.reward.rp}`));
            // Before this, every notice of a given difficulty paid the same
            // row, so a 12-notice board had at most 5 distinct payouts.
            expect(payouts.size).toBeGreaterThan(5);
        });

        it('pays deeper floors more than shallow ones at the same difficulty', () => {
            const rng = () => 0.5;
            const shallow = rollBoardReward(rng, 3, 1);
            const deep = rollBoardReward(rng, 3, 5);
            expect(deep.money).toBeGreaterThan(shallow.money);
            expect(deep.rp).toBeGreaterThan(shallow.rp);
        });

        it('hands out items, and more than one kind of them', () => {
            const items = sampleBoards()
                .map(m => m.reward.item)
                .filter((id): id is string => !!id);
            expect(items.length).toBeGreaterThan(0);
            expect(new Set(items).size).toBeGreaterThan(10);
        });

        it('carries an item more often the harder the notice', () => {
            const board = sampleBoards();
            const rate = (difficulty: BoardDifficulty) => {
                const rows = board.filter(m => m.difficulty === difficulty);
                return rows.filter(m => m.reward.item).length / rows.length;
            };
            for (let i = 1; i < DIFFICULTIES.length; i++) {
                expect(rate(DIFFICULTIES[i])).toBeGreaterThan(rate(DIFFICULTIES[i - 1]));
            }
        });
    });

    describe('value scales with difficulty', () => {
        it('averages a bigger purse at every step up the star rating', () => {
            const board = sampleBoards();
            const average = (difficulty: BoardDifficulty) => {
                const rows = board.filter(m => m.difficulty === difficulty);
                return rows.reduce((sum, m) => sum + m.reward.money, 0) / rows.length;
            };
            for (let i = 1; i < DIFFICULTIES.length; i++) {
                expect(average(DIFFICULTIES[i])).toBeGreaterThan(average(DIFFICULTIES[i - 1]));
            }
        });

        it('keeps every payout inside its difficulty row times the tuned band', () => {
            const { base, floorDepthBonus, jitterSteps, moneyRoundTo } = BOARD_REWARD_TUNING;
            const maxDepth = 1 + 4 * floorDepthBonus;
            const lo = 1 + Math.min(...jitterSteps);
            const hi = 1 + Math.max(...jitterSteps);
            for (const mission of sampleBoards()) {
                const row = base[mission.difficulty as BoardDifficulty];
                expect(mission.reward.money).toBeGreaterThanOrEqual(
                    row.money * lo - moneyRoundTo,
                );
                expect(mission.reward.money).toBeLessThanOrEqual(
                    row.money * maxDepth * hi + moneyRoundTo,
                );
                expect(mission.reward.rp).toBeGreaterThanOrEqual(Math.floor(row.rp * lo));
                expect(mission.reward.rp).toBeLessThanOrEqual(Math.ceil(row.rp * maxDepth * hi));
            }
        });
    });

    describe('the item pools', () => {
        it('only names items this build can actually grant', () => {
            for (const ids of Object.values(BOARD_REWARD_POOLS)) {
                expect(ids.length).toBeGreaterThan(0);
                for (const id of ids) expect(getItemDef(id)).toBeDefined();
            }
        });

        it('never offers a mega stone, an evolution item or a Poké pile', () => {
            // The line the brief draws: a daily must not shortcut progression.
            for (const ids of Object.values(BOARD_REWARD_POOLS)) {
                for (const id of ids) {
                    const def = getItemDef(id);
                    expect(def?.megaStone).not.toBe(true);
                    expect(def?.evolutionItem).not.toBe(true);
                    expect(id).not.toBe('poke_money');
                }
            }
        });

        it('keeps a notice to the price bands its difficulty allows', () => {
            const allowed = (difficulty: BoardDifficulty) =>
                new Set<TradeBand>(BOARD_REWARD_TUNING.itemBands[difficulty]);
            expect(allowed(1).has('rare')).toBe(false);
            expect(allowed(1).has('unique')).toBe(false);
            for (const mission of sampleBoards()) {
                const item = mission.reward.item;
                if (!item) continue;
                const band = TRADE_RULES[item].band;
                expect(allowed(mission.difficulty as BoardDifficulty).has(band)).toBe(true);
            }
        });

        it('reserves the top band for the top of the board', () => {
            const unique = sampleBoards().filter(
                m => m.reward.item && TRADE_RULES[m.reward.item].band === 'unique',
            );
            expect(unique.length).toBeGreaterThan(0);
            for (const mission of unique) expect(mission.difficulty).toBe(5);
        });
    });
});
