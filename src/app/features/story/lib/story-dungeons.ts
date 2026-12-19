import { evaluateGate } from '../../../shared/lib/progression-gate/gate';
import {
    clockAllows,
    isBeatBuilt,
    isBeatExcluded,
    isCampaignActive,
    isCampaignComplete,
    type StoryBeatDef,
    type StoryCampaign,
    type StorySnapshot,
} from './campaign';

/**
 * The dungeons where going in can still move the story on: each holds a
 * beat homed on its boss floor or one of its numbered floors (doc 35 §2)
 * that this save can still be handed there. The Set Out gate's story beacon,
 * its Story kicker and "The story moves on when you clear it" read this
 * (doc 69 §4 [P] 4).
 *
 * The rule is the director's own for a home (`StoryDirectorService.dueBeat`:
 * an active, unfinished campaign's built beat, not played, not shut out by a
 * rival that played, its clock and gate passing), widened by exactly one
 * thing the run itself can bring: clearing THIS dungeon (a gate naming its
 * clear, an `orAfterClear` clock whose anchor has played). A beat waiting on
 * anything else does not light its dungeon, because clearing it again would
 * not give that scene (player report 2026-12-19: Far Amp Plains kept its
 * beacon after eight clears, its Zekrom beat shut out by Reshiram's door, or
 * still waiting on the square's "The Road North").
 */
export function storyDungeons(campaigns: readonly StoryCampaign[], snapshot: StorySnapshot): ReadonlySet<string> {
    const out = new Set<string>();
    for (const campaign of campaigns) {
        if (!isCampaignActive(campaign, snapshot) || isCampaignComplete(campaign, snapshot)) continue;
        for (const beat of campaign.beats) {
            const dungeonId = dungeonHomeOf(beat);
            if (dungeonId === null || out.has(dungeonId)) continue;
            if (beatAheadIn(beat, dungeonId, snapshot)) out.add(dungeonId);
        }
    }
    return out;
}

/** The dungeon a boss- or floor-homed beat lives in, else null. */
function dungeonHomeOf(beat: StoryBeatDef): string | null {
    const home = beat.home;
    if (home.kind !== 'boss' && home.kind !== 'floor') return null;
    return home.dungeonId;
}

/** Can this beat still play in its dungeon, now or once that dungeon is cleared? */
function beatAheadIn(beat: StoryBeatDef, dungeonId: string, snapshot: StorySnapshot): boolean {
    if (!isBeatBuilt(beat) || snapshot.beats.has(beat.id) || isBeatExcluded(beat, snapshot)) return false;
    const clock = beat.clock;
    const clockOk = clockAllows(beat, snapshot) || (clock?.orAfterClear === true && snapshot.beats.has(clock.after));
    if (!clockOk) return false;
    if (beat.requires === undefined) return true;
    const afterClear: StorySnapshot = {
        ...snapshot,
        clearedCounts: { ...snapshot.clearedCounts, [dungeonId]: (snapshot.clearedCounts[dungeonId] ?? 0) + 1 },
    };
    return evaluateGate(beat.requires, afterClear);
}
