/**
 * The Team Log's Story page (doc 68 §3.6): every campaign, with a status
 * chip each, so a player knows when an act is complete and whether there
 * is any story left to unlock.
 *
 * - **Complete**: its completion beat is stamped, or every required beat
 *   is satisfied (a key scene counts once witnessed, doc 68 §3.8).
 * - **In progress**: its gate is open.
 * - **Locked**: its gate is shut (the act before it is not finished).
 * - **Coming soon**: declared by the registry but not released to this
 *   save (`released: false` outside the dev story slot): it is computed,
 *   never written by hand.
 *
 * Each row also says what comes next (Discord pass dec7, owner
 * 2026-12-06: players with every Act 2 dungeon cleared thought the story
 * was broken, because Act 3 waits for Act 2's SCENES, not its dungeons):
 *
 * - **In progress**: `next`, where the act's next scene is waiting (a
 *   dungeon's deepest floor, "go back" when that dungeon was cleared before
 *   the scene was due; the square; the Landing), or what it waits for
 *   (Jirachi's next day, the Lantern Festival's evening).
 * - **Locked**: `unlock`, what opens it ("every scene of The Toll").
 *
 * Pure: no Angular. The director hands it the campaigns and a snapshot.
 */
import { Scenes } from '../../../shared/enums/scenes';
import { evaluateGate } from '../../../shared/lib/progression-gate/gate';
import type { StoryBeatDef, StoryCampaign, StorySnapshot } from './campaign';
import {
    clockAllows,
    isBeatBuilt,
    isBeatExcluded,
    isBeatSatisfied,
    isCampaignActive,
    isCampaignComplete,
    requiredBeats,
} from './campaign';
import { JIRACHI_FESTIVAL_DAY, jirachiDayOf } from './jirachi-week';
import { clockOpensAt } from './story-clock-opens';

export type StoryJournalStatus = 'complete' | 'in-progress' | 'locked' | 'coming-soon';

export interface StoryJournalRow {
    id: string;
    nameKey: string;
    blurbKey?: string;
    status: StoryJournalStatus;
    /** Required beats satisfied, and how many there are. */
    done: number;
    total: number;
    /** In progress: where the next scene waits, or what it waits for. */
    next?: StoryJournalLine;
    /** Locked: what opens it. */
    unlock?: StoryJournalLine;
}

/**
 * One line of the Story page, as a key. The page resolves the names: a
 * dungeon's (`dungeonId`, `{{dungeon}}`) and a campaign's (`campaignNameKey`,
 * `{{name}}`), so a language switch re-reads both.
 */
export interface StoryJournalLine {
    key: string;
    dungeonId?: string;
    campaignNameKey?: string;
    params?: Readonly<Record<string, number>>;
    /** When the clock that holds the scene opens: `{{time}}`, which the page writes in the player's own time. */
    opensAt?: Date;
}

export function storyJournalRows(
    campaigns: readonly StoryCampaign[],
    snapshot: StorySnapshot,
    opts: { preview: boolean },
): StoryJournalRow[] {
    return [...campaigns]
        .sort((a, b) => a.order - b.order)
        .map(campaign => {
            const required = requiredBeats(campaign);
            const done = required.filter(beat => isBeatSatisfied(beat, snapshot)).length;
            const status = journalStatus(campaign, snapshot, opts);
            const next = status === 'in-progress' ? nextStep(campaign, snapshot) : undefined;
            const unlock = status === 'locked' ? unlockLine(campaign, campaigns) : undefined;
            return {
                id: campaign.id,
                nameKey: campaign.nameKey,
                ...(campaign.blurbKey ? { blurbKey: campaign.blurbKey } : {}),
                status,
                done,
                total: required.length,
                ...(next ? { next } : {}),
                ...(unlock ? { unlock } : {}),
            };
        });
}

/**
 * Where an act in progress goes next. A required scene due now comes first
 * (the highest priority, then the act's own order); then a required scene
 * that only its clock holds; then any other scene due now, since an
 * optional one can be what a required one waits on (Act 3's briefing
 * follows the square's skipping day), or held by its clock (Act 4's walk
 * before the Chasm, doc 68 §3.7); then the act's own clears
 * (`completionRequires`). Undefined when none of those is true, so the row
 * says nothing rather than guess.
 */
