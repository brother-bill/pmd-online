import type { RunMission } from '../../../../shared/lib/mission-ledger/run-missions';
import { isTreasureHunt } from '../../../../shared/lib/mission-ledger/mission-status';

/**
 * The treasure hunt job (#7152): carry the client's box off the floor it lies
 * on. It is staged as a find-item's item is, but the box stays the CLIENT's:
 * it leaves the bag when the job completes, and it never comes home any other
 * way, so the job is no source of the evolution items a Deluxe Box holds.
 *
 * This class knows which jobs' boxes are in this device's bag. A Deluxe Box
 * out of a sealed chamber is never one of them: only the tagged pickup (or a
 * party's transfer of it) counts. Boxes of one kind are alike in the bag, so
 * what is taken is always ONE of them, and the player's own count is what it
 * was.
 *
 * While the job is open its box never leaves the bag by the player's hand:
 * `keepInBag` tells the run store, and every way out asks `staysInBag`
 * (`shared/lib/items/stays-in-bag.ts`), the Egg's own rule. Without that, a
 * box dropped for a teammate would be theirs to keep and the job would lay
 * out another.
 *
 * What ends it:
 * - Leaving the floor with the box in the bag (stairs, a pitfall, a detour,
 *   or a live exit from the dungeon) completes the job.
 * - Leaving without it clears the found mark. The job stays accepted.
 * - A collapse takes the box and the mark. An SOS freeze keeps both.
 * - A run parked any other way keeps neither, since a Save & leave keeps
 *   nothing gained on its floor (`floor-gains.ts`): the resumed floor lays
 *   the box out again. So the ledger's `found` is written only by a freeze,
 *   and a mark found on a run that did not resume one is stale.
 */

interface Stack {
    readonly itemKey: string;
    readonly count: number;
    readonly sticky?: boolean;
}

/** One `itemKey` out of the bag: a loose one if there is one, the newest first. Null when it holds none. */
export function takeOneStacked<S extends Stack>(stacks: readonly S[], itemKey: string): S[] | null {
    let at = -1;
    stacks.forEach((stack, index) => {
        if (stack.itemKey !== itemKey || stack.count <= 0) return;
        if (at < 0 || !stack.sticky || stacks[at].sticky) at = index;
    });
    if (at < 0) return null;
    return stacks
        .map((stack, index) => (index === at ? { ...stack, count: stack.count - 1 } : stack))
        .filter(stack => stack.count > 0);
}

interface LedgerDoc {
    status: string;
    progress: Record<string, boolean>;
}

export interface TreasureHuntHost<D extends LedgerDoc> {
    missions(): readonly RunMission<D>[];
    /** The run's found marks (`DungeonScene.foundMissionItems`). */
    found(): Set<string>;
    bagHolds(itemKey: string): boolean;
    /** Take one out of the run bag; false when it holds none. */
    takeFromBag(itemKey: string): boolean;
    /** The boxes in the bag changed: one item id per job whose box it holds. */
    keepInBag(itemKeys: readonly string[]): void;
    /** The party's verdict gave this job's box to somebody else. */
    teammateHolds(missionId: string): boolean;
    say(key: string, params: Record<string, string>): void;
    complete(missionId: string): Promise<unknown>;
    writeFound(missionId: string, found: boolean): Promise<unknown>;
    /** Tick the job off the tracker (and off the scene's copy of its doc). */
    markDone(missionId: string): void;
    /** The tracker's line changed without the job being done. */
    refreshTracker(): void;
    /** "Leave the dungeon?", once the next floor is up. */
    askToLeave(missionId: string): void;
    /** Tell the party, whose trackers follow the host's order. `leaving`: this device's run ends here. */
    tellParty(missionId: string, leaving: boolean): void;
}

export class TreasureHunts<D extends LedgerDoc> {
    /** Job id → the box of it this bag holds, ours or one held for an absent owner. */
    private readonly carried = new Map<string, string>();

    constructor(private readonly host: TreasureHuntHost<D>) {}

    get carrying(): boolean {
        return this.carried.size > 0;
    }

    carries(missionId: string): boolean {
        return this.carried.has(missionId);
    }

    /** A run starts, fresh or resumed (`restore` brings back a frozen one's). */
    reset(): void {
        for (const missionId of [...this.carried.keys()]) this.letGo(missionId);
    }

    private hold(missionId: string, itemKey: string): void {
        this.carried.set(missionId, itemKey);
        this.host.keepInBag([...this.carried.values()]);
    }

    private letGo(missionId: string): boolean {
        if (!this.carried.delete(missionId)) return false;
        this.host.keepInBag([...this.carried.values()]);
        return true;
    }

    /**
     * The box came into the bag. A second one of the same job goes straight
     * back out: a resumed party lays the box out for everybody, the owner
     * who still has it from the freeze included.
     */
    received(missionId: string, itemKey: string): void {
        if (this.carried.has(missionId)) this.host.takeFromBag(itemKey);
        else this.hold(missionId, itemKey);
    }

