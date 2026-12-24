import { CafeThemeIdSchema, gameDayKey, hashString, healGameDayStamp, parseRaidWeekKey } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../../shared/config/balance.config';
import { RECIPES } from '../../../../shared/config/cafe/recipes.config';
import { BLUEPRINTS } from '../../config/restaurant/blueprints';
import type { RestaurantCheckpoint } from '../kitchen/kitchen-run';
import { budgetedShare, keepCheckpoints, survivalMult } from '../kitchen/kitchen-run';
import { sanitizeRewardFields } from './restaurant-rewards';
import type { CafeNameRefusal } from '../kitchen/cafe-sign';
import { cafeNameOf, checkCafeName } from '../kitchen/cafe-sign';
import { isRecord } from '../../../../shared/lib/util/is-record';
import { cafeMealBuff } from '../../../../shared/config/cafe/cafe-meals.config';
import { cafeMealHolds } from '../../../../shared/lib/cafe-meal/cafe-meal';
import { RESTAURANT_RECORD_TRACKS } from '../../../../shared/config/music-registry';
import { CAFE_COSMETICS } from '../../config/restaurant-quests.config';
import type { RestaurantBank, RestaurantOwed, RestaurantRecordOf, RestaurantRunPay, RestaurantWeekly } from '../../../../shared/types/records/restaurant';

/** The café's record (doc 34): what the save stores, with this café's run checkpoints. */
export type PmdRestaurantRecord = RestaurantRecordOf<RestaurantCheckpoint>;

/**
 * Spinda's Café's own save record (doc 45 §7.3, as §16.6 extends it) — and
 * the only place its arithmetic is written: the pay-once ledger, D2's split
 * under D5's Poké budget, the per-day bank and the run's payout, café level
 * and what it unlocks, the best day per layout.
 *
 * Pure and local, like `dojo-tickets.ts`. Every client computes its OWN
 * chef's pay from its own replicated final state (doc 45 §3.9: pay is an
 * owner fact), so nothing here reads the network or trusts a peer — a
 * modified client can pay itself more, and nothing it earns can reach the
 * Post Vault, the same accepted risk as every other minigame (§7.1).
 *
 * The record is `v: 1` from its first day with every run and reward field
 * (§16.6), so there is no migration step: `restaurantRecordOf` is a
 * SANITISER — a save written by a newer or a broken client is read field by
 * field, and a field that is not what it claims to be reads as empty.
 *
 * Day keys are the GAME day (`gameDayKey`, 02:00 America/New_York — owner
 * decision #1453), the boundary every other cap and the daily content roll
 * on. A save written before that holds device-local keys; the budget's
 * stamp is healed on read (`restaurantRecordForDay`).
 */

const R = BALANCE.restaurant;
const RUN = R.run;

export function emptyRestaurantRecord(): PmdRestaurantRecord {
    return { v: 1, xp: 0, dishes: [], blueprints: [], best: {}, paidServices: [] };
}

// ─── reading ───

const strings = (value: unknown): string[] =>
    Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
const count = (value: unknown): number =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;

/**
 * The record as stored, read defensively. `townRecords` is `z.unknown()` in
 * the save contract, so nothing upstream has checked this shape.
 */
