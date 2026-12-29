import type { Mission } from '@singularity/pmd-contracts';
import type { DungeonRunService } from '../../../dungeon/services/dungeon-run.service';
import type { MissionPlanAnswerService } from '../../../multiplayer/services/mission-plan-answer';
import type { PartySessionService } from '../../../multiplayer/services/party-session.service';
import {
    buildDungeonMissionPlan,
    conflictingStoryMissions,
} from '../../../../shared/lib/mission-ledger/run-missions';
import type { RunStartPayload } from '../../../multiplayer/lib/protocol';
import { hasFloorBoosts, type FloorBoostOffer } from '../../../../shared/lib/items/exclusive-floor-boosts';
import type { StoryDirectorService } from '../../../story/services/story-director.service';
import type { GatheringLineService } from '../../services/gathering-line.service';
import { storyRun } from '../../../story/config/story-runs.config';

export interface PartyRunStartDeps {
    session: Pick<PartySessionService, 'collectMissionOffers' | 'broadcastRunStart' | 'supportsPartyVotes'> &
        Partial<Pick<PartySessionService, 'supportsWildStrength'>>;
    answer: Pick<MissionPlanAnswerService, 'acceptedMissions' | 'isCleared'>;
    run: Pick<DungeonRunService, 'runSeed' | 'runInstanceId' | 'setMissionPlan' | 'setHostFirstClear' | 'setPartyVotesEnabled'> &
        Partial<Pick<DungeonRunService, 'setPartyStory' | 'contentsSalt' | 'coatSalt' | 'numberKey' | 'starterSignedOut' | 'seedRecord' | 'floorBoosts' | 'floorTakenOn' | 'miniBossDown' | 'setShortcutWord' | 'shortcutsTold' | 'settleWildStrength' | 'wildStrength'>>;
    /**
     * Story in a party (doc 68 §3.8): the boss beat this save plays on the
     * dungeon's boss floor, which the run start carries so every follower
     * plays the same scene. Absent (a spec, a build without a director): the
     * run start says nothing and each save decides, as before.
     */
    story?: Pick<StoryDirectorService, 'bossBeatAt'> & Partial<Pick<StoryDirectorService, 'floorBeatsAt' | 'dueBeat'>>;
    /**
     * Distinct story quests cannot both advance: the starter picks one (the
     * scene's inline choice). Resolves with the chosen mission id, `''` for
     * none, or undefined when there was nothing to choose.
     */
    chooseStory: (stories: Mission[]) => Promise<string | undefined>;
    /**
     * The square's "Gathering the party…" line (doc 66 §4), held while the
     * members' offers are collected, and down before the story choice is
     * asked. Absent (a spec): nothing is shown.
     */
    gathering?: Pick<GatheringLineService, 'during'>;
    /**
     * Settle the run's floor boosts (doc 88 §8, EX-6d) from this save and
     * what the members said they carry, before the run start names them.
     * Absent on a rescue, whose floors are the fallen team's: no boost.
     */
    settleFloorBoosts?: (offers: readonly FloorBoostOffer[]) => Promise<void>;
    /**
     * A fresh run's number being asked for (doc 28 §3.1.4), already bounded
     * and never rejecting: awaited before the run start, so every member
     * hears of it with the coats it stands for. Absent on a resume, which
     * keeps the number it was parked with.
     */
    runNumber?: Promise<void>;
    /**
     * This player's rank tier, which decides the run's shortcuts for the whole
     * party (doc 105 §7), or null while they are switched off. Absent (a
     * spec): the run start says nothing of them.
     */
    shortcutRank?: () => Promise<number | null>;
    /** A teammate took this very run up first (`ParkedRunParty`): it is not announced a second time. */
    overtaken?: () => boolean;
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
    const story = storyRun(dungeonId);
    if (story) {
        await startPartyStoryRun(deps, dungeonId, story.beat, resume);
        return;
    }
    const mine = await deps.answer.acceptedMissions(dungeonId);
    const collecting = deps.session.collectMissionOffers(dungeonId, mine);
    const { offers, membersCleared, floorOffers = [] } = await (deps.gathering ? deps.gathering.during(collecting) : collecting);
    const stories = conflictingStoryMissions(offers);
    const selected = stories.length > 1 ? await deps.chooseStory(stories) : undefined;
    const missionPlan = buildDungeonMissionPlan(dungeonId, offers, selected);
    const firstClear = !membersCleared || !(await deps.answer.isCleared(dungeonId));

    await deps.settleFloorBoosts?.(floorOffers);
    await deps.runNumber;

