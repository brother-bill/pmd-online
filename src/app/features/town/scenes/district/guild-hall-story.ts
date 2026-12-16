import { Scenes } from '../../../../shared/enums/scenes';
import { isRecord } from '../../../../shared/lib/util/is-record';
import { belowTextureKey } from '../../../../core/scenes/district-kit/district-descriptor';
import { NIB_NAME_RETURNED_BEAT } from '../../../story/lib/nib-name';
import { copyStoryBack, readStoryBack, type RegionStoryBack } from '../region/region-story-handoff';
import { GUILD_HALL_DESCRIPTOR, GUILD_HALL_IMAGE } from './guild-hall-stations';

/**
 * A story scene the square hands to the guild hall (`GuildHallScene`), the
 * walkable room it happens in, the region maps' shape
 * (`region/region-story-handoff.ts`): the beat's home stays the square (the
 * director raises it there), the square fades out and the hall loads with
 * the scene in its transition data, and the hall plays it on arrival,
 * records the beat once it has ended, and sends the player back to where
 * they stood in the square (`back`).
 *
 * - A4-7a, Names, out loud (doc 71 §10, §15 item 20): Nib's name said by
 *   everyone. It was told from the square over the `guild-hall` painting,
 *   and still is whenever the hall's own painting will not load
 *   (`GUILD_HALL_STORY_PAINTING`): a story never stands on the flat
 *   missing-painting stand-in.
 *
 * A1-4's induction reaches the hall by its own hand-off
 * (`guild-tour-handoff.ts`): it comes by the tour, records only in the hall
 * and sends nobody back.
 *
 * Its own small file so the square (in the main bundle) can build the data
 * without pulling the hall's staging in with it.
 */

/** A4-7a's facts, read at the hand-off: whether Nib had a nickname (`nib-nickname`), for its line. */
export interface GuildHallNamesStory {
    beat: typeof NIB_NAME_RETURNED_BEAT;
    hadNickname: boolean;
}

/** One story the hall tells, by its beat. */
export type GuildHallStory = GuildHallNamesStory;

export interface GuildHallStoryHandOff {
    story: GuildHallStory;
    /** Where the player stood in the square; null when there was no walker to read (the hall fades back up instead). */
    back: RegionStoryBack | null;
}

/**
 * The painting the hand-off waits for, under the hall's own texture key
 * (`belowTextureKey` of its descriptor), so a painting the square loaded is
 * the one the hall draws.
 */
export const GUILD_HALL_STORY_PAINTING = {
    key: belowTextureKey(GUILD_HALL_DESCRIPTOR),
    path: GUILD_HALL_IMAGE,
} as const;

/**
 * The transition data for the hand-off: an arrival as down the guild's
 * stairs from the square (`from`, the hall's `spawn` at their foot; doc 87
 * §3), carrying the scene and the way back.
 */
export function guildHallStoryHandOffData(handOff: GuildHallStoryHandOff): {
    from: Scenes.HubWorld;
    guildHallStory: GuildHallStoryHandOff;
} {
    const story: GuildHallStory = { beat: handOff.story.beat, hadNickname: handOff.story.hadNickname };
    const back = handOff.back ? copyStoryBack(handOff.back) : null;
    return { from: Scenes.HubWorld, guildHallStory: { story, back } };
}

/**
 * The story a hall arrival carries, or null: an ordinary visit (the door,
 * the tour's induction), or data that is not the hand-off's shape.
 */
export function readGuildHallStoryHandOff(data: unknown): GuildHallStoryHandOff | null {
    if (!isRecord(data) || !isRecord(data['guildHallStory'])) return null;
    const { story, back } = data['guildHallStory'];
    if (!isRecord(story) || story['beat'] !== NIB_NAME_RETURNED_BEAT || typeof story['hadNickname'] !== 'boolean') return null;
    const parsed: GuildHallStory = { beat: NIB_NAME_RETURNED_BEAT, hadNickname: story['hadNickname'] };
    if (back === null || back === undefined) return { story: parsed, back: null };
    const home = readStoryBack(back);
    return home ? { story: parsed, back: home } : null;
}
