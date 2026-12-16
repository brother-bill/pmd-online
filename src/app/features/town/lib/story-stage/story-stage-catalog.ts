/**
 * What the story line (`story-timeline.ts`) and the stage that plays a point
 * of it (`StoryStageService`) need to know about a beat that the campaign
 * registry cannot say: what sets off a map beat, what its scene writes
 * besides the beat, and which beats one sitting plays together.
 *
 * Shared by Dev tools → Story → Story browser and the Team Log's scene
 * ledger (R86 follow-up, owner playtest 2026-11-29: a ledger replay stages
 * the whole cutscene "the same way the dev scene editor panel does it"). It
 * sits in `town` because both read it and `town` is the lowest feature the
 * stage needs; the browser's labels (`STORY_BEAT_DEV_INFO`) stay in
 * `dev-tools/lib/story-dev/story-dev-catalog.ts`, which re-exports these.
 *
 * Pure: no Angular.
 */
import { BOSS_ENCOUNTERS } from '../../../dungeon/config/boss-encounters.config';
import { PLOT_GRANT_BEAT } from '../../../../shared/config/home.config';
import { HOME_ARRIVAL_BEAT } from '../../../story/lib/home-arrival';
import { STORY_QUESTS, prerequisiteQuests, type StoryQuestDef } from '../../../story/config/story-quests';
import type { Gate } from '../../../../shared/lib/progression-gate/gate';
import type { StoryBeatEffects, TimelineQuestBeat } from './story-timeline';

/**
 * What sets off a beat whose home is a MAP (`home.kind === 'district'`),
 * which the registry cannot say: the director only knows the map, and a map
 * can play its beat on arrival or at one of its stations (R76, owner: "Not
 * sure why it says Waiting for: entering DistrictSouthScene"; "Nothing plays
 * here"). Read from the scenes that play them:
 *
 * - `LandingScene.raiseArrivalMoment` plays the Act 2 Landing scenes, the
 *   festivals and the pond's unlock on arrival, and Pelipper's introduction
 *   at the Trade Post counter (`openTradePost`).
 * - `GuildGroundsScene.raiseArrivalMoment` plays the café visitor and the
 *   Soul Dew on arrival, and Munchlax's opening at the Play Yard's table
 *   (`openPlayYard`).
 * - The beach cold open and the plot's welcome home play as their maps load.
 *
 * Every district beat has a row (`story-dev-catalog.spec.ts`). Developer
 * text, English inline: the story browser shows `does`, and the shared stage
 * (`StoryStageService`) reads `station`.
 */
export interface StoryBeatTrigger {
    /**
     * The station on the beat's home map whose walk-up plays the scene. A
     * jump opens it for real (`StoryDevService.openStationIn`'s path, gates
     * and all). Absent: the scene plays on arrival.
     */
    station?: string;
    /** What the player does, after "Waiting for:", with map names, never scene keys. */
    does: string;
    /**
     * The town feature whose door the scene stands behind
     * (`FeatureGateService.isRemembered`): while it is shut, nothing plays.
     */
    door?: 'pond';
}

export const STORY_BEAT_TRIGGERS: Readonly<Record<string, StoryBeatTrigger>> = {
    'act1.awakening': { does: 'the beach cold open, which plays as the beach loads' },
    'home.arrival': { does: "arriving at your camp for the first time, straight after the tutorial family's thanks" },
    'square.pond': { does: 'arriving on the Landing (south road) with the pond open', door: 'pond' },
    'square.yard': { station: 'yard', does: "walking up to the Play Yard's table on the Guild Grounds (north road)" },
    'square.post-intro': { station: 'postmaster', does: "walking up to the postmaster's window in the Pelipper Post Office, behind the Guild Grounds' Pelipper door (north road)" },
    'act2.sea-sound': { does: 'arriving on the Landing (south road)' },
    'act2.saltlight': { does: 'arriving on the Landing (south road)' },
    'act2.cafe-visitor': { does: 'arriving on the Guild Grounds (north road)' },
    'act2.jirachi-day-4': { does: 'arriving on the Landing (south road)' },
    'act2.epilogue.saltlight': { does: 'arriving on the Landing (south road)' },
    'act3.soul-dew': { does: 'arriving on the Guild Grounds (north road)' },
    'act4.festival': { does: 'arriving on the Landing (south road)' },
};

