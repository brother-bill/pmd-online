import { aoeHitStaggerMs, type TimelineClock } from './attack-timeline';
import { resultImpactDelayMs, type CombatResult } from './combat-resolver';
import type { DungeonEntity, EntityStatus, ShownStatStages } from './entity-types';
import type { LogLine } from '../../../../shared/lib/log-line/log-line';

/**
 * An area move's hits, played one target at a time (doc 07 §3.5, #3268).
 *
 * The resolver settles a strike's targets in order, synchronously, at the
 * attacker's hit frame. This keeps that order on screen: target 0 shows
 * exactly as a single-target strike always has, and target `i` shows its
 * outcome at hit frame + its flight + `aoeHitStaggerMs(i)`. Only what the
 * player SEES moves; every body's state is already applied, the RNG and
 * the wire are untouched.
 *
 * What it holds for a later hit, from the hit's `beginHit` to the next one
 * (the last hit keeps everything up to the strike's end, so an epilogue
 * line never prints above the targets it follows):
 * - its log lines (`holdLine`);
 * - its cues (`hold`): a status beam, a status icon redraw, a stat
 *   stage's rising arrows;
 * - every body's HP, statuses and stat stages as they stood when the hit
 *   began (`shown`), which is what the HUD and the badge row's persistent
 *   stage arrows keep reading until the hit lands.
 *
 * The damage number and the flash are not held, they are delayed: the
 * resolver adds `staggerMs()` to `ENTITY_DAMAGED.visualDelayMs`, and the
 * engine waits the same on the flash.
 *
 * Pure: the clock is injected, so a spec drives it with a fake one.
 */

/** A body's vitals as the screen shows them. */
export interface ShownVitals {
    hp: number;
    statuses: EntityStatus[];
    stages: ShownStatStages;
}

/** Where a landed hit's held output goes. */
export interface AreaHitOutput {
    /** One held log line, now printed. */
    log(line: LogLine): void;
    /** A hit landed: re-read `shown` into whatever displays it (the HUD's store). */
    sync(): void;
}

interface HeldHit {
    readonly index: number;
    /** How long before its hit frame this hit was applied (`beginHit`'s `leadMs`). */
    readonly leadMs: number;
    /** Every body's vitals as this hit began: the screen's until it lands. */
    readonly before: ReadonlyMap<string, ShownVitals>;
    readonly lines: LogLine[];
    readonly cues: (() => void)[];
}

export class AreaHitPlayback {
    /** The strike resolving now, or null outside one (nothing is held). */
    private resolving: HeldHit[] | null = null;
    /** How fast the resolving strike plays (`partner-pace.ts`): its flights and staggers are divided by it. */
    private pace = 1;
    /** The hit resolving now when it is one that waits; null for hit 0. */
    private current: HeldHit | null = null;
    /** Resolved hits that have not landed yet, in hit order. */
    private waiting: HeldHit[] = [];

    constructor(
        private readonly clock: Pick<TimelineClock, 'after'>,
        private readonly output: AreaHitOutput,
    ) {}

    /**
     * A strike starts resolving. Anything of an earlier one still waiting
     * lands now, unless `landWaiting` is false: the next swing of one
     * replicated strike, whose hits land after the waiting ones anyway.
     */
    beginStrike(landWaiting = true, pace = 1): void {
        if (landWaiting) this.landAll();
        this.pace = pace;
        this.resolving = [];
        this.current = null;
    }

