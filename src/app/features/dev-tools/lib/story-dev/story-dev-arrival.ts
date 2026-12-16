/**
 * What the story browser's banner says once a jump has landed (owner,
 * 2026-11-01: "Sometimes it teleports me to the hub world rooms and nothing
 * happens"). The trigger contract is the director's own (`campaign.ts`): a
 * beat plays at its home moment when its campaign is active and its gate
 * passes, and is pushed at its `pushAt` moments once its patience is spent.
 * This module reads that contract for one step against the save as written
 * and says either what the point is waiting for, or why nothing will fire
 * from here — never nothing.
 *
 * Also here: the lookups the Flags tab uses to link a beat or a flag to the
 * step of the line that records it ("Play the scene this flag records").
 *
 * Developer-only, so English inline. Pure: no Angular.
 */
import type { GateSnapshot } from '../../../../shared/lib/progression-gate/gate';
import { Scenes } from '../../../../shared/enums/scenes';
import { getTownFeature, isFeatureRemembered } from '../../../../shared/config/town/town-features';
import type { StoryBeatDef, StoryCampaign } from '../../../story/lib/campaign';
import { beatPushMoments, dueBeats, isCampaignActive } from '../../../story/lib/campaign';
import { STORY_BEAT_TRIGGERS } from './story-dev-catalog';
import type { StoryStep } from '../../../town/lib/story-stage/story-timeline';

/**
 * The maps a beat's `home` can name, as the panel says them: never a scene
 * key (R76, "Waiting for: entering DistrictSouthScene"). A map missing here
 * falls back to its key, and `story-dev-arrival.spec.ts` fails on any
 * district home without a name.
 */
export const STORY_MAP_NAMES: Readonly<Record<string, string>> = {
    [Scenes.HubWorld]: 'the square',
    [Scenes.DistrictNorth]: 'the Guild Grounds (north road)',
    [Scenes.DistrictSouth]: 'the Landing (south road)',
    [Scenes.PostOffice]: "the Pelipper Post Office (the Guild Grounds' Pelipper door)",
    [Scenes.BeachIntro]: 'the beach',
    [Scenes.Plot]: 'your camp',
};

/** A map's name for the panel, or its key when it has none yet. */
export function storyMapName(key: string): string {
    return STORY_MAP_NAMES[key] ?? key;
}

/** The pond's door, as the panel says it when it is shut. */
const DOOR_TEXT: Readonly<Record<'pond', string>> = {
    pond: 'Whiscash Pond is still closed with the save as written (it opens on the first graypatch with Tiny Woods cleared, or at Bronze rank)',
};

/**
 * Said after every boss floor's arrival (R78, owner: "I have seen none [no
 * post-battle dialogue] when I go to the next scene"): the outro is a scene
 * of its own that only the win plays, and the next point's jump writes the
 * save past it.
 */
export const BOSS_OUTRO_NOTE = 'The outro follows the win; "Play the outro" on this point skips the fight and plays it.';

/** The banner once "Play the outro" has pressed the win (`StoryDevService.playBossOutro`). */
export function bossOutroArrival(dungeon: string): ArrivalExpectation {
    return {
        canFire: true,
        text:
            `On the boss floor of ${dungeon}: every enemy was felled through the real defeat path, so the outro plays now ` +
            'and records what a win records. "Play the outro" again replays it from the same save.',
    };
}

export interface ArrivalExpectation {
    /** The point's trigger can fire from the save as written. */
    canFire: boolean;
    /** What the banner says: what it waits for, or why nothing will happen. */
    text: string;
}

/** How ids read in the text. */
export interface ArrivalNames {
    dungeon: (id: string) => string;
}

