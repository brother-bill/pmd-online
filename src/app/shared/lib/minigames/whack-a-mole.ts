/**
 * The Daily Dig as a pure, time-stepped state machine (doc 34 §Daily Dig).
 *
 * Sibling of `rhythm/rhythm-machine.ts` and `fishing/fishing-machine-3d.ts`, and
 * built on the same rule the minigame contract's rule 4 states: **no wall
 * clock inside**. The caller feeds an absolute round position in
 * milliseconds into `tick()` and `whack()`, which means
 *
 * - the dialog drives it from one `requestAnimationFrame` loop reading
 *   `performance.now()`, so nothing here cares how often frames arrive;
 * - a spec plays a whole ten-second round in microseconds and can pin the
 *   exact millisecond at which a mole stops being hittable;
 * - and the round is reproducible: the schedule is a pure function of a
 *   seed, so "what board did I get" has an answer, and so does "what is the
 *   most this board could have scored".
 *
 * ## The schedule is data, the machine only judges it
 *
 * `digSchedule()` draws every pop up front — the same split as the rhythm
 * game's chart and the fishing cast's burst offsets. The machine never
 * rolls anything, so a player's reactions cannot change what comes up, and
 * two runs of the same day's board are comparable.
 *
 * ## WCAG 2.2 SC 2.2.1 (Timing Adjustable) — the Essential exception
 *
 * The round has a hard ten-second limit and it is NOT adjustable. The
 * success criterion's **Essential exception** is what this relies on:
 * "the time limit is essential and extending it would invalidate the
 * activity". Reacting to a mole inside its window is the entire activity —
 * a round with the clock extended, or with the moles slowed, is not the same
 * game scored more kindly, it is a different game. (The Real-time exception
 * does not apply: nothing here is synchronised with another player or an
 * external event.)
 *
 * What the exception does NOT excuse, and what is handled elsewhere:
 *
 * - the clock never starts by itself (the dialog's explicit Start + an
 *   announced 3-2-1 countdown — `DAILY_DIG.countdownMs`);
 * - every hole is reachable by keyboard and gamepad in at most two presses
 *   (a `role="grid"` with a roving cursor, plus 1-9 accelerators), and the
 *   mole lifetimes in `daily-dig.config.ts` are sized for that path, not
 *   for a mouse;
 * - missing the whole round still pays the bronze band if you hit ONE mole,
 *   and costs nothing either way — the daily is free.
 */
import { DAILY_DIG, type DailyDigConfig, type DailyDigTier } from '../../../features/town/config/daily-dig.config';
import { chance, randInt, withSeededRng } from '../../../features/dungeon/lib/rng';

/** What popped up. Dugtrio is the rarer, three-headed, higher-scoring one. */
export type MoleKind = 'diglett' | 'dugtrio';

/** One scheduled appearance. `upMs`/`downMs` are offsets from round start. */
export interface MolePop {
    /** Hole index, 0..holes-1 (row-major on the dialog's 3x3 board). */
    hole: number;
    upMs: number;
    /** Exclusive: a whack AT `downMs` is too late, by one millisecond. */
    downMs: number;
    kind: MoleKind;
}

/** A whole round's worth of pops. Plain JSON — reproducible from `seed`. */
export interface DigSchedule {
    seed: number;
    durationMs: number;
    holes: number;
    pops: readonly MolePop[];
}

/** What just happened, for the live region, the SFX and the hole flash. */
export interface DigEvent {
    /** `hit` — a mole; `escaped` — one went down un-whacked; `miss` — an empty hole. */
    kind: 'hit' | 'escaped' | 'miss';
    hole: number;
    /** Absent on a `miss` (there was no mole). */
    mole?: MoleKind;
    /** Points this event earned. Never negative — a miss costs the streak only. */
    points: number;
    /** Streak AFTER this event. */
    combo: number;
}