    deps.run.setMissionPlan(missionPlan);
    deps.run.setHostFirstClear(firstClear);
    const partyVotesEnabled = deps.session.supportsPartyVotes();
    deps.run.setPartyVotesEnabled(partyVotesEnabled);
    const extras: Omit<RunStartPayload, 'dungeonId' | 'runSeed'> = { missionPlan, runId: deps.run.runInstanceId() };
    if (partyVotesEnabled) extras.partyVoteVersion = 1;
    if (resume) Object.assign(extras, { floor: resume.floor }, floorTakenExtra(deps.run, resume.floor));
    // Every run rolls its own contents on the seed's layout
    // (`floor-contents.ts`); the starter's salt is the party's.
    Object.assign(extras, saltExtras(deps.run), floorBoostExtra(deps.run));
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
    // A resume has its floors skipped from the parked row already (`setResume`)
    const rankTier = (await deps.shortcutRank?.()) ?? null;
    if (rankTier !== null) {
        deps.run.setShortcutWord?.({ rankTier, storyBeats: extras.storyFloors ?? [] });
        Object.assign(extras, deps.run.shortcutsTold?.());
    }
    // Last, so the party it asks is the party that is told. After the story's
    // word too: a story descent's Pokémon are never toned down.
    await deps.run.settleWildStrength?.(() => deps.session.supportsWildStrength?.() ?? false);
    const wildStrength = deps.run.wildStrength?.() ?? 1;
    if (wildStrength < 1) extras.wildStrength = wildStrength;
    if (deps.overtaken?.()) return;
    deps.session.broadcastRunStart(dungeonId, deps.run.runSeed(), extras);
}

/**
 * Start — or resume — a story run (`STORY_RUNS`, doc 68 §3.2 item 5b) for
 * the whole party. The same run start as an expedition's, less what a story
 * run never has: no registry missions (the plan is empty, and no member is
 * asked for theirs), and no first-clear cap. `storyBeat` is the run's own
 * beat when it is due on this save, `''` otherwise; each follower's credit
 * is decided on its own save at the boss floor (`BossFloor.guestOutcome`).
 *
 * The id is no registry dungeon, so a member on a build from before party
 * story runs cannot build it and sits the run out as `unknown-dungeon`.
 */
async function startPartyStoryRun(
    deps: PartyRunStartDeps,
    runId: string,
    beat: string,
    resume?: PartyRunResume,
): Promise<void> {
    const missionPlan = buildDungeonMissionPlan(runId, []);
    // Nobody is asked here, so the floor boosts are the starter's own bag's.
    await deps.settleFloorBoosts?.([]);
    deps.run.setMissionPlan(missionPlan);
    deps.run.setHostFirstClear(false);
    const partyVotesEnabled = deps.session.supportsPartyVotes();
    deps.run.setPartyVotesEnabled(partyVotesEnabled);
    const extras: Omit<RunStartPayload, 'dungeonId' | 'runSeed'> = { missionPlan, runId: deps.run.runInstanceId() };
    if (partyVotesEnabled) extras.partyVoteVersion = 1;
    if (resume) Object.assign(extras, { floor: resume.floor }, floorTakenExtra(deps.run, resume.floor));
    Object.assign(extras, saltExtras(deps.run), floorBoostExtra(deps.run));
    // No director (a spec): the run start says nothing of the story, as an
    // expedition's does not.
    if (deps.story?.dueBeat) {
        const due = (await deps.story.dueBeat(beat)) !== null;
        await deps.run.setPartyStory?.({ beat: due ? beat : null, starter: true, floors: [] });
        extras.storyBeat = due ? beat : '';
        extras.storyFloors = [];
    }
    if (deps.overtaken?.()) return;
    deps.session.broadcastRunStart(runId, deps.run.runSeed(), extras);
}

/**
 * The run start's word on the starter's salts (`floor-contents.ts`): the
 * contents salt, and the coat salt when it is another one (the run's number,
 * or a resume's kept coats, owner 2026-12-19), so every member rolls the
 * starter's items and coats. With it the number's key, when the run has one, or the
 * word that its starter has no account to ask for one with.
 * Nothing when the run replays its contents.
 */
export function saltExtras(
    run: Partial<Pick<DungeonRunService, 'contentsSalt' | 'coatSalt' | 'numberKey' | 'starterSignedOut'>>,
): Pick<RunStartPayload, 'contentsSalt' | 'coatSalt' | 'numberKey' | 'noAccount'> {
    const contentsSalt = run.contentsSalt?.() ?? null;
    const coatSalt = run.coatSalt?.() ?? null;
    const numberKey = run.numberKey?.() ?? null;
    return {
        ...(contentsSalt !== null ? { contentsSalt } : {}),
        ...(coatSalt !== null && coatSalt !== contentsSalt ? { coatSalt } : {}),
        ...(numberKey !== null ? { numberKey } : {}),
        ...(run.starterSignedOut?.() ? { noAccount: true as const } : {}),
    };
}

/** A resume's word on what was already taken on `floor`, its fallen mini boss included, for every member to build it from; nothing on a fresh run. */
export function floorTakenExtra(
    run: Partial<Pick<DungeonRunService, 'floorTakenOn' | 'miniBossDown'>>,
    floor: number,
): Pick<RunStartPayload, 'floorTaken' | 'miniBossDown'> {
    const floorTaken = run.floorTakenOn?.(floor);
    return {
        ...(floorTaken ? { floorTaken } : {}),
        ...(run.miniBossDown?.(floor) ? { miniBossDown: true as const } : {}),
    };
}

/** The run start's word on the run's floor boosts (doc 88 §8, EX-6d); nothing when it has none. */
export function floorBoostExtra(run: Partial<Pick<DungeonRunService, 'floorBoosts'>>): Pick<RunStartPayload, 'floorBoosts'> {
    const floorBoosts = run.floorBoosts?.();
    return floorBoosts && hasFloorBoosts(floorBoosts) ? { floorBoosts } : {};
}
