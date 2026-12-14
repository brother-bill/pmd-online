import type { Mission } from '@singularity/pmd-contracts';
import type { DungeonRunService } from '../../../dungeon/services/dungeon-run.service';
import type { MissionPlanAnswerService } from '../../../multiplayer/services/mission-plan-answer';
import type { PartySessionService } from '../../../multiplayer/services/party-session.service';
import {
    buildDungeonMissionPlan,
    conflictingStoryMissions,
} from '../../../../shared/lib/mission-ledger/run-missions';
import type { RunStartPayload } from '../../../multiplayer/lib/protocol';
import type { StoryDirectorService } from '../../../story/services/story-director.service';

export interface PartyRunStartDeps {
    session: Pick<PartySessionService, 'collectMissionOffers' | 'broadcastRunStart' | 'supportsPartyVotes'>;
    answer: Pick<MissionPlanAnswerService, 'acceptedMissions' | 'isCleared'>;
    run: Pick<DungeonRunService, 'runSeed' | 'runInstanceId' | 'setMissionPlan' | 'setHostFirstClear' | 'setPartyVotesEnabled'> &
        Partial<Pick<DungeonRunService, 'setPartyStory' | 'contentsSalt' | 'seedRecord'>>;
    /**
     * Story in a party (doc 68 §3.8): the boss beat this save plays on the
     * dungeon's boss floor, which the run start carries so every follower
     * plays the same scene. Absent (a spec, a build without a director): the
     * run start says nothing and each save decides, as before.
     */
    story?: Pick<StoryDirectorService, 'bossBeatAt'> & Partial<Pick<StoryDirectorService, 'floorBeatsAt'>>;
    /**
     * Distinct story quests cannot both advance: the starter picks one (the
     * scene's inline choice). Resolves with the chosen mission id, `''` for
     * none, or undefined when there was nothing to choose.
     */
    chooseStory: (stories: Mission[]) => Promise<string | undefined>;
}

/**
 * A resume's half of the run start: the parked floor, and the descent the
 * parked run was (`parkedDescentBeat`: its boss beat, or null for full
 * depth). Absent `descentBeat` is the director's beat due now, as before.
 */
export interface PartyRunResume {
    floor: number;
    descentBeat?: string | null;
}

/**
 * Start — or resume — an expedition for the whole party, from the member who
 * pressed Enter or Resume (doc 10 §2, doc 55 §4.7).
 *
 * One request to every connected member gathers both halves of the
 * negotiation: their accepted jobs, which become the one owner-aware plan
 * every floor stages, and their clear record, which decides the run's ONE
 * first-clear cap. The run start carries `hostFirstClear` when this save OR
 * any member has not cleared the dungeon, or a member did not say (doc 55
 * §5.1) — so a veteran starter lifts nothing for anyone. The field keeps its
 * old name, so a follower on an older build obeys it unchanged.
 *
 * A resume (`floor`) runs the very same collection: `PmdRunState` keeps no
 * cap, and the members standing in town now are who enters, so the answer is
 * asked again rather than remembered.
 *
 * The flag is latched on our own run as well, which is where the dungeon
 * scene reads it for us and where a rejoiner's whereabouts answer gets it.
 */
export async function startPartyRun(
    deps: PartyRunStartDeps,
    dungeonId: string,
    resume?: PartyRunResume,
): Promise<void> {
    const mine = await deps.answer.acceptedMissions(dungeonId);
    const { offers, membersCleared } = await deps.session.collectMissionOffers(dungeonId, mine);
    const stories = conflictingStoryMissions(offers);
    const selected = stories.length > 1 ? await deps.chooseStory(stories) : undefined;
    const missionPlan = buildDungeonMissionPlan(dungeonId, offers, selected);
    const firstClear = !membersCleared || !(await deps.answer.isCleared(dungeonId));

    deps.run.setMissionPlan(missionPlan);
    deps.run.setHostFirstClear(firstClear);
    const partyVotesEnabled = deps.session.supportsPartyVotes();
    deps.run.setPartyVotesEnabled(partyVotesEnabled);
    const extras: Omit<RunStartPayload, 'dungeonId' | 'runSeed'> = { missionPlan, runId: deps.run.runInstanceId() };
    if (partyVotesEnabled) extras.partyVoteVersion = 1;
    if (resume) extras.floor = resume.floor;
    // Every run rolls its own contents on the seed's layout
    // (`floor-contents.ts`); the starter's salt is the party's.
    const contentsSalt = deps.run.contentsSalt?.() ?? null;
    if (contentsSalt !== null) extras.contentsSalt = contentsSalt;
    // The run's public seed beside its layout seed (doc 87 §9.2.3): a
    // follower plays `runSeed` as it is and shares the party's seed line.
    const seeds = deps.run.seedRecord?.();
    if (seeds) Object.assign(extras, seeds);
    // "Everyone has cleared it" is the field's absence — never `false`.
    if (firstClear) extras.hostFirstClear = true;
    if (deps.story) {
        // A resumed run keeps the descent it was parked as: the word is what
        // every follower caps by (doc 71 §16.1), so it must say the parked
        // run's beat, not the one due now.
        const beat = resume?.descentBeat !== undefined ? resume.descentBeat : await deps.story.bossBeatAt(dungeonId);
        // The mid-run encounters (doc 70 §8.1) ride with the boss beat, so
        // every member stages the same mini-boss on the same floor.
        const floors = (await deps.story.floorBeatsAt?.(dungeonId)) ?? [];
        await deps.run.setPartyStory?.({ beat, starter: true, floors });
        extras.storyBeat = beat ?? '';
        extras.storyFloors = floors;
    }
    deps.session.broadcastRunStart(dungeonId, deps.run.runSeed(), extras);
}
