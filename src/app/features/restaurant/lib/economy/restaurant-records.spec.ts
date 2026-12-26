import { BALANCE } from '../../../../shared/config/balance.config';
import {
    answerWeeklyBest,
    cafeLevel,
    earnInRun,
    emptyRestaurantRecord,
    endRun,
    healRestaurantRecord,
    levelUnlocks,
    payOldBanks,
    renameCafe,
    restaurantRecordForDay,
    restaurantRecordOf,
    runPayFor,
    setZosmaPreset,
    settleDay,
    settleWeekly,
    starGrantItem,
    unlockedDishes,
    unlockEverything,
    weeklyBestOf,
    weeklyBestToSend,
    weeklyServiceKey,
} from './restaurant-records';
import { RECIPES } from '../../../../shared/config/cafe/recipes.config';
import { BLUEPRINTS } from '../../config/restaurant/blueprints';
import { RESTAURANT_RECORD_TRACKS } from '../../../../shared/config/music-registry';
import { CAFE_COSMETICS } from '../../config/restaurant-quests.config';
import { mulberry32 } from '@singularity/pmd-contracts';
import { UPGRADE_IDS, upgradeRow } from '../kitchen/kitchen-run';
import { ownsCafeCosmetic } from './restaurant-rewards';
import type { RestaurantDayOutcome } from './restaurant-records';
import type { PmdRestaurantRecord } from './restaurant-records';

const R = BALANCE.restaurant;
const DAY = '2026-09-23';

const outcome = (over: Partial<RestaurantDayOutcome> = {}): RestaurantDayOutcome => ({
    key: 'ck1',
    blueprintId: 'diner',
    takings: 600,
    stars: 2,
    chefs: 1,
    ...over,
});

/** A JSON round trip — what a reload reads back from IndexedDB. */
const reload = (record: PmdRestaurantRecord) => restaurantRecordOf(JSON.parse(JSON.stringify(record)));