export function restaurantRecordOf(raw: unknown): PmdRestaurantRecord {
    if (!isRecord(raw) || raw['v'] !== 1) return emptyRestaurantRecord();
    const best: PmdRestaurantRecord['best'] = {};
    if (isRecord(raw['best'])) {
        for (const [id, row] of Object.entries(raw['best'])) {
            if (isRecord(row)) best[id] = { score: count(row['score']), stars: Math.min(3, count(row['stars'])) };
        }
    }
    const bank: RestaurantBank[] = Array.isArray(raw['bank'])
        ? raw['bank'].filter(isRecord).flatMap(row =>
              typeof row['runId'] === 'string'
                  ? [
                        {
                            runId: row['runId'],
                            since: typeof row['since'] === 'string' ? row['since'] : '',
                            days: Array.isArray(row['days'])
                                ? row['days']
                                      .filter(isRecord)
                                      .map(d => ({ day: count(d['day']), share: count(d['share']) }))
                                : [],
                        },
                    ]
                  : [],
          )
        : [];
    const record: PmdRestaurantRecord = {
        ...(raw as unknown as PmdRestaurantRecord),
        v: 1,
        xp: count(raw['xp']),
        dishes: strings(raw['dishes']),
        blueprints: strings(raw['blueprints']),
        best,
        paidServices: strings(raw['paidServices']),
        pokeToday: count(raw['pokeToday']),
        bank,
        runPay: runPayOf(raw['runPay']),
        owed: owedOf(raw['owed']),
        runs: Array.isArray(raw['runs']) ? (raw['runs'].filter(isRecord) as unknown as RestaurantCheckpoint[]) : [],
        runsCompleted: count(raw['runsCompleted']),
    };
    // The reward fields (§16.4) are read clean or not at all: the spread above
    // copied whatever was stored under them.
    const rewards = sanitizeRewardFields(raw);
    delete record.quests;
    delete record.milestones;
    delete record.records;
    delete record.cosmetics;
    Object.assign(record, rewards);
    if (typeof raw['dayKey'] !== 'string') delete record.dayKey;
    if (raw['tutorialDone'] !== true) delete record.tutorialDone;
    const cafeName = cafeNameOf(raw['cafeName']);
    if (cafeName === undefined) delete record.cafeName;
    else record.cafeName = cafeName;
    const zosmaMenu = zosmaMenuOf(raw['zosmaMenu']);
    if (zosmaMenu === undefined) delete record.zosmaMenu;
    else record.zosmaMenu = zosmaMenu;
    if (!CafeThemeIdSchema.safeParse(raw['zosmaTheme']).success) delete record.zosmaTheme;
    const meal = raw['meal'];
    if (isRecord(meal) && typeof meal['dish'] === 'string' && cafeMealBuff(meal['dish']) !== null && typeof meal['day'] === 'string') {
        record.meal = { dish: meal['dish'], day: meal['day'] };
    } else delete record.meal;
    const wage = raw['zosmaWage'];
    if (isRecord(wage) && typeof wage['day'] === 'string') {
        record.zosmaWage = { day: wage['day'], earned: count(wage['earned']) };
    } else delete record.zosmaWage;
    const weekly = weeklyOf(raw['weekly']);
    if (weekly === undefined) delete record.weekly;
    else record.weekly = weekly;
    return record;
}

/** Stored run pay, row by row: a row with no run id is dropped. */
function runPayOf(raw: unknown): RestaurantRunPay[] {
    if (!Array.isArray(raw)) return [];
    return raw.filter(isRecord).flatMap(row =>
        typeof row['runId'] === 'string'
            ? [{
                  runId: row['runId'],
                  since: typeof row['since'] === 'string' ? row['since'] : '',
                  earned: count(row['earned']),
                  paid: count(row['paid']),
              }]
            : [],
    );
}

/** Stored payments on their way to the wallet: a row with no id or no amount is dropped. */
function owedOf(raw: unknown): RestaurantOwed[] {
    if (!Array.isArray(raw)) return [];
    return raw.filter(isRecord).flatMap(row => {
        const amount = count(row['amount']);
        return typeof row['id'] === 'string' && amount > 0 ? [{ id: row['id'], amount }] : [];
    });
}

/** A stored weekly shift: a real week key, its counts clean; else undefined. */
function weeklyOf(raw: unknown): RestaurantWeekly | undefined {
    if (!isRecord(raw) || typeof raw['week'] !== 'string' || parseRaidWeekKey(raw['week']) === null) return undefined;
    return {
        week: raw['week'],
        takings: count(raw['takings']),
        served: count(raw['served']),
        paid: raw['paid'] === true,
    };
}

