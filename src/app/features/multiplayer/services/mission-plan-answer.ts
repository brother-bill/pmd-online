import { Injectable, InjectionToken, inject, type Provider } from '@angular/core';
import type { Mission } from '@singularity/pmd-contracts';
import { ProgressService } from '../../../core/services/progress/progress.service';
import { SaveService } from '../../../core/services/save/save.service';
import { floorBoostItems, type FloorBoostOffer } from '../../../shared/lib/items/exclusive-floor-boosts';

/** What this device tells a starter negotiating a run (`MissionPlanResponse`). */
export interface MissionPlanAnswer {
    /** My accepted missions targeting the dungeon. */
    missions: Mission[];
    /** Has this save cleared the dungeon (doc 55 §4.7)? */
    cleared: boolean;
    /** My leader and the floor items in my bag (doc 88 §8, EX-6d); absent with no leader. */
    floorOffer?: FloorBoostOffer;
}

/**
 * This device's side of the mission-plan exchange: the accepted jobs and the
 * clear record a starter asks every connected member for before a run.
 *
 * It lives off the scenes on purpose (doc 55 ticket 4). The answer used to be
 * `HubWorldScene`'s, registered while the square was up, so a member standing
 * in a district, the café or a home never answered — and under the run's one
 * first-clear cap a silence counts as "not cleared" (doc 55 §5.1). Reading
 * the save and the progress record needs no scene, so every town scene (and
 * none) answers the same.
 *
 * The starter reads its own side from here too, so the two halves of one
 * negotiation cannot disagree about what "accepted" or "cleared" means.
 */
@Injectable({ providedIn: 'root' })
export class MissionPlanAnswerService {
    private readonly save = inject(SaveService);
    private readonly progress = inject(ProgressService);

    async answer(dungeonId: string): Promise<MissionPlanAnswer> {
        const [missions, cleared, floorOffer] = await Promise.all([
            this.acceptedMissions(dungeonId),
            this.isCleared(dungeonId),
            // A read that fails says nothing about floors: the starter needs
            // the rest of the answer, whose silence would cap the party.
            this.floorOffer().catch(() => undefined),
        ]);
        return floorOffer ? { missions, cleared, floorOffer } : { missions, cleared };
    }

    /**
     * What this player brings to the run's floor boosts (doc 88 §8, EX-6d):
     * the leader who would walk in, and the bag's floor items. A sticky pile
     * does not count, as for every exclusive item.
     */
    async floorOffer(): Promise<FloorBoostOffer | undefined> {
        const [leader, bag] = await Promise.all([this.save.getLeader(), this.save.getBag()]);
        if (!leader) return undefined;
        const loose = bag.filter(row => row.qty > row.stickyQty).map(row => row.itemId);
        return { leader: leader.species, items: floorBoostItems(loose) };
    }

    /** My accepted missions targeting this dungeon (the shared run list). */
    async acceptedMissions(dungeonId: string): Promise<Mission[]> {
        const docs = await this.save.getMissions();
        return docs
            .filter(d => d.status === 'accepted')
            .map(d => d.missionJson as unknown as Mission)
            .filter(m => m.dungeonId === dungeonId);
    }

    /**
     * This save's clear record for the dungeon. A record that cannot be read
     * reads as cleared, as it always has for the starter (doc 55 §3.6): the
     * dungeon scene enters this client uncapped over it, so the party is not
     * capped over it either.
     */
    async isCleared(dungeonId: string): Promise<boolean> {
        try {
            await this.progress.whenLoaded();
        } catch {
            return true;
        }
        return this.progress.isCleared(dungeonId);
    }
}

/**
 * What the party session answers a teammate's mission-plan request with.
 * The session carries the question; it does not read the save. The app says
 * the answer is this save's (`provideMissionPlanAnswers()` in
 * `app.config.ts`). Without that the answer is no missions and not cleared,
 * which is all a session spec needs.
 */
export interface MissionPlanAnswers {
    answer(dungeonId: string): Promise<MissionPlanAnswer>;
}

export const MISSION_PLAN_ANSWERS = new InjectionToken<MissionPlanAnswers>('MISSION_PLAN_ANSWERS', {
    providedIn: 'root',
    factory: () => ({ answer: () => Promise.resolve({ missions: [], cleared: false }) }),
});

/** Mission-plan answers come from this save. Provided once, in `app.config.ts`. */
export function provideMissionPlanAnswers(): Provider {
    return { provide: MISSION_PLAN_ANSWERS, useExisting: MissionPlanAnswerService };
}