/** A mole on the board right now, as the renderer wants it. */
export interface ActiveMole {
    /** Index into `schedule.pops` — stable, so the DOM can track by it. */
    index: number;
    hole: number;
    kind: MoleKind;
    /** 0 the instant it comes up, 1 the instant it goes down. */
    life: number;
}

/** Live state for the HUD and the live region. */
export interface DigSnapshot {
    score: number;
    hits: number;
    /** Moles that went down un-whacked. */
    escaped: number;
    /** Whacks at a hole with nothing in it. */
    misses: number;
    combo: number;
    maxCombo: number;
    /** Milliseconds left in the round, floored at 0. */
    remainingMs: number;
    last: DigEvent | null;
}

/** The round, summarized. Safe to read mid-round (a player who walks out). */
export interface DigResult {
    seed: number;
    score: number;
    hits: number;
    escaped: number;
    misses: number;
    maxCombo: number;
    /** Moles the board offered — `hits + escaped` once the round is over. */
    pops: number;
}

/**
 * Draw a day's board.
 *
 * Seeded and pure: `withSeededRng` runs the draws on a private stream and
 * puts the caller's back, so generating a board from the hub cannot shift a
 * parked run's dungeon sequence (the rule `rng.ts` states for the Play
 * Yard). Every draw is one `randInt`/`chance` call.
 *
 * Pops are laid down left to right in time. A pop is dropped — not retried,
 * which would consume an unbounded number of draws — when its hole is still
 * occupied or the board is already full, so a busy stretch thins itself out
 * instead of stacking three moles on one hole.
 */
export function digSchedule(seed: number, cfg: DailyDigConfig = DAILY_DIG): DigSchedule {
    const pops: MolePop[] = [];
    withSeededRng(seed, () => {
        const gapSpan = Math.max(1, cfg.gapMaxMs - cfg.gapMinMs + 1);
        const lifeSpan = Math.max(1, cfg.lifeMaxMs - cfg.lifeMinMs + 1);
        let at = cfg.leadInMs;
        while (at < cfg.durationMs) {
            const hole = randInt(cfg.holes);
            const life = cfg.lifeMinMs + randInt(lifeSpan);
            const kind: MoleKind = chance(cfg.dugtrioChance) ? 'dugtrio' : 'diglett';
            const up = at;
            // Clamped, never spilled past the horn: a mole still up when the
            // round ends would be scoreable after the clock said stop.
            const down = Math.min(up + life, cfg.durationMs);
            const live = pops.filter(pop => pop.upMs <= up && pop.downMs > up);
            if (down > up && live.length < cfg.maxConcurrent && !live.some(p => p.hole === hole)) {
                pops.push({ hole, upMs: up, downMs: down, kind });
            }
            at += cfg.gapMinMs + randInt(gapSpan);
        }
    });
    return { seed, durationMs: cfg.durationMs, holes: cfg.holes, pops };
}

/**
 * What a board is WORTH: every mole hit, with no streak bonus at all.
 *
 * This is the number the tier bands are shares of, and it is deliberately
 * the streak-free one — a target you can only reach on an unbroken run is a
 * target about luck. The streak bonus sits on top of it, which is why a
 * gold round is comfortable rather than exact.
 */
export function boardValue(schedule: DigSchedule, cfg: DailyDigConfig = DAILY_DIG): number {
    return schedule.pops.reduce((sum, pop) => sum + hitPoints(pop.kind, 1, cfg), 0);
}

/** The most a board can score: every mole hit, in one unbroken streak. */
export function perfectScore(schedule: DigSchedule, cfg: DailyDigConfig = DAILY_DIG): number {
    let score = 0;
    let combo = 0;
    for (const pop of schedule.pops) {
        combo++;
        score += hitPoints(pop.kind, combo, cfg);
    }
    return score;
}

/** Points for one hit at a given streak length (1 for the first hit). */
export function hitPoints(kind: MoleKind, combo: number, cfg: DailyDigConfig = DAILY_DIG): number {
    const base = kind === 'dugtrio' ? cfg.dugtrioPoints : cfg.diglettPoints;
    const bonus = Math.min(cfg.comboBonusMax, Math.floor(Math.max(0, combo - 1) / cfg.comboStep));
    return base + bonus;
}