// ─── the Zosma café's meal and wage (#4189, doc 75 §2.6, §4.3) ───

/**
 * The record with `dish` eaten on game day `dayKey`: the meal stamp
 * REPLACED, never added to, so one meal (the last) is all a player carries.
 * A dish this build has no meal row for leaves the record as it was.
 */
export function eatMeal(record: PmdRestaurantRecord, dish: string, dayKey: string): PmdRestaurantRecord {
    if (cafeMealBuff(dish) === null) return record;
    return { ...record, meal: { dish, day: dayKey } };
}

/**
 * Spend the meal stamp for a run starting on game day `today`: the record
 * with no stamp, and the dish when it still counted (`cafeMealHolds`), else
 * `null`. A stale stamp is cleared too. One run per meal.
 */
export function takeMeal(record: PmdRestaurantRecord, today: string): { record: PmdRestaurantRecord; dish: string | null } {
    const meal = record.meal;
    if (!meal) return { record, dish: null };
    const next: PmdRestaurantRecord = { ...record };
    delete next.meal;
    return { record: next, dish: cafeMealHolds(meal.day, today) ? meal.dish : null };
}

/**
 * Credit one dish's wage on game day `dayKey` (§2.6): `BALANCE.cafeMeal.wage`,
 * or what is left under `wageDailyCap` today (0 once it is reached). A new
 * day starts the tally at 0; a stamp AHEAD of `dayKey` (a clock wound back)
 * is healed onto it with its tally kept, never read as a new day.
 */
export function creditWage(record: PmdRestaurantRecord, dayKey: string): { record: PmdRestaurantRecord; credited: number } {
    const { wage, wageDailyCap } = BALANCE.cafeMeal;
    const was = record.zosmaWage;
    const sameDay = was !== undefined && healGameDayStamp(was.day, dayKey) === dayKey;
    const earned = sameDay ? was.earned : 0;
    const credited = Math.max(0, Math.min(wage, wageDailyCap - earned));
    if (credited === 0 && sameDay && was.day === dayKey) return { record, credited };
    return { record: { ...record, zosmaWage: { day: dayKey, earned: earned + credited } }, credited };
}

/** A stored Zosma menu: distinct dish ids this build has a recipe for, at most a service's worth; else undefined. */
function zosmaMenuOf(raw: unknown): string[] | undefined {
    if (!Array.isArray(raw)) return undefined;
    const known = new Set(RECIPES.map(dish => dish.id));
    const menu = [...new Set(raw.filter((id): id is string => typeof id === 'string' && known.has(id)))];
    return menu.length > 0 && menu.length <= BALANCE.restaurantLobby.menuMax ? menu : undefined;
}

/**
 * The record with a new Zosma preset (doc 75 §2.4): the menu and the theme a
 * head chef last set. The name is `renameCafe`'s. A menu `zosmaMenuOf` would
 * not read back is left out rather than stored half-valid.
 */
export function setZosmaPreset(
    record: PmdRestaurantRecord,
    preset: { menu: readonly string[]; theme: string },
): PmdRestaurantRecord {
    const next: PmdRestaurantRecord = { ...record };
    const menu = zosmaMenuOf([...preset.menu]);
    if (menu === undefined) delete next.zosmaMenu;
    else next.zosmaMenu = menu;
    if (CafeThemeIdSchema.safeParse(preset.theme).success) next.zosmaTheme = preset.theme;
    else delete next.zosmaTheme;
    return next;
}

/**
 * Rename the café (R18): the record with `raw` as its sign, `''` taking it
 * back to Spinda's own — or why not (`addCafeCosmetic`'s shape).
 */
export function renameCafe(record: PmdRestaurantRecord, raw: string): PmdRestaurantRecord | CafeNameRefusal {
    const check = checkCafeName(raw);
    if (!check.ok) return check.reason;
    const next: PmdRestaurantRecord = { ...record };
    if (check.name === '') delete next.cafeName;
    else next.cafeName = check.name;
    return next;
}