describe('restaurant records (doc 45 §7.3, §16.4)', () => {
    it('pays a day exactly once, across a reload', () => {
        const first = settleDay(emptyRestaurantRecord(), outcome(), DAY);
        expect(first.fresh).toBe(true);
        expect(first.share).toBe(600);

        const again = settleDay(reload(first.record), outcome(), DAY);
        expect(again.fresh).toBe(false);
        expect(again.share).toBe(0);
        expect(again.record.xp).toBe(first.record.xp);
    });

    it('splits the takings by D2 — ÷ chefs × the party bonus', () => {
        const two = settleDay(emptyRestaurantRecord(), outcome({ takings: 1000, chefs: 2 }), DAY);
        expect(two.share).toBe(Math.round((1000 / 2) * R.partyBonus[1]));
    });

    it('pays half above the game day budget, and says what it held back', () => {
        const record = { ...emptyRestaurantRecord(), dayKey: DAY, pokeToday: R.run.fullPayPokePerDay - 100 };
        const day = settleDay(record, outcome({ takings: 500 }), DAY);
        expect(day.share).toBe(100 + 400 * R.softCapPayMult);
        expect(day.capped).toBe(500 - day.share);
        expect(day.record.pokeToday).toBe(R.run.fullPayPokePerDay - 100 + day.share);
    });

    it('rolls the budget over on a new game day', () => {
        const record = { ...emptyRestaurantRecord(), dayKey: '2026-09-22', pokeToday: 99_999 };
        expect(settleDay(record, outcome(), DAY).share).toBe(600);
    });

    describe('the game-day heal (#1453)', () => {
        /** 20:00 EDT on the 23rd — game day 2026-09-23, already the 24th in Tokyo. */
        const NOW = new Date('2026-09-24T00:00:00Z');

        it('a future JST budget stamp heals to today: no fresh budget, none lost', () => {
            const spent = { ...emptyRestaurantRecord(), dayKey: '2026-09-24', pokeToday: R.run.fullPayPokePerDay };
            // A full budget stays full: the share is the soft-capped one.
            const day = settleDay(spent, outcome({ takings: 500 }), DAY);
            expect(day.share).toBe(500 * R.softCapPayMult);
            expect(day.record).toMatchObject({ dayKey: DAY, pokeToday: R.run.fullPayPokePerDay + day.share });
            // A partial one keeps exactly its room.
            const partial = restaurantRecordForDay({ ...spent, pokeToday: 100 }, DAY);
            expect(partial).toMatchObject({ dayKey: DAY, pokeToday: 100 });
        });

        it('healRestaurantRecord moves only a stamp ahead of today, keeping its count', () => {
            const jst = { ...emptyRestaurantRecord(), dayKey: '2026-09-24', pokeToday: 700 };
            expect(healRestaurantRecord(jst, NOW)).toMatchObject({ dayKey: DAY, pokeToday: 700 });
            const past = { ...emptyRestaurantRecord(), dayKey: '2026-09-22', pokeToday: 700 };
            expect(healRestaurantRecord(past, NOW)).toBe(past);
            const fresh = emptyRestaurantRecord();
            expect(healRestaurantRecord(fresh, NOW)).toBe(fresh);
        });
    });

    it('counts stars into café level and keeps the best day per layout', () => {
        const day = settleDay({ ...emptyRestaurantRecord(), xp: R.levelStars[1] - 1 }, outcome({ stars: 3 }), DAY);
        expect(day.levelBefore).toBe(0);
        expect(day.levelAfter).toBe(cafeLevel(R.levelStars[1] + 2));
        expect(day.record.best['diner']).toEqual({ score: 600, stars: 3 });
        expect(day.starItem).toBe(starGrantItem('ck1'));
        expect(R.starGrantPool).toContain(day.starItem);

        const worse = settleDay(day.record, outcome({ key: 'ck2', takings: 100, stars: 1 }), DAY);
        expect(worse.newBest).toBe(false);
        expect(worse.record.best['diner']).toEqual({ score: 600, stars: 3 });
        expect(worse.starItem).toBeNull();
    });

    it('bounds the pay-once ledger', () => {
        let record = emptyRestaurantRecord();
        for (let i = 0; i < R.run.paidKeysKept + 5; i++) {
            record = settleDay(record, outcome({ key: `ck${i}`, takings: 0, stars: 0 }), DAY).record;
        }
        expect(record.paidServices.length).toBe(R.run.paidKeysKept);
        expect(record.paidServices.at(-1)).toBe(`ck${R.run.paidKeysKept + 4}`);
    });

    const end = (days: number, completed: boolean) => ({ runId: 'rnA', daysPlayed: days, completed, takings: days * 500 });

    it('a run that ends early has nothing more to pay: its days paid their whole shares', () => {
        let record = emptyRestaurantRecord();
        for (const share of [500, 500, 500]) record = earnInRun(record, 'rnA', share);
        const over = endRun(record, end(3, false), new Date(0));
        expect(over).toMatchObject({ bonus: 0, earned: 1500, newBestRun: true, settled: true });
        expect(runPayFor(over.record, 'rnA')).toBeNull();
        expect(endRun(reload(over.record), end(3, false), new Date(0))).toMatchObject({ bonus: 0, settled: false });
    });

    it('finishing day 10 pays the bonus once, and counts the run', () => {
        const over = endRun(earnInRun(emptyRestaurantRecord(), 'rnA', 1000), end(10, true), new Date(0));
        expect(over.bonus).toBe(200);
        expect(over.record.runsCompleted).toBe(1);
        expect(endRun(reload(over.record), end(10, true), new Date(0)).bonus).toBe(0);
    });

    it('pays every old bank in full whatever its age, once, and counts its days toward the run’s bonus', () => {
        const old = restaurantRecordOf({ v: 1, bank: [
            { runId: 'rnA', since: DAY, days: [{ day: 1, share: 300 }, { day: 2, share: 200 }] },
            { runId: 'rnB', since: '2026-01-01', days: [{ day: 1, share: 70 }] },
        ] });
        const paid = payOldBanks(old);
        expect(paid.pay).toBe(570);
        expect(runPayFor(paid.record, 'rnA')).toEqual({ runId: 'rnA', earned: 500 });
        expect(payOldBanks(reload(paid.record)).pay).toBe(0);
    });

    it('over any shares and any way out, a run pays its shares, and ten days come to ×1.2 of them as before', () => {
        const next = mulberry32(20261224);
        for (let trial = 0; trial < 2000; trial++) {
            const days = 1 + Math.floor(next() * R.run.days);
            const completed = days === R.run.days && next() < 0.8;
            const shares = Array.from({ length: days }, () => Math.floor(next() * 1200));
            const sum = shares.reduce((a, b) => a + b, 0);
            const record = shares.reduce((r, share) => earnInRun(reload(r), 'rnA', share), emptyRestaurantRecord());
            const over = endRun(record, end(days, completed), new Date(0));
            expect(over.earned).toBe(sum);
            expect(over.bonus).toBeGreaterThanOrEqual(0);
            expect(sum + over.bonus, JSON.stringify({ shares, completed })).toBe(completed ? Math.round(sum * 1.2) : sum);
        }
    });

    it('remembers a bounded number of open runs, the newest', () => {
        let record = emptyRestaurantRecord();
        for (let i = 0; i < R.run.runPayKept + 3; i++) record = earnInRun(record, `rn${i}`, 10);
        expect(record.runPay).toHaveLength(R.run.runPayKept);
        expect(runPayFor(record, 'rn0')).toBeNull();
    });

    it('reads a malformed record as empty, field by field', () => {
        expect(restaurantRecordOf(undefined)).toEqual(emptyRestaurantRecord());
        expect(restaurantRecordOf({ v: 2, xp: 50 })).toEqual(emptyRestaurantRecord());
        const read = restaurantRecordOf({ v: 1, xp: -4, dishes: ['x', 3], best: { diner: { score: 'a', stars: 9 } } });
        expect(read.xp).toBe(0);
        expect(read.dishes).toEqual(['x']);
        expect(read.best['diner']).toEqual({ score: 0, stars: 3 });
    });

    it('names the café (R18): kept across a reload, refused by the sign’s rule, empty for Spinda’s own', () => {
        const named = renameCafe(emptyRestaurantRecord(), '  Marill’s  Diner ');
        expect(named).toMatchObject({ cafeName: 'Marill’s Diner' });
        expect(reload(named as PmdRestaurantRecord).cafeName).toBe('Marill’s Diner');
        expect(renameCafe(emptyRestaurantRecord(), 'x'.repeat(R.run.signMaxChars + 1))).toBe('long');
        expect(renameCafe(emptyRestaurantRecord(), 'Shit Shack')).toBe('filtered');
        const plain = renameCafe(named as PmdRestaurantRecord, '');
        expect(plain).not.toHaveProperty('cafeName');
        // A stored name no sign would hang reads as the default, not as a broken record.
        expect(restaurantRecordOf({ v: 1, cafeName: 'x'.repeat(40) })).not.toHaveProperty('cafeName');
        expect(restaurantRecordOf({ v: 1, cafeName: 7 })).not.toHaveProperty('cafeName');
    });

    it('keeps a Zosma café preset (doc 75 §2.4): read clean across a reload, nothing half-valid stored', () => {
        const kept = setZosmaPreset(emptyRestaurantRecord(), { menu: ['steak', 'oran_stew', 'dream_juice'], theme: 'mint' });
        expect(reload(kept)).toMatchObject({ zosmaMenu: ['steak', 'oran_stew', 'dream_juice'], zosmaTheme: 'mint' });
        // A dish with no recipe and a repeat are dropped; a menu longer than a service's is not kept.
        expect(restaurantRecordOf({ v: 1, zosmaMenu: ['steak', 'steak', 'mystery', 4, 'hotcakes'] }).zosmaMenu).toEqual([
            'steak',
            'hotcakes',
        ]);
        const tooMany = ['steak', 'hotcakes', 'apple_slices', 'oran_stew', 'sitrus_sizzle', 'dream_juice'];
        expect(restaurantRecordOf({ v: 1, zosmaMenu: tooMany })).not.toHaveProperty('zosmaMenu');
        expect(setZosmaPreset(kept, { menu: [], theme: 'Not A Theme!' })).not.toHaveProperty('zosmaMenu');
        expect(setZosmaPreset(kept, { menu: [], theme: 'Not A Theme!' })).not.toHaveProperty('zosmaTheme');
        expect(restaurantRecordOf({ v: 1, zosmaTheme: 9 })).not.toHaveProperty('zosmaTheme');
        // The name stays the sign's own field.
        expect(setZosmaPreset({ ...emptyRestaurantRecord(), cafeName: 'Bolt' }, { menu: [], theme: 'mint' }).cafeName).toBe('Bolt');
    });

    it('unlocks dishes by café level', () => {
        const fresh = emptyRestaurantRecord();
        expect(unlockedDishes(fresh)).toContain('apple_slices');
        expect(unlockedDishes(fresh)).not.toContain('wonder_parfait');
        expect(unlockedDishes({ ...fresh, dishes: ['wonder_parfait'] })).toContain('wonder_parfait');
    });
});