/**
 * What a beat's own scene writes beside `markBeat`, read from the scenes:
 * `act1.tutorial`: `DungeonScene`'s memory room sets `tutorial-child-found`
 * and the run's settlement grants the tutorial tent, which records
 * `square.plot` (`HomeDeedsService.grantTutorialPlot`);
 * `act1.alakazam-sighting`: `HubWorldScene` sets `team-alakazam-intro`;
 * `square.plot`: `HubWorldScene` grants the plot (`HomeDeedsService.grantPlot`).
 */
export const STORY_BEAT_EFFECTS: Readonly<Record<string, StoryBeatEffects>> = {
    'act1.tutorial': { flags: ['tutorial-child-found'], grants: ['tutorial-plot'], beats: [PLOT_GRANT_BEAT] },
    'act1.alakazam-sighting': { flags: ['team-alakazam-intro'] },
    'square.plot': { grants: ['plot'] },
};

/** Effects keyed by beat id, for `buildStoryTimeline`. */
export function storyBeatEffects(): Record<string, StoryBeatEffects> {
    return { ...STORY_BEAT_EFFECTS };
}

/**
 * The square plays the Return (A4-6c) straight on from Three seats when it
 * is due (`hub-world.scene.ts`'s `act4.three-seats` case), but it is NOT a
 * sitting here: since the story consistency report (2026-11-29, §8.3) the
 * Return is a point of its own on the line and in the Team Log, so it can
 * be found, jumped to and replayed by itself. On a parked save (this line's
 * slot, a ledger replay) the square plays Three seats alone, so a point's
 * Play still plays only its point.
 */
/**
 * The camp welcome (`home.arrival`) is the first arrival's second scene
 * (`PlotScene.playHomeStory`): it plays straight on from the family's
 * thanks, which records `act1.tutorial`, and on a save from before the
 * tutorial handoff straight on from Persian's grant, which sends the team
 * to the plot. Either way it plays once, in the sitting of the scene that
 * brought the team home first, and never as a point of its own: the line
 * had it as one (point 10), and its Play said the welcome a second time
 * after the tutorial had already said it (owner playtest 2026-11-29).
 */
const HOME_SITTINGS: Readonly<Record<string, readonly string[]>> = {
    'act1.tutorial': [HOME_ARRIVAL_BEAT],
    [PLOT_GRANT_BEAT]: [HOME_ARRIVAL_BEAT],
};

/**
 * Every beat whose scene plays other beats in the same sitting, keyed by the
 * host beat, for `buildStoryTimeline`: a story boss's `alsoPlays`
 * (`BOSS_ENCOUNTERS`: Pecharunt's unbinding and farewell) and the plot's
 * welcome. Each sitting is one point on the
 * line (R62).
 */
export function storySittings(): Record<string, readonly string[]> {
    const out: Record<string, readonly string[]> = { ...HOME_SITTINGS };
    for (const encounter of Object.values(BOSS_ENCOUNTERS)) {
        const story = encounter.story;
        if (story?.alsoPlays?.length) out[story.beat] = story.alsoPlays;
    }
    return out;
}

/**
 * Every beat a story quest records when claimed (`setsBeat`), with the gate
 * its quest chain is offered on, for `buildStoryTimeline` and `beatChain`:
 * the quest's own `requires` and, through `requires.quest`, every earlier
 * quest's (each of several, when it waits on more than one), since a natural player claims each as soon as it is offered.
 * The board's other conditions (the mission's dungeon open, the tutorial
 * settled) hold long before any such quest on the line.
 */
export function storyQuestBeats(quests: readonly StoryQuestDef[] = STORY_QUESTS): TimelineQuestBeat[] {
    const byId = new Map(quests.map(quest => [quest.id, quest]));
    const gateOf = (quest: StoryQuestDef, seen: ReadonlySet<string>): Gate => {
        const r = quest.requires;
        const of: Gate[] = [];
        if (r.beat) of.push({ kind: 'beat', beat: r.beat });
        if (r.dungeonCleared) of.push({ kind: 'cleared', dungeonId: r.dungeonCleared });
        if (r.rankTier) of.push({ kind: 'rank', tier: r.rankTier });
        // Every quest it waits on (A3-4b's shell waits on three).
        for (const id of prerequisiteQuests(r)) {
            const prior = byId.get(id);
            if (prior && !seen.has(prior.id)) of.push(gateOf(prior, new Set([...seen, prior.id])));
        }
        return { kind: 'all', of };
    };
    return quests.flatMap(quest => (quest.setsBeat ? [{ beat: quest.setsBeat, requires: gateOf(quest, new Set([quest.id])) }] : []));
}