/**
 * The record with its budget's stamp healed onto the game day of `now`
 * (`healGameDayStamp`) and nothing else moved: a stamp ahead of today — a
 * device-local key written east of New York — is clamped to today, so the
 * Poké it counted stays counted. The SAME object when nothing moved; a new
 * one is a heal for the caller to persist, or the clamped stamp reads as
 * "today" again on the next game day and that Poké counts twice.
 */
export function healRestaurantRecord(record: PmdRestaurantRecord, now: Date): PmdRestaurantRecord {
    const dayKey = healGameDayStamp(record.dayKey, gameDayKey(now));
    return dayKey === record.dayKey || !dayKey ? record : { ...record, dayKey };
}

/**
 * The record with its budget rolled over to `dayKey`, a game day key: a new
 * day starts at 0, and a stamp AHEAD of `dayKey` is healed to it with its
 * count kept (see `healRestaurantRecord`), never read as a new day.
 */
export function restaurantRecordForDay(record: PmdRestaurantRecord, dayKey: string): PmdRestaurantRecord {
    const healed = healGameDayStamp(record.dayKey, dayKey);
    if (healed !== dayKey) return { ...record, dayKey, pokeToday: 0 };
    return record.dayKey === dayKey ? record : { ...record, dayKey };
}

// ─── level and unlocks (§1.5) ───

/** Café level from all-time stars: the last `levelStars` threshold reached. */
export function cafeLevel(xp: number): number {
    let level = 0;
    R.levelStars.forEach((need, at) => {
        if (xp >= need) level = at;
    });
    return level;
}

/** Stars still needed for the next level, or null at the top. */
export function starsToNextLevel(xp: number): number | null {
    const next = R.levelStars[cafeLevel(xp) + 1];
    return next === undefined ? null : next - xp;
}

/**
 * What reaching café `level` opens, by name key (§1.5, §15.1): the dishes of
 * that tier, the layouts that unlock there, and the upgrades the shop starts
 * selling. The results card names them on a level-up, so a level is a thing
 * you can see rather than a number.
 */
export function levelUnlocks(level: number): string[] {
    const upgrades = BALANCE.restaurant.upgrades as Record<string, { level: number }>;
    return [
        ...RECIPES.filter(dish => dish.tier === level).map(dish => dish.nameKey),
        ...BLUEPRINTS.filter(blueprint => blueprint.unlockLevel === level).map(blueprint => blueprint.nameKey),
        ...Object.keys(upgrades)
            .filter(id => upgrades[id].level === level)
            .map(id => `story.restaurant.upgrade.${id}.name`),
    ];
}

/** Dish ids the café cooks: every dish at or under its level's tier, plus prizes. */
export function unlockedDishes(record: PmdRestaurantRecord): string[] {
    const level = cafeLevel(record.xp);
    return RECIPES.filter(dish => dish.tier <= level || record.dishes.includes(dish.id)).map(dish => dish.id);
}

/** `have` with every id of `all` it lacks appended, in `all`'s order. */
function withEvery(have: readonly string[], all: readonly string[]): string[] {
    const held = new Set(have);
    return [...have, ...all.filter(id => !held.has(id))];
}

/**
 * Everything the café can unlock, at once — the Dev tools hub's *Unlock
 * everything* (#4264 item 13), never a player's path. The top café level by
 * `xp` (so every tier's dishes, every layout and every upgrade the till
 * sells by level), and as prizes as well every dish, every layout, every
 * radio record and every cosmetic owned. Additive only: nothing earned is
 * lowered or dropped, the worn cosmetics stay worn, and an already-unlocked
 * record comes back unchanged in content.
 */