export function nextStep(campaign: StoryCampaign, snapshot: StorySnapshot): StoryJournalLine | undefined {
    const waiting = (beat: StoryBeatDef) =>
        !isBeatSatisfied(beat, snapshot) && isBeatBuilt(beat) && !isBeatExcluded(beat, snapshot);
    const gateOpen = (beat: StoryBeatDef) => beat.requires === undefined || evaluateGate(beat.requires, snapshot);
    const byPriority = (a: StoryBeatDef, b: StoryBeatDef) => (b.priority ?? 0) - (a.priority ?? 0);

    const required = requiredBeats(campaign).filter(waiting);
    const reachable = required.filter(gateOpen);
    const due = reachable.filter(beat => clockAllows(beat, snapshot)).sort(byPriority);
    if (due.length > 0) return whereBeatWaits(due[0], snapshot);
    const held = reachable.find(beat => beat.clock !== undefined);
    if (held) return clockWait(held, snapshot);
    const other = campaign.beats
        .filter(beat => beat.required === false && waiting(beat) && gateOpen(beat) && clockAllows(beat, snapshot))
        .sort(byPriority);
    if (required.length > 0 && other.length > 0) return whereBeatWaits(other[0], snapshot);
    // An optional scene only its clock holds, while the act still has
    // required ones (Act 4's walk: trimmable, but the Chasm waits on it).
    const otherHeld = campaign.beats.find(beat => beat.required === false && beat.clock !== undefined && waiting(beat) && gateOpen(beat));
    if (required.length > 0 && otherHeld) return clockWait(otherHeld, snapshot);
    if (required.length === 0 && campaign.completionRequires && !evaluateGate(campaign.completionRequires, snapshot)) {
        return { key: 'story.square.log.story.next.clears' };
    }
    return undefined;
}

function whereBeatWaits(beat: StoryBeatDef, snapshot: StorySnapshot): StoryJournalLine {
    if (jirachiDayOf(beat.id) === JIRACHI_FESTIVAL_DAY) return { key: 'story.square.log.story.next.festival' };
    const home = beat.home;
    switch (home.kind) {
        case 'boss':
            // Cleared before the scene was due (Wish Cave before Sky Tower,
            // the Toll's three before Jirachi's week ended): the scene still
            // waits on that floor, and nothing else says to go back.
            return (snapshot.clearedCounts[home.dungeonId] ?? 0) > 0
                ? { key: 'story.square.log.story.next.boss-again', dungeonId: home.dungeonId }
                : { key: 'story.square.log.story.next.boss', dungeonId: home.dungeonId };
        case 'floor':
            return { key: 'story.square.log.story.next.floor', dungeonId: home.dungeonId, params: { floor: home.floor } };
        case 'hub':
            return { key: 'story.square.log.story.next.square' };
        case 'board':
            // A board notice's beat (doc 70 item 15): it is never pushed, so say where it is pinned.
            return { key: 'story.square.log.story.next.board' };
        case 'district':
            if (home.id === Scenes.DistrictSouth) return { key: 'story.square.log.story.next.landing' };
            if (home.id === Scenes.DistrictNorth) return { key: 'story.square.log.story.next.grounds' };
            if (home.id === Scenes.PostOffice) return { key: 'story.square.log.story.next.post-office' };
            return { key: 'story.square.log.story.next.town' };
        default:
            return { key: 'story.square.log.story.next.town' };
    }
}

/**
 * A scene whose gate is open and only its clock holds it: what comes, and
 * when. Undefined on a stored day that is no day at all.
 */
function clockWait(beat: StoryBeatDef, snapshot: StorySnapshot): StoryJournalLine | undefined {
    const clock = beat.clock;
    const opensAt = clock && clockOpensAt(clock, snapshot.clock?.playedOn[clock.after] ?? '');
    if (!opensAt) return undefined;
    const day = jirachiDayOf(beat.id);
    if (day === JIRACHI_FESTIVAL_DAY) return { key: 'story.square.log.story.next.festival-tomorrow', opensAt };
    if (day !== null && clock.orAfterClear) {
        return { key: 'story.square.log.story.next.jirachi-tomorrow', params: { day }, opensAt };
    }
    return clock.kind === 'next-dusk'
        ? { key: 'story.square.log.story.next.dusk', opensAt }
        : { key: 'story.square.log.story.next.tomorrow', opensAt };
}

/**
 * What opens a locked campaign, when its gate is another campaign's
 * completion beat (Act 3 behind `act2.complete`). Any other gate says
 * nothing: there is no honest one-line wording for it yet.
 */
function unlockLine(campaign: StoryCampaign, campaigns: readonly StoryCampaign[]): StoryJournalLine | undefined {
    const gate = campaign.gate;
    if (gate?.kind !== 'beat') return undefined;
    const before = campaigns.find(other => other.completionBeat === gate.beat);
    return before ? { key: 'story.square.log.story.unlock.after', campaignNameKey: before.nameKey } : undefined;
}

function journalStatus(campaign: StoryCampaign, snapshot: StorySnapshot, opts: { preview: boolean }): StoryJournalStatus {
    if (campaign.released === false && !opts.preview) return 'coming-soon';
    const stamped = campaign.completionBeat ? snapshot.beats.has(campaign.completionBeat) : false;
    if (stamped || isCampaignComplete(campaign, snapshot)) return 'complete';
    return isCampaignActive(campaign, snapshot) ? 'in-progress' : 'locked';
}