describe('levelUnlocks — what a café level opens (§1.5, §15.1)', () => {
    it('names the tier\'s dishes, the layouts and the upgrades that unlock at the level', () => {
        const one = levelUnlocks(1);
        expect(one).toContain('story.restaurant.dish.gummi_salad');
        expect(one).toContain('story.restaurant.upgrade.kecleon_knife.name');
        expect(one).not.toContain('story.restaurant.dish.apple_slices');
        expect(levelUnlocks(3)).toContain('story.restaurant.blueprint.split');
        expect(levelUnlocks(3)).toContain('story.restaurant.dish.wonder_parfait');
    });

    it('opens something at every level up to the full shop (§15.1: level 5)', () => {
        for (let level = 1; level <= 5; level++) {
            expect(levelUnlocks(level).length, `level ${level}`).toBeGreaterThan(0);
        }
    });
});

describe('unlockEverything — the Dev tools hub\'s café unlock (#4264 item 13)', () => {
    const all = unlockEverything(emptyRestaurantRecord());

    it('unlocks every dish, both by level and as a prize', () => {
        expect(unlockedDishes(all)).toEqual(RECIPES.map(dish => dish.id));
        expect([...all.dishes].sort()).toEqual(RECIPES.map(dish => dish.id).sort());
    });

    it('unlocks every blueprint', () => {
        expect([...all.blueprints].sort()).toEqual(BLUEPRINTS.map(blueprint => blueprint.id).sort());
    });

    it('owns every record track', () => {
        expect([...(all.records ?? [])].sort()).toEqual([...RESTAURANT_RECORD_TRACKS].sort());
    });

    it('owns every cosmetic', () => {
        for (const cosmetic of CAFE_COSMETICS) expect(ownsCafeCosmetic(all, cosmetic.id), cosmetic.id).toBe(true);
    });

    it('reaches the top café level, which covers every upgrade and every layout', () => {
        const level = cafeLevel(all.xp);
        expect(level).toBe(R.levelStars.length - 1);
        for (const id of UPGRADE_IDS) expect(upgradeRow(id)!.level, id).toBeLessThanOrEqual(level);
        for (const blueprint of BLUEPRINTS) expect(blueprint.unlockLevel, blueprint.id).toBeLessThanOrEqual(level);
        for (const dish of RECIPES) expect(dish.tier, dish.id).toBeLessThanOrEqual(level);
    });

    it('only adds: earned xp, prizes, records and the worn cosmetics are kept', () => {
        const earned: PmdRestaurantRecord = {
            ...emptyRestaurantRecord(),
            xp: 999,
            dishes: ['wonder_parfait'],
            records: [RESTAURANT_RECORD_TRACKS[1]],
            cosmetics: { owned: ['awning_mint'], awning: 'awning_mint' },
            cafeName: 'Bolt',
        };
        const next = unlockEverything(earned);
        expect(next.xp).toBe(999);
        expect(next.dishes.filter(id => id === 'wonder_parfait')).toHaveLength(1);
        expect(next.records?.filter(id => id === RESTAURANT_RECORD_TRACKS[1])).toHaveLength(1);
        expect(next.cosmetics?.awning).toBe('awning_mint');
        expect(next.cafeName).toBe('Bolt');
        expect(unlockEverything(next)).toEqual(next);
    });

    it('survives the record\'s own sanitiser', () => {
        expect(restaurantRecordOf(JSON.parse(JSON.stringify(all)))).toEqual(restaurantRecordOf(all));
        expect(restaurantRecordOf(all).cosmetics?.owned).toHaveLength(CAFE_COSMETICS.length);
    });
});