export function unlockEverything(record: PmdRestaurantRecord): PmdRestaurantRecord {
    const topXp = R.levelStars[R.levelStars.length - 1];
    const cosmetics = record.cosmetics ?? { owned: [] };
    return {
        ...record,
        xp: Math.max(record.xp, topXp),
        dishes: withEvery(record.dishes, RECIPES.map(dish => dish.id)),
        blueprints: withEvery(record.blueprints, BLUEPRINTS.map(blueprint => blueprint.id)),
        records: withEvery(record.records ?? [], RESTAURANT_RECORD_TRACKS),
        cosmetics: { ...cosmetics, owned: withEvery(cosmetics.owned, CAFE_COSMETICS.map(c => c.id)) },
    };
}

// ─── pay ───

/** A finished day as this player's client saw it — the machine's replicated final state, reduced. */
export interface RestaurantDayOutcome {
    /** The pay-once key: a one-day service's id, or `runId:day`. */
    key: string;
    blueprintId: string;
    takings: number;
    stars: number;
    /** Chefs who cooked it — the D2 divisor. */
    chefs: number;
}

/** What settling a day did, for the results dialog to report truthfully. */
export interface RestaurantDaySettle {
    record: PmdRestaurantRecord;
    /** Your share of the day, before a run's survival multiplier. */
    share: number;
    /** What D5's budget held back from the share (the half above the line) — shown, never silent. */
    capped: number;
    /** False when this key had already been settled (a reload): nothing moved. */
    fresh: boolean;
    /** The 3★ item (§7.1), or null. */
    starItem: string | null;
    /** Café level before and after the day's stars. */
    levelBefore: number;
    levelAfter: number;
    /** A new best day on this layout. */
    newBest: boolean;
}

/** The 3★ grant's item: a fixed pick per key, so a retried grant names the same item. */
export function starGrantItem(key: string): string {
    const pool = R.starGrantPool;
    return pool[hashString(`restaurant-stars:${key}`) % pool.length];
}

/**
 * Settle one finished day on this player's record: the pay-once key, D2's
 * split under D5's budget, stars into café xp, the best day on the layout.
 * A key already on the ledger is a no-op (`fresh: false`), which is what
 * makes a reload unable to pay twice. What reaches the wallet is the
 * caller's: the share itself for a one-day service, `payRunDay` for a run's.
 */
export function settleDay(
    current: PmdRestaurantRecord,
    outcome: RestaurantDayOutcome,
    dayKey: string,
): RestaurantDaySettle {
    const record = restaurantRecordForDay(current, dayKey);
    const levelBefore = cafeLevel(record.xp);
    if (record.paidServices.includes(outcome.key)) return alreadySettled(current);
    const pokeToday = record.pokeToday ?? 0;
    const share = budgetedShare(outcome.takings, outcome.chefs, pokeToday);
    const uncapped = budgetedShare(outcome.takings, outcome.chefs, 0);
    const stars = Math.max(0, Math.min(3, Math.floor(outcome.stars)));
    const xp = record.xp + stars;
    const was = record.best[outcome.blueprintId];
    const newBest = !was || outcome.takings > was.score || stars > was.stars;
    const best = newBest
        ? {
              ...record.best,
              [outcome.blueprintId]: {
                  score: Math.max(outcome.takings, was?.score ?? 0),
                  stars: Math.max(stars, was?.stars ?? 0),
              },
          }
        : record.best;
    return {
        record: {
            ...record,
            xp,
            best,
            pokeToday: pokeToday + share,
            paidServices: [...record.paidServices, outcome.key].slice(-RUN.paidKeysKept),
        },
        share,
        capped: Math.max(0, uncapped - share),
        fresh: true,
        starItem: stars >= 3 ? starGrantItem(outcome.key) : null,
        levelBefore,
        levelAfter: cafeLevel(xp),
        newBest,
    };
}

