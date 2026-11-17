import { BALANCE } from '../../../../shared/config/balance.config';
import { RESTAURANT_RECORD_TRACKS } from '../../../../shared/config/music-registry';
import { QUEST_POOL, RESTAURANT_QUESTS } from '../../config/restaurant-quests.config';
import type { KitchenState } from '../kitchen/kitchen-machine';
import {
    budgetedPoke,
    claimQuest,
    dailyQuests,
    measureOf,
    questDayFacts,
    questRows,
    questTypeFor,
    questTypes,
    recordQuestDay,
    resolveQuestReward,
    type QuestClaim,
    type QuestDayFacts,
} from './restaurant-quests';
import { emptyRestaurantRecord, restaurantRecordOf } from './restaurant-records';
import type { PmdRestaurantRecord } from './restaurant-records';

/** The game day both the board and the budget are keyed on (#1453). */
const DAY = '2026-09-23';

const reload = (record: PmdRestaurantRecord) => restaurantRecordOf(JSON.parse(JSON.stringify(record)));

/** A day that moves every measure far past every target. */
const bigDay = (): QuestDayFacts => ({
    species: Object.fromEntries(BALANCE.restaurant.townRegulars.map(s => [s, 20])),
    served: 40,
    burnt: 0,
    stars: 3,
    critic: 1,
    chopped: 60,
    drinks: 10,
    bestCombo: 15,
    bussed: 30,
    courses: 6,
    runDays: 3,
});