describe('the Weekly Shift (doc 45 §20.4, §20.5)', () => {
    const WEEK = '2026-W39';
    const shift = (over: Partial<Parameters<typeof settleWeekly>[1]> = {}): Parameters<typeof settleWeekly>[1] => ({
        week: WEEK,
        blueprintId: 'terrace',
        takings: 600,
        served: 11,
        stars: 3,
        chefs: 1,
        account: null,
        ...over,
    });

    it('pays the first finish as an ordinary service, inside the day\'s budget, stars and item included', () => {
        const record = { ...emptyRestaurantRecord(), dayKey: DAY, pokeToday: R.run.fullPayPokePerDay - 100 };
        const first = settleWeekly(record, shift(), DAY);
        const ordinary = settleDay(record, outcome({ key: weeklyServiceKey(WEEK), takings: 600, stars: 3 }), DAY);
        expect(first).toMatchObject({
            fresh: true,
            share: ordinary.share,
            capped: ordinary.capped,
            starItem: ordinary.starItem,
            levelAfter: ordinary.levelAfter,
            newWeeklyBest: true,
        });
        expect(first.record.paidServices).toEqual([`weekly:${WEEK}`]);
        expect(first.record.weekly).toEqual({ week: WEEK, takings: 600, served: 11, paid: true });
    });

    it('never touches the best day per layout: the shift\'s upgrades are lent', () => {
        const record = { ...emptyRestaurantRecord(), best: { terrace: { score: 200, stars: 1 } } };
        const settled = settleWeekly(record, shift(), DAY);
        expect(settled.newBest).toBe(false);
        expect(settled.record.best).toEqual(record.best);
    });

    it('keeps the best: a lower or equal try never replaces it, a higher one does with its own served', () => {
        let record = settleWeekly(emptyRestaurantRecord(), shift(), DAY).record;
        for (const takings of [599, 600]) {
            const worse = settleWeekly(reload(record), shift({ takings, served: 20 }), DAY);
            expect(worse.newWeeklyBest).toBe(false);
            expect(worse.best).toEqual({ takings: 600, served: 11 });
            record = worse.record;
        }
        const better = settleWeekly(reload(record), shift({ takings: 700, served: 9 }), DAY);
        expect(better.newWeeklyBest).toBe(true);
        expect(weeklyBestOf(better.record, WEEK)).toEqual({ takings: 700, served: 9 });
    });

    it('pays a replay nothing, even after the ledger has forgotten the week', () => {
        let record = settleWeekly(emptyRestaurantRecord(), shift(), DAY).record;
        for (let i = 0; i < R.run.paidKeysKept; i++) {
            record = settleDay(record, outcome({ key: `ck${i}`, takings: 0, stars: 0 }), DAY).record;
        }
        expect(record.paidServices).not.toContain(weeklyServiceKey(WEEK));
        const replay = settleWeekly(reload(record), shift({ takings: 900 }), DAY);
        expect(replay).toMatchObject({ fresh: false, share: 0, capped: 0, starItem: null, newWeeklyBest: true });
        expect(replay.record.xp).toBe(record.xp);
        expect(replay.record.pokeToday).toBe(record.pokeToday);
    });

    it('starts a new week over: its first finish pays, and last week\'s best is gone', () => {
        const last = settleWeekly(emptyRestaurantRecord(), shift(), DAY).record;
        const next = settleWeekly(last, shift({ week: '2026-W40', takings: 100, served: 2 }), DAY);
        expect(next.fresh).toBe(true);
        expect(next.record.weekly).toEqual({ week: '2026-W40', takings: 100, served: 2, paid: true });
        expect(weeklyBestOf(next.record, WEEK)).toBeNull();
    });

    it('pays no second time on a clock wound back a week, and still keeps the try', () => {
        const ahead = settleWeekly(emptyRestaurantRecord(), shift({ week: '2026-W40' }), DAY).record;
        const back = settleWeekly(ahead, shift({ takings: 50, served: 1 }), DAY);
        expect(back).toMatchObject({ fresh: false, share: 0, best: { takings: 50, served: 1 } });
    });

    describe('what the friends board is still owed', () => {
        const [A, B] = [7, 8];
        const best = { takings: 600, served: 11 };
        const played = (account: number | null) => settleWeekly(emptyRestaurantRecord(), shift({ account }), DAY).record;

        it('is the best until it is answered for, across a reload; a better try is owed again', () => {
            const record = reload(played(A));
            expect(weeklyBestToSend(record, WEEK, A)).toEqual(best);
            for (const board of ['sent', 'closed'] as const) {
                const answered = reload(answerWeeklyBest(record, WEEK, best, A, board));
                expect(answered.weekly).toEqual({ week: WEEK, ...best, paid: true, account: A, board });
                expect(weeklyBestToSend(answered, WEEK, A)).toBeNull();
                // A worse try leaves the answer standing.
                const worse = settleWeekly(answered, shift({ takings: 10, account: A }), DAY).record;
                expect(weeklyBestToSend(worse, WEEK, A)).toBeNull();
                const better = settleWeekly(answered, shift({ takings: 700, served: 12, account: A }), DAY).record;
                expect(weeklyBestToSend(better, WEEK, A)).toEqual({ takings: 700, served: 12 });
            }
        });

        it('is nothing once the week has turned', () => {
            expect(weeklyBestToSend(played(A), '2026-W40', A)).toBeNull();
            expect(weeklyBestToSend(emptyRestaurantRecord(), WEEK, A)).toBeNull();
        });

        it('is not another account\'s best, which their own first try replaces, paying nothing twice', () => {
            const carried = played(A);
            expect(weeklyBestToSend(carried, WEEK, B)).toBeNull();
            expect(answerWeeklyBest(carried, WEEK, best, B, 'sent')).toBe(carried);
            const own = settleWeekly(carried, shift({ takings: 100, served: 2, account: B }), DAY);
            expect(own).toMatchObject({ fresh: false, share: 0, newWeeklyBest: true });
            expect(weeklyBestToSend(own.record, WEEK, B)).toEqual({ takings: 100, served: 2 });
        });

        it('is a guest\'s best for the account their save became, and then that account\'s alone', () => {
            const guest = played(null);
            expect(weeklyBestToSend(guest, WEEK, B)).toEqual(best);
            expect(answerWeeklyBest(guest, WEEK, best, B, 'sent').weekly).toMatchObject({ account: B, board: 'sent' });
        });

        it('leaves a better try settled during the send still to be sent', () => {
            const better = settleWeekly(played(A), shift({ takings: 700, account: A }), DAY).record;
            expect(answerWeeklyBest(better, WEEK, best, A, 'sent')).toBe(better);
        });
    });

    it('reads a stored week defensively, field by field', () => {
        const read = (weekly: unknown) => restaurantRecordOf({ ...emptyRestaurantRecord(), weekly }).weekly;
        expect(read({ week: WEEK, takings: 10.7, served: -2, paid: 'yes', account: 'x', board: 'maybe' })).toEqual({ week: WEEK, takings: 10, served: 0, paid: false });
        for (const bad of [undefined, null, 'x', [], {}, { week: 39 }, { week: 'last week', takings: 5 }]) expect(read(bad)).toBeUndefined();
        expect('weekly' in restaurantRecordOf({ ...emptyRestaurantRecord(), weekly: 'x' })).toBe(false);
    });
});
