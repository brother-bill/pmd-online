import type { SeededRunMode } from '@singularity/pmd-contracts';
import type { CarriedEgg, EggBag, EggWalk as CarriedEggWalk } from '../../../../core/services/town-ledger/carried-egg';

/** What the walk needs from the run around it. */
export interface EggWalkHost {
    /**
     * The bag whose Egg a step counts for right now, or null when it counts
     * for none (`eggWalkBag`).
     */
    carrying(): EggBag | null;
    /** The Egg reached its goal on this run (the "Your Egg moved!" line, doc 91 §9). */
    moved(): void;
    /** A write or a read that failed: reported, never thrown into the floor. */
    failed(error: unknown): void;
}

/** What decides whose Egg a run walks: `DungeonRunService`'s answers, and the run's bag. */
export interface EggWalkRun {
    /** The seeded run's mode, or null outside one. */
    seeded: SeededRunMode | null;
    /** The seeded run is the week's rewarded attempt. */
    rewarded: boolean;
    /** The run's bag holds an `egg` item. */
    eggInRunBag: boolean;
}

/**
 * Which bag's Egg a run walks (doc 91 §2.2, doc 87 §10.2 and §10.6).
 *
 * A run that took the town bag along walks the Egg in it. A seeded run
 * leaves that bag in town, so the daily's one attempt (a guest's too) and
 * the week's rewarded attempt walk the Egg waiting there, and a practice
 * weekly walks none.
 */
export function eggWalkBag(run: EggWalkRun): EggBag | null {
    if (run.seeded) return run.seeded === 'daily' || run.rewarded ? 'town' : null;
    return run.eggInRunBag ? 'run' : null;
}

/**
 * The Egg's walk on one run (doc 91 §2.2).
 *
 * A step is the leader landing on the next tile by walking
 * (`DungeonPlayer.onStepCounted`, the same landing as `onStepLanded`), and it
 * counts only while a bag the run answers for holds the Egg (`eggWalkBag`): a
 * warp, a knockback, a Teleport and a turn spent standing never reach `step`,
 * and an Egg in the Eggs tab is in neither bag. The count is kept here, on this client,
 * and written to the Egg's record by `flush`, which the scene calls when the
 * floor changes and when the run ends, like the run's other bag state.
 *
 * The Egg itself is asked for once, at the first step with it in the bag
 * (`CarriedEgg.walking`), which is also what looks in the town bag. Steps taken while that answer is on its way are
 * kept, and count once it lands. An Egg the record no longer has waiting in
 * the bag (`addSteps` answers null) ends the walk for the run.
 *
 * Nothing is said per step. The one line is `moved`, once, on the step that
 * brings the count to its goal; an Egg already there when the run began
 * says nothing.
 */
export class EggWalk {
    /** The Egg as last read or written, or null before the first ask and after it is gone. */
    private egg: CarriedEggWalk | null = null;
    /** The first ask, in flight or done. */
    private asking: Promise<void> | null = null;
    /** No Egg to walk on this run: none was waiting, or the record dropped it. */
    private gone = false;
    /** Steps taken and not yet written. */
    private pending = 0;
    private announced = false;
    /** The write chain: one `addSteps` at a time, in order. */
    private writes: Promise<void> = Promise.resolve();

    constructor(
        private readonly carried: Pick<CarriedEgg, 'walking' | 'addSteps'>,
        private readonly host: EggWalkHost,
    ) {}

    /** Steps counted on this run and not yet written (for specs and the test API). */
    get unwritten(): number {
        return this.pending;
    }

    /** One step of the leader's own landed. */
    step(): void {
        const bag = this.gone ? null : this.host.carrying();
        if (!bag) return;
        // Walked enough: the count stops at its goal (`hatchSteps`), so a
        // step past it is nothing to write.
        if (this.egg && this.egg.steps + this.pending >= this.egg.goal) return;
        this.pending += 1;
        if (!this.asking) this.asking = this.ask(bag);
        this.checkMoved();
    }

    /**
     * Write the steps counted so far to the Egg's record. Safe to call at
     * any time and more than once: with nothing counted it writes nothing.
     * Resolves once this write (and every one before it) has landed.
     */
    flush(): Promise<void> {
        this.writes = this.writes.then(() => this.write());
        return this.writes;
    }

    private async ask(bag: EggBag): Promise<void> {
        try {
            const egg = await this.carried.walking(bag);
            if (!egg) {
                this.end();
                return;
            }
            this.egg = egg;
            this.checkMoved();
        } catch (error) {
            this.host.failed(error);
            this.end();
        }
    }

    private async write(): Promise<void> {
        if (this.asking) await this.asking;
        const egg = this.egg;
        if (!egg) return;
        // Steps counted before the Egg was known may run past its goal.
        const steps = Math.min(this.pending, egg.goal - egg.steps);
        if (steps <= 0) {
            this.pending = 0;
            return;
        }
        // Taken off before the await: steps landing while it is out are the
        // next write's.
        this.pending -= steps;
        try {
            const after = await this.carried.addSteps(egg.id, steps);
            if (after === null) {
                this.end();
                return;
            }
            egg.steps = after;
        } catch (error) {
            // Not written: they go out with the next flush.
            this.pending += steps;
            this.host.failed(error);
        }
    }

    /** The line, once, when the count (written and not) first reaches the goal on this run. */
    private checkMoved(): void {
        const egg = this.egg;
        if (!egg || this.announced) return;
        if (egg.steps >= egg.goal) {
            // There before this run began: nothing to say.
            this.announced = true;
            return;
        }
        if (egg.steps + this.pending < egg.goal) return;
        this.announced = true;
        this.host.moved();
    }

    private end(): void {
        this.gone = true;
        this.egg = null;
        this.pending = 0;
    }
}
