import { missionVariantOf, type Mission } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../../shared/config/balance.config';
import { chebyshev } from '../../../../shared/lib/grid/grid-util';
import { isTreasureHunt } from '../../../../shared/lib/mission-ledger/mission-status';
import type { GridPosition } from '../../../../shared/types/grid';

/** What this game's own floor, and the party's shared one, show right now. */
export interface JobFloor {
    floor(): number;
    /** In a detour room, which borrows the number of the floor it left. */
    inDetour(): boolean;
    /** The floor a job is staged on, in its own dungeon's count. */
    missionFloor(mission: Mission): number;
    /** The tile a job's client stands on here, while it does. */
    clientTile(missionId: string): GridPosition | undefined;
    /** Where the shared floor has every member of the party. */
    memberTiles(): readonly GridPosition[];
    /** The shared floor has this foe felled. */
    foeFell(enemyId: string): boolean;
    /** The foe is on its feet, on our board or the shared one. */
    foeStands(enemyId: string): boolean;
    /** An escort job's client is on our board and on its feet. */
    escortStands(missionId: string): boolean;
    /** The party member the shared floor gave a treasure hunt's box to, if not us. */
    boxHolder(missionId: string): string | undefined;
}

/** A finished job the party reported and this game could not confirm. */
export interface DoubtedJob {
    missionId: string;
    /** Who reported it; unknown for one read off an adopted floor. */
    byPeerId?: string;
}

/**
 * "Your job is done when your game saw it done" (doc 100 §4.8, #7153).
 *
 * In a party the floor host orders a job's completion and every game follows
 * it. For a job of OURS that order writes our save, and a rescue is reported
 * to the server, so it is checked first against what this game knows of its
 * own floor: the right floor, and the objective met there. Who met it does
 * not matter. A teammate's kill, walk or delivery shows on the shared floor
 * as ours does, and that is what is read here.
 *
 * One that cannot be confirmed is kept (`doubt`) and asked about again until
 * the floor shows it (`confirmed`): the job stays accepted, its client stays
 * where it stands, and it can still be finished. The host orders a job once,
 * so nothing but this list would settle it later.
 *
 * Kept as marks, not as events to replay: they are this game's own memory, so
 * a new host mid-floor changes none of them.
 */
export class JobEvidence {
    /** Clients a member of the party was seen beside on this floor. */
    private readonly reached = new Set<string>();
    /** Jobs this game confirmed and settled: a rescue's client is off its tile while the server is asked. */
    private readonly settledJobs = new Set<string>();
    /** Escort clients this game brought to their floor. */
    private readonly arrived = new Set<string>();
    /** Escort clients this run saw fall, and not stand up again. */
    private readonly fallen = new Set<string>();
    private readonly doubted = new Map<string, DoubtedJob>();

    constructor(private readonly here: JobFloor) {}

    /** A run starts. */
    resetRun(): void {
        this.resetFloor();
        this.settledJobs.clear();
        this.fallen.clear();
        this.doubted.clear();
    }

    /** The floor's staging was taken down: its clients and arrivals are behind us. */
    resetFloor(): void {
        this.reached.clear();
        this.arrived.clear();
    }

    /** Our own leader satisfied this job's client. */
    clientReached(missionId: string): void {
        this.reached.add(missionId);
    }

    /** A teammate stepped onto `tile`, in the host's order. */
    memberStepped(tile: GridPosition, missionIds: Iterable<string>): void {
        for (const missionId of missionIds) {
            if (this.beside(tile, missionId)) this.reached.add(missionId);
        }
    }

    escortArrived(missionId: string): void {
        this.arrived.add(missionId);
    }

    escortFell(missionId: string): void {
        this.fallen.add(missionId);
    }

    escortRose(missionId: string): void {
        this.fallen.delete(missionId);
    }

    /** Does what this game knows of its floor show `mission` done? */
    showsDone(mission: Mission, byPeerId?: string): boolean {
        if (this.settledJobs.has(mission.id)) return true;
        const floor = this.here.floor();
        const target = this.here.missionFloor(mission);
        const onFloor = floor === target && !this.here.inDetour();
        if (mission.type === 'find-item') {
            // An ordinary one is finished by carrying the item out, which no
            // teammate can report. A client's box counts once it is off its
            // floor in the hands the shared floor put it in; while we are
            // still on that floor, only its holder can say they left with it.
            if (!isTreasureHunt(mission)) return false;
            const holder = this.here.boxHolder(mission.id);
            if (holder === undefined) return false;
            return floor > target || (floor === target && !onFloor) || (onFloor && byPeerId === holder);
        }
        if (mission.type === 'escort') {
            if (this.fallen.has(mission.id)) return false;
            if (missionVariantOf(mission) !== 'bodyguard') {
                return floor >= target && this.arrived.has(mission.id);
            }
            if (!onFloor) return false;
            const attacker = `outlaw-${mission.id}`;
            if (this.here.foeFell(attacker)) return true;
            // An attacker nobody could place leaves nothing to guard against.
            return !this.here.foeStands(attacker) &&
                (this.arrived.has(mission.id) || this.here.escortStands(mission.id));
        }
        if (!onFloor) return false;
        if (mission.type === 'defeat-outlaw') return this.here.foeFell(`outlaw-${mission.id}`);
        return this.reached.has(mission.id) ||
            this.here.memberTiles().some(tile => this.beside(tile, mission.id));
    }

    /** The scene is settling this job on what we said, so a repeat of the party's word is no news. */
    settled(missionId: string): void {
        this.settledJobs.add(missionId);
    }

    doubt(job: DoubtedJob): void {
        this.doubted.set(job.missionId, job);
    }

    /** The kept jobs this game can confirm now, taken off the list. */
    confirmed(missionOf: (missionId: string) => Mission | undefined): DoubtedJob[] {
        if (this.doubted.size === 0) return [];
        const settled: DoubtedJob[] = [];
        for (const job of [...this.doubted.values()]) {
            const mission = missionOf(job.missionId);
            if (mission && !this.showsDone(mission, job.byPeerId)) continue;
            this.doubted.delete(job.missionId);
            if (mission) settled.push(job);
        }
        return settled;
    }

    private beside(tile: GridPosition, missionId: string): boolean {
        const client = this.here.clientTile(missionId);
        return client !== undefined && chebyshev(tile, client) <= BALANCE.partyJobs.clientReachTiles;
    }
}