/** A day whose key was settled before: nothing moves. */
function alreadySettled(record: PmdRestaurantRecord): RestaurantDaySettle {
    const level = cafeLevel(record.xp);
    return {
        record,
        share: 0,
        capped: 0,
        fresh: false,
        starItem: null,
        levelBefore: level,
        levelAfter: level,
        newBest: false,
    };
}

// ─── the Weekly Shift (doc 45 §20) ───

/** The Weekly Shift's pay-once key: one a game week, however often it is played. */
export function weeklyServiceKey(week: string): string {
    return `weekly:${week}`;
}

/** A player's best try at one week's shift. */
export type RestaurantWeeklyBest = Pick<RestaurantWeekly, 'takings' | 'served'>;

/** This player's best at `week`'s shift, or null when they have not finished it that week. */
export function weeklyBestOf(record: PmdRestaurantRecord, week: string): RestaurantWeeklyBest | null {
    const weekly = record.weekly;
    return weekly?.week === week ? { takings: weekly.takings, served: weekly.served } : null;
}

/**
 * Settle one finished Weekly Shift. The week's first finish pays exactly as
 * an ordinary service does (`settleDay`); every later one pays nothing and
 * can only raise the week's best. The best day per layout is never touched:
 * the shift's upgrades are lent, and would beat days the player paid for.
 *
 * The paid mark is read off `record.weekly` as well as the ledger, which
 * forgets a key after `paidKeysKept` services. A mark for a week AHEAD of
 * this one was written by a clock since wound back, and counts as this
 * week's, as `healGameDayStamp` reads a day stamp from the future.
 */
export function settleWeekly(
    current: PmdRestaurantRecord,
    outcome: Omit<RestaurantDayOutcome, 'key'> & { week: string; served: number },
    dayKey: string,
): RestaurantDaySettle & { best: RestaurantWeeklyBest; newWeeklyBest: boolean } {
    const { week, takings, served } = outcome;
    const paid = current.weekly?.paid === true && current.weekly.week >= week;
    const day = paid ? alreadySettled(current) : settleDay(current, { ...outcome, key: weeklyServiceKey(week) }, dayKey);
    const was = weeklyBestOf(current, week);
    const newWeeklyBest = was === null || takings > was.takings;
    const best = newWeeklyBest ? { takings, served } : was;
    return {
        ...day,
        record: { ...day.record, best: current.best, weekly: { week, ...best, paid: true } },
        newBest: false,
        best,
        newWeeklyBest,
    };
}

// ─── a run's pay, day by day (§16.4) ───

/** What a run has earned and paid so far, or null when this save has no open pay for it. */
export function runPayFor(record: PmdRestaurantRecord, runId: string): RestaurantRunPay | null {
    return (record.runPay ?? []).find(row => row.runId === runId) ?? null;
}

function withRunPay(record: PmdRestaurantRecord, row: RestaurantRunPay): PmdRestaurantRecord {
    return { ...record, runPay: [...(record.runPay ?? []).filter(r => r.runId !== row.runId), row] };
}

/** Poké due to bring `row` up to `mult` of what it earned. Never negative, so the base is never paid twice. */
function topUp(row: RestaurantRunPay, mult: number): number {
    return Math.max(0, Math.round(row.earned * mult) - row.paid);
}

/**
 * Pay a settled run day as it closes (owner, 2026-12-24): the run is brought
 * up to what it would pay if it ended today, `survivalMult(day)` of every
 * share so far. So nothing is held back for a run's end, and since the
 * multiplier only rises with the days, a day never owes Poké back.
 */
export function payRunDay(
    record: PmdRestaurantRecord,
    runId: string,
    day: number,
    share: number,
    dayKey: string,
): { record: PmdRestaurantRecord; pay: number } {
    const was = runPayFor(record, runId) ?? { runId, since: dayKey, earned: 0, paid: 0 };
    const row = { ...was, earned: was.earned + share };
    const pay = topUp(row, survivalMult(day, false));
    return { record: withRunPay(record, { ...row, paid: row.paid + pay }), pay };
}