    /**
     * Target `index` of the resolving strike is about to be hit. `bodies` is
     * every body on the floor, read for what the screen shows meanwhile.
     *
     * `leadMs` is for a hit applied BEFORE its hit frame: one the floor host
     * resolved, which lands on its copy on arrival while the attacker's swing
     * on this screen has that long to go (doc 55 §4.5). Such a hit is held
     * even as hit 0, and everything about it waits the lead too.
     */
    beginHit(index: number, bodies: readonly DungeonEntity[], leadMs = 0): void {
        if (!this.resolving) return;
        const lead = leadMs > 0 ? leadMs : 0;
        if (!(index > 0) && lead === 0) {
            this.current = null;
            return;
        }
        const before = new Map(bodies.map(body => [body.id, vitalsOf(body)] as const));
        this.current = { index, leadMs: lead, before, lines: [], cues: [] };
        this.resolving.push(this.current);
    }

    /** How much later than a first hit's the resolving hit shows (0 for hit 0 and outside a strike). */
    staggerMs(): number {
        return this.current ? this.current.leadMs + aoeHitStaggerMs(this.current.index, 1 / this.pace) : 0;
    }

    /** How fast the strike resolving now plays (1 outside one). */
    hitPace(): number {
        return this.resolving ? this.pace : 1;
    }

    /** Hold a log line for the resolving hit. False: not holding, print it now. */
    holdLine(line: LogLine): boolean {
        if (!this.current) return false;
        this.current.lines.push(line);
        return true;
    }

    /** Hold a cue (a beam, an icon redraw) for the resolving hit. False: run it now. */
    hold(cue: () => void): boolean {
        if (!this.current) return false;
        this.current.cues.push(cue);
        return true;
    }

    /**
     * The strike resolved. Each held hit lands at its flight + stagger, and
     * never before the hit ahead of it. Resolves once the last has landed;
     * undefined when nothing was held (a single target, a whiff), so such a
     * strike waits for nothing it did not wait for before.
     */
    endStrike(results: readonly CombatResult[]): Promise<void> | undefined {
        const hits = this.resolving ?? [];
        this.resolving = null;
        this.current = null;
        if (hits.length === 0) return undefined;
        this.waiting.push(...hits);
        const flight = new Map<number, number>();
        for (const result of results) {
            if (result.hitIndex !== undefined && !flight.has(result.hitIndex)) {
                flight.set(result.hitIndex, resultImpactDelayMs(result) / this.pace);
            }
        }
        let landsAt = flight.get(0) ?? 0;
        let last: Promise<void> = Promise.resolve();
        for (const hit of hits) {
            landsAt = Math.max(landsAt, hit.leadMs + (flight.get(hit.index) ?? 0) + aoeHitStaggerMs(hit.index, 1 / this.pace));
            last = new Promise<void>(resolve =>
                this.clock.after(landsAt, () => {
                    this.landThrough(hit);
                    resolve();
                }),
            );
        }
        return last;
    }

    /** The resolving strike threw: whatever it held lands now. */
    abortStrike(): void {
        const hits = this.resolving ?? [];
        this.resolving = null;
        this.current = null;
        this.waiting.push(...hits);
        this.landAll();
    }

    /**
     * What the screen shows for `entityId` while a hit has not landed: its
     * vitals as the earliest waiting hit began. Undefined: show the body as
     * it is.
     */
    shown(entityId: string): ShownVitals | undefined {
        const first = this.waiting[0] ?? this.resolving?.[0];
        return first?.before.get(entityId);
    }

    /** Land everything still held, in order. */
    landAll(): void {
        const last = this.waiting[this.waiting.length - 1];
        if (last) this.landThrough(last);
    }

    private landThrough(hit: HeldHit): void {
        const at = this.waiting.indexOf(hit);
        if (at < 0) return;
        const landed = this.waiting.splice(0, at + 1);
        for (const each of landed) {
            for (const line of each.lines) this.output.log(line);
            for (const cue of each.cues) cue();
        }
        this.output.sync();
    }
}

function vitalsOf(body: DungeonEntity): ShownVitals {
    return {
        hp: body.stats.hp,
        statuses: (body.statuses ?? []).map(status => ({ ...status })),
        stages: { statStages: { ...body.stats.statStages }, travelSpeed: body.stats.travelSpeed },
    };
}