/** What a score takes home out of the day's pot. */
export interface DigReward {
    tier: DailyDigTier['tier'];
    /** The day's prize item, or null when this band does not include it. */
    itemId: string | null;
    /** Whole Poké — never a fraction, never negative. */
    money: number;
}

/** A band and the whole-number score that reaches it on THIS board. */
export interface DigTarget {
    tier: DailyDigTier['tier'];
    /** Points needed. Always `>= 1` for a paying band — 0 pays nothing. */
    target: number;
    item: boolean;
}

/**
 * What each band costs on this board, richest first.
 *
 * The dialog shows these BEFORE the round starts, which is the point of
 * making the bands shares: "15 points for the full pot" is a promise that
 * can be kept on a thin board and on a busy one. `Math.ceil` so a share
 * never rounds a band down into being free, and a paying band is never
 * reachable at zero.
 */
export function tierTargets(
    schedule: DigSchedule,
    cfg: DailyDigConfig = DAILY_DIG,
): DigTarget[] {
    const value = boardValue(schedule, cfg);
    return cfg.tiers.map(band => ({
        tier: band.tier,
        target:
            band.minShare <= 0
                ? 0
                : Math.max(1, Math.ceil(band.minShare * value)),
        item: band.item,
    }));
}

/**
 * Price a round against the board it was played on and the day's pot.
 *
 * Pure and total: any score, any board, any pot. The bands are walked
 * richest-first and the last one must be `minShare: 0`, so a score always
 * lands somewhere — `none` rather than `undefined`.
 */
export function moleReward(
    score: number,
    schedule: DigSchedule,
    prize: { itemId: string; money: number },
    cfg: DailyDigConfig = DAILY_DIG,
): DigReward {
    const targets = tierTargets(schedule, cfg);
    const index = targets.findIndex(band => score >= band.target && band.target > 0);
    const band = cfg.tiers[index >= 0 ? index : cfg.tiers.length - 1];
    return {
        tier: band.tier,
        itemId: band.item ? prize.itemId : null,
        money: Math.max(0, Math.floor(prize.money * band.moneyShare)),
    };
}

/**
 * Per-pop lifecycle. Deliberately only three: whether a mole is currently
 * ON the board is a question about the clock, not a state to keep in step
 * with it — `active()` and `whack()` both read the window off `upMs`/
 * `downMs`, so neither depends on `tick()` having been called first.
 */
type PopState = 'pending' | 'hit' | 'escaped';

export class WhackMachine {
    private readonly states: PopState[];
    /** First pop index that might still be waiting/up — the sweep cursor. */
    private sweepCursor = 0;

    private scoreValue = 0;
    private hitCount = 0;
    private escapedCount = 0;
    private missCount = 0;
    private comboValue = 0;
    private maxComboValue = 0;
    private lastEvent: DigEvent | null = null;

    constructor(
        private readonly schedule: DigSchedule,
        private readonly cfg: DailyDigConfig = DAILY_DIG,
    ) {
        this.states = new Array<PopState>(schedule.pops.length).fill('pending');
    }

    /** The board being played — the dialog reads its hole count. */
    get board(): DigSchedule {
        return this.schedule;
    }

    /**
     * Advance the clock to `elapsedMs`, retiring every mole whose window has
     * closed. Idempotent and monotonic: calling it twice with the same
     * position emits nothing the second time, and calling it with a SMALLER
     * position emits nothing rather than resurrecting a mole.
     */
    tick(elapsedMs: number): DigEvent[] {
        const events: DigEvent[] = [];
        const pops = this.schedule.pops;
        for (let i = this.sweepCursor; i < pops.length; i++) {
            const pop = pops[i]!;
            if (pop.upMs > elapsedMs) break;
            if (this.states[i] !== 'pending' || pop.downMs > elapsedMs) continue;
            this.states[i] = 'escaped';
            this.escapedCount++;
            this.comboValue = 0;
            const event: DigEvent = { kind: 'escaped', hole: pop.hole, mole: pop.kind, points: 0, combo: 0 };
            this.lastEvent = event;
            events.push(event);
        }
        // Everything before the first still-live pop is settled for good.
        while (
            this.sweepCursor < pops.length &&
            (this.states[this.sweepCursor] === 'hit' || this.states[this.sweepCursor] === 'escaped')
        ) {
            this.sweepCursor++;
        }
        return events;
    }

