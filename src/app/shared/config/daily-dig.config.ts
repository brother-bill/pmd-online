/**
 * The Daily Dig — Diglett's ten-second whack-a-mole (doc 34 §Daily Dig).
 *
 * THE one tuning surface for the daily minigame, in the shape
 * `fishing.config.ts` / `dojo.config.ts` / `rhythm.config.ts` already use: a
 * frozen literal the pure machine takes as an argument, never reads from a
 * module singleton. Nothing here is read at module scope by the machine, so a
 * spec can hand it a different board (a one-hole, one-pop round) without
 * touching the shipped numbers.
 *
 * Two of these numbers are accessibility numbers rather than balance numbers,
 * and moving them is a WCAG decision, not a difficulty decision:
 *
 * - `lifeMinMs` (900) is how long the slowest mole stays reachable. A
 *   pointer-and-precision task whose target lives for less than roughly
 *   three quarters of a second stops being a game of attention and becomes a
 *   game of reflex latency, which is the part of a speed task assistive
 *   input cannot make up. Every keyboard/gamepad path is one arrow press per
 *   hole from wherever the cursor is (3x3 → at most 2 presses, or 0 with the
 *   1-9 accelerators), so this window has to clear press+travel+press.
 * - `countdownMs` exists so the ten seconds NEVER start on their own. The
 *   round begins on an explicit press, after an announced 3-2-1, so nobody
 *   meets a running clock they did not ask for.
 *
 * The ten-second limit itself is the activity (SC 2.2.1's Essential
 * exception — see `whack-a-mole.ts`), so it is not adjustable and there is
 * no "slow" mode: a timing allowance the payout still honours would not be
 * an accommodation, it would be the game with the difficulty removed.
 */
export interface DailyDigConfig {
    /** Holes on the board. 9 = the 3x3 grid the dialog renders. */
    holes: number;
    /** Length of one round, ms. The owner's "lasts 10 seconds". */
    durationMs: number;
    /** Announced 3-2-1 before the clock starts, ms. */
    countdownMs: number;
    /** Quiet lead-in after the clock starts before the first mole, ms. */
    leadInMs: number;
    /**
     * Gap between consecutive pops, ms (inclusive range). Note this is the
     * gap between ATTEMPTS: an attempt whose hole is busy, or that would
     * exceed `maxConcurrent`, is dropped rather than retried, so the board
     * carries fewer moles than the round has slots.
     */
    gapMinMs: number;
    gapMaxMs: number;
    /** How long a mole stays up, ms (inclusive range). */
    lifeMinMs: number;
    lifeMaxMs: number;
    /** Most moles up at once. 3 of 9 holes stays readable at a glance. */
    maxConcurrent: number;
    /** Chance a pop is the three-headed Dugtrio (worth `dugtrioPoints`). */
    dugtrioChance: number;
    diglettPoints: number;
    dugtrioPoints: number;
    /** Hits in a row before the streak starts adding a point. */
    comboStep: number;
    /** Cap on the streak bonus, so the ceiling stays computable. */
    comboBonusMax: number;
    /**
     * What each score band takes home, richest FIRST. `moleReward` walks
     * this in order and takes the first band the score reaches, so the last
     * entry must be `minShare: 0` — the band a player who scored nothing
     * still lands in.
     */
    tiers: readonly DailyDigTier[];
}

export interface DailyDigTier {
    /** i18n suffix: `story.daily.dig.tier.<tier>`. */
    tier: 'gold' | 'silver' | 'bronze' | 'none';
    /**
     * Lowest share of THIS board's value that reaches the band, 0..1.
     *
     * A share and not a fixed score, because the board is drawn: a day is
     * 12-20 moles worth 12-33 points, so any fixed threshold is either free
     * on a busy day or unreachable on a thin one. `tierTargets()` turns the
     * share into the whole number of points the dialog advertises before the
     * round starts — "15 for the full pot" — which a fixed threshold could
     * not honestly promise.
     */
    minShare: number;
    /** Whether the day's prize ITEM comes with it. */
    item: boolean;
    /** Share of the day's prize Poké, floored to a whole coin. */
    moneyShare: number;
}

/**
 * The shipped board.
 *
 * Sized against the schedule it generates rather than by feel:
 * `whack-a-mole.spec.ts` pins the pop count and the bands against the board
 * for a sample of days, so a change here that makes gold unreachable (or
 * free) fails rather than ships.
 *
 * Measured over 3,000 seeds: a day is 12-20 moles worth 12-33 points hit
 * flatly (mean 16.4 moles / 20.2 points). That spread is why the bands are
 * SHARES of the board rather than fixed scores — see `DailyDigTier.minShare`.
 * `gold` at 0.75 is "hit three quarters of what was on offer" on every board,
 * reachable without the streak bonus on all of them; the bonus is upside,
 * never the only road into a band.
 */
export const DAILY_DIG: DailyDigConfig = {
    holes: 9,
    durationMs: 10_000,
    countdownMs: 3_000,
    leadInMs: 450,
    gapMinMs: 380,
    gapMaxMs: 640,
    lifeMinMs: 900,
    lifeMaxMs: 1_300,
    maxConcurrent: 3,
    dugtrioChance: 0.12,
    diglettPoints: 1,
    dugtrioPoints: 3,
    comboStep: 5,
    comboBonusMax: 2,
    tiers: [
        { tier: 'gold', minShare: 0.75, item: true, moneyShare: 1 },
        { tier: 'silver', minShare: 0.45, item: false, moneyShare: 1 },
        { tier: 'bronze', minShare: 0.1, item: false, moneyShare: 0.5 },
        { tier: 'none', minShare: 0, item: false, moneyShare: 0 },
    ],
} as const;

/** Presentation timings. Not rules — the machine never sees these. */
export const DAILY_DIG_UI = {
    /** One countdown step, ms (3 of them make `countdownMs`). */
    countdownStepMs: 1_000,
    /** How long a hit/miss flash stays on a hole, ms. */
    flashMs: 180,
    /** Timer refresh floor, ms — the live region is not repainted faster. */
    timerTickMs: 100,
} as const;