    /** The party gave the box to its owner: ours leaves the bag, if we had it. */
    handedOver(missionId: string): void {
        const itemKey = this.carried.get(missionId);
        if (itemKey !== undefined && this.letGo(missionId)) this.host.takeFromBag(itemKey);
    }

    /** The host refused our pickup, and its rollback has taken the box out of the bag. */
    refused(missionId: string): void {
        this.letGo(missionId);
    }

    /** Is this job's box still to be picked up (again), as the stairs question asks it? */
    leftOnFloor(missionId: string): boolean {
        const itemKey = this.carried.get(missionId);
        return itemKey !== undefined && !this.host.bagHolds(itemKey);
    }

    /**
     * The found marks an accepted ledger brings into a run. Only the resume
     * of a frozen run has the box to go with one; any other mark is stale,
     * and must never be answered with the player's own Deluxe Box.
     */
    restore(resumed: boolean): Promise<void> {
        const writes: Promise<unknown>[] = [];
        for (const entry of this.host.missions()) {
            const { doc, mission } = entry;
            if (!isTreasureHunt(mission) || doc?.status !== 'accepted' || !doc.progress['found']) continue;
            if (resumed && mission.target && this.host.bagHolds(mission.target)) {
                this.hold(mission.id, mission.target);
                this.host.found().add(mission.id);
            } else {
                writes.push(this.clearMark(entry));
            }
        }
        return settledAll(writes);
    }

    /**
     * The team left the floor, or (`leaving`) the dungeon alive. Each of our
     * own jobs whose box is in the bag is done; one whose box is not goes
     * back to accepted. A teammate's job is theirs to settle, and a box held
     * for an absent owner stays until the run ends. Settles once: a finished
     * job's doc is no longer accepted.
     *
     * Two players can own one job and its one box. The one without it waits
     * for the other's completion to come through the party, except on a way
     * out of the dungeon, where nothing more will come.
     */
    leftFloor(leaving = false): Promise<void> {
        const writes: Promise<unknown>[] = [];
        for (const entry of this.host.missions()) {
            const { doc, mission } = entry;
            if (!isTreasureHunt(mission) || doc?.status !== 'accepted') continue;
            const itemKey = this.carried.get(mission.id);
            if (itemKey === undefined && !this.host.found().has(mission.id)) continue;
            this.letGo(mission.id);
            const out = itemKey === undefined
                ? leaving && this.host.teammateHolds(mission.id)
                : this.host.takeFromBag(itemKey);
            if (!out) {
                writes.push(this.clearMark(entry));
                this.host.refreshTracker();
                continue;
            }
            this.host.say('dungeon.log.mission.treasure-out', { name: mission.client });
            writes.push(this.host.complete(mission.id));
            this.host.markDone(mission.id);
            if (itemKey !== undefined) this.host.tellParty(mission.id, leaving);
            if (!leaving) this.host.askToLeave(mission.id);
        }
        if (leaving) writes.push(this.giveBack());
        return settledAll(writes);
    }

    /**
     * The run is over (or parked) for this device: no client's box stays in
     * the bag. `helped`: only those held for somebody else, before a collapse
     * is known to be a freeze.
     */
    giveBack(which: 'all' | 'helped' = 'all'): Promise<void> {
        const writes: Promise<unknown>[] = [];
        for (const [missionId, itemKey] of [...this.carried]) {
            const entry = this.host.missions().find(candidate => candidate.mission.id === missionId);
            const ours = entry?.doc?.status === 'accepted';
            if (ours && which === 'helped') continue;
            this.letGo(missionId);
            this.host.takeFromBag(itemKey);
            if (entry && ours) writes.push(this.clearMark(entry));
        }
        return settledAll(writes);
    }

    /** The run froze on an SOS, bag and all: the marks go into the ledger with it. */
    frozen(): Promise<void> {
        return settledAll([...this.carried].map(([missionId, itemKey]) =>
            this.host.writeFound(missionId, this.host.bagHolds(itemKey))));
    }

    /** A bag without the clients' boxes: what a quicksave parks, and what an SOS may offer its rescuer. */
    bagWithout<S extends Stack>(stacks: readonly S[]): S[] {
        let left = [...stacks];
        for (const itemKey of this.carried.values()) left = takeOneStacked(left, itemKey) ?? left;
        return left;
    }

    /** After such a quicksave: the parked run lays our boxes out again, so no mark may outlive it. */
    parked(): Promise<void> {
        return settledAll(this.host.missions()
            .filter(({ doc, mission }) => doc?.status === 'accepted' && this.carried.has(mission.id))
            .map(({ mission }) => this.host.writeFound(mission.id, false)));
    }

    private clearMark(entry: RunMission<D>): Promise<unknown> {
        const { doc, mission } = entry;
        this.host.found().delete(mission.id);
        if (doc) entry.doc = { ...doc, progress: { ...doc.progress, found: false } };
        return this.host.writeFound(mission.id, false);
    }
}

async function settledAll(writes: readonly Promise<unknown>[]): Promise<void> {
    await Promise.all(writes);
}