export function arrivalExpectation(
    step: StoryStep,
    campaigns: readonly StoryCampaign[],
    snapshot: GateSnapshot,
    names: ArrivalNames = { dungeon: id => id },
): ArrivalExpectation {
    if (step.kind !== 'beat') {
        const dungeon = names.dungeon(step.dungeonId);
        return {
            canFire: true,
            text:
                (step.kind === 'boss'
                    ? `On the boss floor of ${dungeon}: its own story scene plays on this first visit. `
                    : `On the boss floor of ${dungeon}: beat the guardian to record the clear. `) + BOSS_OUTRO_NOTE,
        };
    }
    const beat = step.beat;
    const campaign = campaigns.find(c => c.id === step.campaignId);
    if (campaign) {
        if (!isCampaignActive(campaign, snapshot)) {
            return { canFire: false, text: `Nothing will play here: campaign "${campaign.id}" is not open with the save as written.` };
        }
        if (snapshot.beats.has(beat.id)) {
            return {
                canFire: false,
                text: `Nothing will play here: ${beat.id} is already marked played. Unmark it on the Flags tab to see it again.`,
            };
        }
        if (!dueBeats(campaign, snapshot).some(b => b.id === beat.id)) {
            return {
                canFire: false,
                text: `Nothing will play here: ${beat.id} is not due with the save as written (its Needs row says what it waits on).`,
            };
        }
    }
    // The scene's own door, which the campaign's gate does not always cover:
    // a place that is shut plays nothing however due its beat is.
    const door = STORY_BEAT_TRIGGERS[beat.id]?.door;
    if (door && !isFeatureRemembered(getTownFeature(door), snapshot)) {
        return { canFire: false, text: `Nothing will play here: ${DOOR_TEXT[door]}.` };
    }
    return { canFire: true, text: `${homeText(beat, names)}${pushText(beat)}` };
}

function homeText(beat: StoryBeatDef, names: ArrivalNames): string {
    const home = beat.home;
    switch (home.kind) {
        case 'hub':
            return 'Waiting for: square entry. The trigger arms as the square loads; if nothing starts, leave and re-enter the square.';
        case 'district': {
            const trigger = STORY_BEAT_TRIGGERS[beat.id];
            const map = storyMapName(home.id);
            if (trigger?.station) {
                return `Waiting for: ${trigger.does}. The jump took you there and opened it, so the scene plays now; if it did not start, walk up to it and interact.`;
            }
            const does = trigger?.does ?? `arriving on ${map}`;
            return `Waiting for: ${does}. The jump took you there and the trigger arms as ${map} loads; if nothing starts, leave by a road and come back.`;
        }
        case 'station':
            return `Waiting for: the ${home.id} station. It was opened for you and the scene plays inside it; walk up and interact to open it again.`;
        case 'board':
            return 'Waiting for: the job board. It was opened for you; the posting shows there.';
        case 'boss':
            return `On the boss floor of ${names.dungeon(home.dungeonId)}: the scene plays as the boss floor is entered. ${BOSS_OUTRO_NOTE}`;
        case 'floor':
            return `On floor ${home.floor} of ${names.dungeon(home.dungeonId)}: it is in the stairs' room.`;
    }
}

function pushText(beat: StoryBeatDef): string {
    const parts: string[] = [];
    const pushes = beatPushMoments(beat);
    if (pushes.includes('hub-enter') && beat.home.kind !== 'hub') parts.push('It is also pushed on square entry.');
    if (beat.patience) parts.push(`It waits ${beat.patience} visit(s) before it is pushed; at its home it plays at once.`);
    return parts.length ? ` ${parts.join(' ')}` : '';
}

/** The index of the first step that marks `beatId`, or null (a beat nothing on the line plays). */
export function pointForBeat(steps: readonly StoryStep[], beatId: string): number | null {
    const step = steps.find(s => s.adds.beats.includes(beatId));
    return step ? step.index : null;
}

/** The index of the first step whose scene writes `flag`, or null (a flag no point records). */
export function pointForFlag(steps: readonly StoryStep[], flag: string): number | null {
    const step = steps.find(s => s.adds.flags.includes(flag));
    return step ? step.index : null;
}
