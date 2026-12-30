/**
 * Where a round's time went, for the held-round report
 * (`TurnEngine.onRoundHeld`) and nothing else: no game rule reads it, and it
 * draws nothing. The engine tells it each stage and each await; it adds up
 * how long every one took since the leader's action, by where it was
 * (`player-action > player-strike > defeat > faint`).
 *
 * Its clock stops while the game waits on the player (`waitOnPlayer`): a
 * recruit question read for ten seconds is not a slow round.
 *
 * The nesting is the innermost await open at that moment. Two that run side
 * by side (a teammate's kill settling during our strike) can be filed under
 * each other; their times are still their own.
 */

const JOIN = ' > ';

/** Steps a report names: the longest, in the order they began. */
export const ROUND_STEPS_REPORTED = 12;

/** One step of the round, every time it ran added together. */
export interface RoundStep {
    path: string;
    count: number;
    ms: number;
}

export interface RoundReport {
    /** Since the leader's action, the player's own time left out. */
    ms: number;
    /** …and that time: a question, a dialog, a scene. */
    playerMs: number;
    /** Since any step last began or ended: long only when nothing moves. */
    stillMs: number;
    /** The step that used the most time itself, its inner steps left out. */
    mostlyIn: string;
    steps: RoundStep[];
}

interface OpenStep {
    readonly path: string;
    began: number;
    /** Opened by a step of its own name, which already counts it. */
    readonly inner: boolean;
}

/** A label without the id after its colon, so one step is one line whoever it was about. */
export function stepName(label: string): string {
    return label.split(':')[0];
}

export class RoundTrace {
    private rows = new Map<string, { count: number; ms: number }>();
    private stage: OpenStep | null = null;
    private readonly open: OpenStep[] = [];
    private timing = false;
    private began = 0;
    private moved = 0;
    private waitingSince: number | null = null;
    /** All the time the player was waited on, and what it stood at when the round began. */
    private waited = 0;
    private waitedBefore = 0;

    /** The leader acted: the round is timed from here. */
    begin(): void {
        this.rows = new Map();
        this.began = this.moved = this.clock();
        this.waitedBefore = this.waitedMs();
        this.timing = true;
        for (const step of [...(this.stage ? [this.stage] : []), ...this.open]) {
            step.began = this.began;
            this.count(step);
        }
    }

    /** The leader is asked again, or the floor is gone. */
    end(): void {
        this.timing = false;
    }

    atStage(label: string): void {
        this.close(this.stage);
        this.stage = this.start(stepName(label), null);
    }

    enter(label: string): OpenStep {
        const step = this.start(stepName(label), this.open.at(-1) ?? this.stage);
        this.open.push(step);
        return step;
    }

    leave(step: OpenStep): void {
        const at = this.open.indexOf(step);
        if (at < 0) return;
        this.open.splice(at, 1);
        this.close(step);
    }

    /** Whether the game waits on the player right now; told as often as anyone looks. */
    waitOnPlayer(waiting: boolean): void {
        if (waiting === this.waitingOnPlayer) return;
        const now = performance.now();
        if (this.waitingSince === null) {
            this.waitingSince = now;
        } else {
            this.waited += now - this.waitingSince;
            this.waitingSince = null;
        }
    }

    get waitingOnPlayer(): boolean {
        return this.waitingSince !== null;
    }

    /** A clock that stops while the game waits on the player, whether or not a round is timed. */
    now(): number {
        return this.clock();
    }

    /** How long the round has run, the player's own time left out. */
    roundMs(): number {
        return this.timing ? this.clock() - this.began : 0;
    }

    /** Null between a prompt and the action that answers it. */
    report(): RoundReport | null {
        if (!this.timing) return null;
        const now = this.clock();
        const totals = new Map([...this.rows].map(([path, row]) => [path, { ...row }]));
        for (const step of [...(this.stage ? [this.stage] : []), ...this.open]) {
            const row = totals.get(step.path);
            if (row && !step.inner) row.ms += now - step.began;
        }
        const steps = [...totals].map(([path, { count, ms }]) => ({ path, count, ms: Math.round(ms) }));
        const longest = new Set([...steps].sort((a, b) => b.ms - a.ms).slice(0, ROUND_STEPS_REPORTED));
        return {
            ms: Math.round(now - this.began),
            playerMs: Math.round(this.waitedMs() - this.waitedBefore),
            stillMs: Math.round(now - this.moved),
            mostlyIn: heaviest(steps),
            steps: steps.filter(step => longest.has(step)),
        };
    }

    private start(name: string, parent: OpenStep | null): OpenStep {
        this.moved = this.clock();
        const inner = parent !== null && parent.path.split(JOIN).at(-1) === name;
        const path = inner || !parent ? (parent?.path ?? name) : parent.path + JOIN + name;
        const step = { path, began: this.moved, inner };
        this.count(step);
        return step;
    }

    private count(step: OpenStep): void {
        if (step.inner) return;
        const row = this.rows.get(step.path);
        if (row) row.count++;
        else this.rows.set(step.path, { count: 1, ms: 0 });
    }

    private close(step: OpenStep | null): void {
        this.moved = this.clock();
        const row = step && !step.inner ? this.rows.get(step.path) : undefined;
        if (step && row) row.ms += this.moved - step.began;
    }

    private waitedMs(): number {
        return this.waited + (this.waitingSince === null ? 0 : performance.now() - this.waitingSince);
    }

    private clock(): number {
        return performance.now() - this.waitedMs();
    }
}

/** The step with the most time of its own: its total less that of the steps right inside it. */
function heaviest(steps: readonly RoundStep[]): string {
    const own = new Map(steps.map(step => [step.path, step.ms]));
    for (const { path, ms } of steps) {
        const parent = path.slice(0, Math.max(0, path.lastIndexOf(JOIN)));
        const left = own.get(parent);
        if (left !== undefined) own.set(parent, left - ms);
    }
    return [...own].reduce((most, row) => (row[1] > most[1] ? row : most), ['', -Infinity] as [string, number])[0];
}