    /**
     * A whack at `hole`, at round position `elapsedMs`.
     *
     * Judges the mole that went up MOST RECENTLY in that hole, not the
     * earliest still pending — with `maxConcurrent` pops in flight the two
     * can differ, and the older one is the one the sweep is about to retire
     * anyway.
     *
     * A whack outside the round, or at a hole with nothing in it, is a
     * `miss`: it breaks the streak and scores nothing. It never subtracts,
     * because a speed game that punishes a mis-aimed keyboard press punishes
     * the input method rather than the player.
     */
    whack(hole: number, elapsedMs: number): DigEvent {
        const pops = this.schedule.pops;
        let best = -1;
        if (elapsedMs >= 0 && elapsedMs < this.schedule.durationMs) {
            for (let i = this.sweepCursor; i < pops.length; i++) {
                const pop = pops[i]!;
                if (pop.upMs > elapsedMs) break;
                if (this.states[i] !== 'pending') continue;
                if (pop.hole !== hole || pop.downMs <= elapsedMs) continue;
                best = i;
            }
        }

        if (best < 0) {
            this.missCount++;
            this.comboValue = 0;
            const event: DigEvent = { kind: 'miss', hole, points: 0, combo: 0 };
            this.lastEvent = event;
            return event;
        }

        const pop = pops[best]!;
        this.states[best] = 'hit';
        this.hitCount++;
        this.comboValue++;
        this.maxComboValue = Math.max(this.maxComboValue, this.comboValue);
        const points = hitPoints(pop.kind, this.comboValue, this.cfg);
        this.scoreValue += points;
        const event: DigEvent = {
            kind: 'hit',
            hole: pop.hole,
            mole: pop.kind,
            points,
            combo: this.comboValue,
        };
        this.lastEvent = event;
        return event;
    }

    /** Moles on the board at `elapsedMs`, in the order they came up. */
    active(elapsedMs: number): ActiveMole[] {
        const out: ActiveMole[] = [];
        const pops = this.schedule.pops;
        for (let i = this.sweepCursor; i < pops.length; i++) {
            const pop = pops[i]!;
            if (pop.upMs > elapsedMs) break;
            if (this.states[i] !== 'pending' || pop.downMs <= elapsedMs) continue;
            const span = Math.max(1, pop.downMs - pop.upMs);
            out.push({
                index: i,
                hole: pop.hole,
                kind: pop.kind,
                life: Math.min(1, Math.max(0, (elapsedMs - pop.upMs) / span)),
            });
        }
        return out;
    }

    snapshot(elapsedMs: number): DigSnapshot {
        return {
            score: this.scoreValue,
            hits: this.hitCount,
            escaped: this.escapedCount,
            misses: this.missCount,
            combo: this.comboValue,
            maxCombo: this.maxComboValue,
            remainingMs: Math.max(0, this.schedule.durationMs - Math.max(0, elapsedMs)),
            last: this.lastEvent,
        };
    }

    /** True once the round's own clock has run out. */
    finished(elapsedMs: number): boolean {
        return elapsedMs >= this.schedule.durationMs;
    }

    result(): DigResult {
        return {
            seed: this.schedule.seed,
            score: this.scoreValue,
            hits: this.hitCount,
            escaped: this.escapedCount,
            misses: this.missCount,
            maxCombo: this.maxComboValue,
            pops: this.schedule.pops.length,
        };
    }
}