/** How a run ended for this player. */
export interface RestaurantRunEnd {
    runId: string;
    /** The last day played (the lost day, day 10, or the day before retiring). */
    daysPlayed: number;
    completed: boolean;
    /** The run's total takings, for the best-run record. */
    takings: number;
}

export interface RestaurantRunPayout {
    record: PmdRestaurantRecord;
    /** Poké to pay now: what the multiplier adds over the days already paid. */
    pay: number;
    /** The run's shares, before the multiplier. */
    earned: number;
    /** Everything the run paid, `pay` included. */
    total: number;
    mult: number;
    newBestRun: boolean;
    /** False when this save had no open pay for the run: it was settled before. */
    settled: boolean;
}

/**
 * End a run (D5): `survivalMult` for how far it got, less what its days have
 * paid, which leaves the completion bonus or nothing. Its pay row then goes,
 * so ending it twice pays once, and so does its checkpoint, even when its
 * pay was settled before: a run that is over is not one to continue.
 */
export function endRun(current: PmdRestaurantRecord, end: RestaurantRunEnd, at: Date): RestaurantRunPayout {
    const mult = survivalMult(end.daysPlayed, end.completed);
    const row = runPayFor(current, end.runId);
    const runs = (current.runs ?? []).filter(cp => cp.runId !== end.runId);
    if (!row) return { record: { ...current, runs }, pay: 0, earned: 0, total: 0, mult, newBestRun: false, settled: false };
    const best = current.bestRun;
    const newBestRun =
        !best || end.daysPlayed > best.days || (end.daysPlayed === best.days && end.takings > best.takings);
    const pay = topUp(row, mult);
    return {
        record: {
            ...current,
            runPay: (current.runPay ?? []).filter(r => r.runId !== end.runId),
            runs,
            runsCompleted: (current.runsCompleted ?? 0) + (end.completed ? 1 : 0),
            bestRun: newBestRun ? { days: end.daysPlayed, takings: end.takings, at: at.toISOString() } : best,
        },
        pay,
        earned: row.earned,
        total: row.paid + pay,
        mult,
        newBestRun,
        settled: true,
    };
}

/** Whole calendar days from one `YYYY-MM-DD` key to another. */
function daysBetween(from: string, to: string): number {
    const parse = (key: string) => Date.UTC(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10));
    const a = parse(from);
    const b = parse(to);
    return Number.isFinite(a) && Number.isFinite(b) ? Math.round((b - a) / 86_400_000) : 0;
}

/**
 * Banks from before each day paid as it closed: paid in full, whatever their
 * age. The run stays open with those days marked paid, so finishing it still
 * adds the completion bonus on them, and nothing else.
 */
export function payOldBanks(current: PmdRestaurantRecord): { record: PmdRestaurantRecord; pay: number } {
    const banks = current.bank ?? [];
    if (banks.length === 0) return { record: current, pay: 0 };
    let record: PmdRestaurantRecord = { ...current, bank: [] };
    let pay = 0;
    for (const bank of banks) {
        const held = bank.days.reduce((sum, row) => sum + row.share, 0);
        const was = runPayFor(record, bank.runId) ?? { runId: bank.runId, since: bank.since, earned: 0, paid: 0 };
        record = withRunPay(record, { ...was, earned: was.earned + held, paid: was.paid + held });
        pay += held;
    }
    return { record, pay };
}

/**
 * What a run the player walked away from is still owed (§16.4): its days paid
 * under ×1 when it was left before day 5, and the rest pays the next time
 * they start or join a DIFFERENT run (`activeRunId`), or once the run is
 * `staleBankDays` old. Nothing depends on anyone else's client.
 */
