import type { Mission } from '@singularity/pmd-contracts';
import type { DungeonRunService } from '../../services/dungeon-run/dungeon-run.service';
import type { MissionPlanAnswerService } from '../../services/party/mission-plan-answer';
import type { PartySessionService } from '../../services/party/party-session.service';
import {
    buildDungeonMissionPlan,
    conflictingStoryMissions,
} from '../../../shared/lib/missions/run-missions';
import type { RunStartPayload } from '../../../shared/lib/multiplayer/protocol';

export interface PartyRunStartDeps {
    session: Pick<PartySessionService, 'collectMissionOffers' | 'broadcastRunStart' | 'supportsPartyVotes'>;
    answer: Pick<MissionPlanAnswerService, 'acceptedMissions' | 'isCleared'>;
    run: Pick<DungeonRunService, 'runSeed' | 'runInstanceId' | 'setMissionPlan' | 'setHostFirstClear' | 'setPartyVotesEnabled'>;
    /**
     * Distinct story quests cannot both advance: the starter picks one (the
     * scene's inline choice). Resolves with the chosen mission id, `''` for
     * none, or undefined when there was nothing to choose.
     */
    chooseStory: (stories: Mission[]) => Promise<string | undefined>;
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
    resume?: { floor: number },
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
    // "Everyone has cleared it" is the field's absence — never `false`.
    if (firstClear) extras.hostFirstClear = true;
    deps.session.broadcastRunStart(dungeonId, deps.run.runSeed(), extras);
}