describe('restaurant quests (doc 45 §16.4)', () => {
    it('draws the same distinct three from the game day key, and another set another day', () => {
        const a = dailyQuests(DAY).map(q => q.id);
        expect(a).toEqual(dailyQuests(DAY).map(q => q.id));
        expect(new Set(a).size).toBe(RESTAURANT_QUESTS.perDay);
        const days = ['2026-09-24', '2026-09-25', '2026-09-26', '2026-09-27'];
        expect(days.some(day => dailyQuests(day).map(q => q.id).join() !== a.join())).toBe(true);
    });

    it('names a type a town regular has', () => {
        expect(questTypes().length).toBeGreaterThan(0);
        expect(questTypes()).toContain(questTypeFor(DAY));
    });

    it('counts sums across days and keeps the best for a MAX measure', () => {
        const small: QuestDayFacts = { ...bigDay(), bestCombo: 12, runDays: 2, bussed: 4 };
        expect(measureOf('combo', small, 'Normal')).toBe(12);
        let record = emptyRestaurantRecord();
        // Force a board that includes every quest by recording against each day key's own picks.
        record = recordQuestDay(record, small, DAY).record;
        record = recordQuestDay(record, { ...small, bestCombo: 11 }, DAY).record;
        for (const quest of dailyQuests(DAY)) {
            const progress = record.quests!.progress[quest.id];
            if (quest.measure === 'combo') expect(progress).toBe(12);
            if (quest.measure === 'runDays') expect(progress).toBe(2);
            if (quest.measure === 'bussed') expect(progress).toBe(8);
        }
    });

    it('starts an empty board on a new game day', () => {
        const record = recordQuestDay(emptyRestaurantRecord(), bigDay(), DAY).record;
        expect(questRows(record, DAY).every(row => row.done)).toBe(true);
        expect(questRows(record, '2026-09-24').every(row => row.progress === 0)).toBe(true);
    });

    it('reports the quests a day completed, once', () => {
        const first = recordQuestDay(emptyRestaurantRecord(), bigDay(), DAY);
        expect(first.completed.sort()).toEqual(dailyQuests(DAY).map(q => q.id).sort());
        expect(recordQuestDay(first.record, bigDay(), DAY).completed).toEqual([]);
    });

    it('claims a quest once per day key, across a reload', () => {
        const record = recordQuestDay(emptyRestaurantRecord(), bigDay(), DAY).record;
        const id = dailyQuests(DAY)[0].id;
        const claim = claimQuest(record, id, DAY) as QuestClaim;
        expect(typeof claim).toBe('object');
        expect(claimQuest(reload(claim.record), id, DAY)).toBe('claimed');
        // Tomorrow's board is a new board: nothing done, nothing claimable yet.
        expect(claimQuest(reload(claim.record), id, '2026-09-24')).not.toBe('claimed');
    });

    it('refuses an unfinished quest and one that is not today\'s', () => {
        const id = dailyQuests(DAY)[0].id;
        expect(claimQuest(emptyRestaurantRecord(), id, DAY)).toBe('not-done');
        const notToday = QUEST_POOL.find(q => !dailyQuests(DAY).includes(q))!;
        expect(claimQuest(emptyRestaurantRecord(), notToday.id, DAY)).toBe('unknown');
    });

    it('resolves the type gummi and the next record, falling back to Poké when every record is owned', () => {
        const gummi = QUEST_POOL.find(q => q.reward.kind === 'gummi')!;
        expect(resolveQuestReward(gummi, emptyRestaurantRecord(), DAY)).toEqual({
            kind: 'item',
            itemId: `${questTypeFor(DAY).toLowerCase()}_gummi`,
            qty: 1,
        });
        const record = QUEST_POOL.find(q => q.reward.kind === 'record')!;
        expect(resolveQuestReward(record, emptyRestaurantRecord(), DAY)).toEqual({
            kind: 'record',
            track: RESTAURANT_RECORD_TRACKS[0],
        });
        const full = { ...emptyRestaurantRecord(), records: [...RESTAURANT_RECORD_TRACKS] };
        expect(resolveQuestReward(record, full, DAY)).toEqual({
            kind: 'poke',
            amount: RESTAURANT_QUESTS.recordFallbackPoke,
        });
    });

    it('puts quest Poké under the daily budget', () => {
        const line = BALANCE.restaurant.run.fullPayPokePerDay;
        expect(budgetedPoke(150, 0)).toBe(150);
        expect(budgetedPoke(150, line - 50)).toBe(50 + 100 * BALANCE.restaurant.softCapPayMult);
    });

    it('pays quest Poké against a future JST budget stamp healed to the day, not a fresh budget (#1453)', () => {
        // Every record owned, so a record quest pays Poké too; the first day
        // in September whose board has a Poké quest is the one claimed.
        const owned = { ...emptyRestaurantRecord(), records: [...RESTAURANT_RECORD_TRACKS] };
        const day = Array.from({ length: 30 }, (_, i) => `2026-09-${String(i + 1).padStart(2, '0')}`).find(key =>
            dailyQuests(key).some(q => resolveQuestReward(q, owned, key).kind === 'poke'),
        )!;
        const quest = dailyQuests(day).find(q => resolveQuestReward(q, owned, day).kind === 'poke')!;
        const amount = (resolveQuestReward(quest, owned, day) as { amount: number }).amount;
        const line = BALANCE.restaurant.run.fullPayPokePerDay;
        // The device-local build, a day ahead of New York, with the budget spent.
        const ahead = `2026-09-${String(Number(day.slice(8)) + 1).padStart(2, '0')}`;
        const board = recordQuestDay({ ...owned, dayKey: ahead, pokeToday: line }, bigDay(), day).record;

        const claim = claimQuest(board, quest.id, day) as QuestClaim;

        expect(claim.paid).toBe(budgetedPoke(amount, line));
        expect(claim.record).toMatchObject({ dayKey: day, pokeToday: line + claim.paid });
    });

    it('reduces a closed day to its facts', () => {
        const state = {
            phase: 'ended',
            score: {
                perDish: { apple_slices: 3 },
                served: 3,
                burnt: 0,
                stars: 2,
                bestCombo: 13,
                tally: { species: { Bidoof: 2 }, strokes: 0, bussed: 3, courses: 0, critic: 0 },
            },
            run: { day: 3, status: 'lost' },
        } as unknown as KitchenState;
        const facts = questDayFacts(state);
        expect(facts.chopped).toBe(3);
        expect(facts.drinks).toBe(0);
        expect(facts.runDays).toBe(2);
        expect(facts.species).toEqual({ Bidoof: 2 });
    });
});