export function payLeftRuns(
    current: PmdRestaurantRecord,
    activeRunId: string | null,
    dayKey: string,
): { record: PmdRestaurantRecord; pay: number } {
    const rows = current.runPay ?? [];
    const left = rows.filter(
        row =>
            (activeRunId !== null && row.runId !== activeRunId) ||
            (row.since !== '' && daysBetween(row.since, dayKey) >= RUN.staleBankDays),
    );
    if (left.length === 0) return { record: current, pay: 0 };
    return {
        record: { ...current, runPay: rows.filter(row => !left.includes(row)) },
        pay: left.reduce((sum, row) => sum + topUp(row, 1), 0),
    };
}

/** Everything owed from before: `payOldBanks`, then `payLeftRuns`. */
export function payEarlierRuns(
    current: PmdRestaurantRecord,
    activeRunId: string | null,
    dayKey: string,
): { record: PmdRestaurantRecord; pay: number } {
    const old = payOldBanks(current);
    const left = payLeftRuns(old.record, activeRunId, dayKey);
    return { record: left.record, pay: old.pay + left.pay };
}

/** The record owing `amount` to the wallet under `id`; unchanged for no Poké. */
export function owePoke(record: PmdRestaurantRecord, id: string, amount: number): PmdRestaurantRecord {
    return amount > 0 ? { ...record, owed: [...(record.owed ?? []), { id, amount }] } : record;
}

/** The record once the payments `ids` are in the wallet. */
export function owedPaid(record: PmdRestaurantRecord, ids: readonly string[]): PmdRestaurantRecord {
    return { ...record, owed: (record.owed ?? []).filter(row => !ids.includes(row.id)) };
}

/** Keep a run's checkpoint on this player's save (§13.4): newest first, `checkpointsKept`. */
export function keepRunCheckpoint(
    record: PmdRestaurantRecord,
    checkpoint: RestaurantCheckpoint,
): PmdRestaurantRecord {
    return { ...record, runs: keepCheckpoints(record.runs ?? [], checkpoint) };
}

// ─── what the results dialog reports ───

/** The whole run in Poké, when a day's settle ended it (lost or completed). */
export interface RestaurantRunPaid {
    /** Everything the run paid, today included. */
    total: number;
    /** The run's shares, before the multiplier. */
    earned: number;
    mult: number;
    completed: boolean;
    newBestRun: boolean;
}

/**
 * Everything settling one day did for THIS player — what the results dialog
 * says, and nothing it has to recompute: a capped share is shown capped, a
 * reload's second settle is shown as already paid.
 */
export interface RestaurantPayout {
    /** Your share of the day (D2 split, D5 budget). */
    share: number;
    /** What the budget held back from it. */
    capped: number;
    /** False: this day was settled before (a reload) and nothing moved. */
    fresh: boolean;
    /** Poké paid into the wallet just now: this day's, and `stale`. */
    paid: number;
    /** `paid` is on the ledger and the wallet could not be written: it lands on the next walk in. */
    late?: true;
    /** In a run that goes on: what it has paid so far, this day included. Null otherwise. */
    runTotal: number | null;
    /** The survival multiplier a run's day paid at. Null outside a run. */
    rate: number | null;
    /** The whole run, when this settle ended it. */
    run: RestaurantRunPaid | null;
    /** Poké still owed from earlier runs, paid with this day (§16.4). */
    stale: number;
    starItem: string | null;
    levelBefore: number;
    levelAfter: number;
    newBest: boolean;
    /** Today's quests this day completed (§16.4) — R14; absent when nothing moved. */
    questsDone?: string[];
    /** Milestones this day (or run end) earned. */
    milestones?: string[];
    /** The Weekly Shift only (doc 45 §20.3). */
    weekly?: RestaurantWeeklyResult;
}

/** What a finished Weekly Shift did to this player's week. */
export interface RestaurantWeeklyResult {
    /** False: Dev tools or the crew bot touched the shift, so nothing was recorded or paid. */
    kept: boolean;
    /** The week's best after this try; null when none has been kept yet. */
    best: RestaurantWeeklyBest | null;
    newBest: boolean;
}
