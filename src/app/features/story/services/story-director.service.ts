import { migrateStoryRecord } from '../lib/story-record';
import { Injectable, inject, signal } from '@angular/core';
import { SaveService } from '../../../core/services/save/save.service';
import { ProgressService } from '../../../core/services/progress/progress.service';
import { StoryStateService } from './story-state.service';
import { rankForRp } from '../../../shared/lib/rank/rank-engine';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { floorEncounterDef } from '../config/story-floor-encounters.config';
import { STORY_RUNS, type WaitingStoryRun } from '../config/story-runs.config';
import type { StoryBeatDef, StoryCampaign, StoryClockGate, StoryClockReading, StoryMoment, StorySnapshot } from '../lib/campaign';
import { duskKey } from '../lib/story-dusk';
import { clockOpensAt } from '../lib/story-clock-opens';
import { playableStoryCampaigns, storyBeat, storyCampaigns } from '../lib/campaign-registry';
import { jirachiWeekState } from '../lib/jirachi-week';
import { squareWeather, type SquareWeather } from '../lib/square-weather';
import { squareStutterActive, squareStutterForVisit, type SquareStutterPlan } from '../lib/square-stutter';
import { storyJournalRows, type StoryJournalRow } from '../lib/story-journal';
import { storyDungeons } from '../lib/story-dungeons';
import { EMPTY_VOW_LOG, vowLogRows, type VowLog } from '../lib/vow-log';
import { heldKeyItems, type HeldKeyItem } from '../../../shared/config/story-key-items.config';
import type { JirachiWeekState } from '../lib/jirachi-week';
import type {
    DueStoryBeat,
    StoryCampaignStatus,
} from '../lib/story-director';
import {
    afterBeatDismissed,
    afterBeatPlayed,
    campaignStatuses,
    runStoryMoment,
} from '../lib/story-director';
import { clockAllows, isBeatBuilt, isBeatExcluded, isCampaignActive, isCampaignComplete, playableBeats, storyClockChoiceId, storyClockClearChoiceId } from '../lib/campaign';
import { evaluateGate } from '../../../shared/lib/progression-gate/gate';
// Side-effecting import: registers the campaigns that ship with the game.
import '../lib/campaigns';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { MapPreviewStateService } from '../../../core/services/dev-state/map-preview-state.service';
import { StoryDevStateService } from '../../../core/services/dev-state/story-dev-state.service';
import { GAME_CLOCK } from '../../../core/services/clock/game-clock';

/** What a moment answered with — the beat to play and what the town may hint. */
export interface StoryMomentAnswer {
    due: DueStoryBeat | null;
    nudgeKeys: readonly string[];
}

/** A beat that waits for real time, as the Dungeon Gate tells it (`clockNudge`). */
export interface StoryClockNudge {
    /** The line while the clock holds it; takes `{{time}}`. */
    readonly heldKey: string;
    /** The line once it has opened, or null for none. */
    readonly openKey: string | null;
    /** When it opens, or null when it is open already. */
    readonly opensAt: Date | null;
    /** It plays on ENTERING the square, so a player standing there has to step out and back. */
    readonly inSquare: boolean;
}

/**
 * The Team Log's Key items page (doc 71 §15 items 6, 15): the items this
 * save has been given, and the names that fill their lines.
 */
export interface StoryKeyItemsView {
    readonly items: readonly HeldKeyItem[];
    /** `{{player}}` and `{{partner}}` for the item lines; null before the save has a pair. */
    readonly names: { readonly player: string; readonly partner: string } | null;
}

/**
 * The push model's front door (doc 35 §2).
 *
 * Scenes raise a MOMENT ('I am the square and the player just arrived') and
 * are handed at most one beat to play. They no longer decide which beat is
 * next — the campaign registry declares that, and the director schedules it.
 *
 * Everything here is local RxDB + pure functions. There is no network read on
 * the path between arriving somewhere and a beat playing (doc 21 §6 OFF-1).
 *
 * The three writes this service makes (advance the counters, rest after a
 * push, count a dismissal) all go through `StoryStateService`, which performs
 * them inside the profile write lock — the story record is one object and a
 * beat marked from one scene while another advanced a counter would otherwise
 * erase it.
 */
@Injectable({ providedIn: 'root' })
export class StoryDirectorService {
    private readonly save = inject(SaveService);
    private readonly progress = inject(ProgressService);
    private readonly storyState = inject(StoryStateService);
    private readonly crashReports = inject(CrashReportService);
    private readonly mapPreview = inject(MapPreviewStateService);
    private readonly storyDev = inject(StoryDevStateService);
    private readonly clock = inject(GAME_CLOCK);
    /** Dev tools' pinned square weather (`pinSquareWeather`); undefined follows the story. */
    private readonly weatherPin = signal<SquareWeather | undefined>(undefined);
    /** The pin, for the dev tools' row and the square, which redraws when it moves. */
    readonly squareWeatherPin = this.weatherPin.asReadonly();

    /**
     * Raise a moment. Returns the beat to play (or null) and any nudge lines
     * for beats still waiting at their homes.
     *
     * Never throws: a failed read leaves the story where it was, which is
     * the same stance the ambient layer takes — a quiet town beats a broken
     * hub entry.
     */
    async moment(
        moment: StoryMoment,
        owned: () => boolean = () => true,
    ): Promise<StoryMomentAnswer> {
        try {
            if (!owned()) return { due: null, nudgeKeys: [] };
            // A developer map preview stands on the map without its story:
            // no beat is handed out and the counters are not advanced.
            if (this.mapPreview.active()) return { due: null, nudgeKeys: [] };
            // The story browser is writing a story point: no beat until the
            // save is whole, so a write on a live square starts nothing.
            if (this.storyDev.applying()) return { due: null, nudgeKeys: [] };
            const snapshot = await this.snapshot();
            if (!owned()) return { due: null, nudgeKeys: [] };
            const campaigns = this.playableCampaigns();
            const state = await this.storyState.campaignsRecord();
            if (!owned()) return { due: null, nudgeKeys: [] };
            const result = runStoryMoment(moment, snapshot, state, campaigns);
            if (result.state !== state) {
                await this.storyState.setCampaignsRecord(result.state, owned);
            }
            return { due: result.due, nudgeKeys: result.nudgeKeys };
        } catch (error) {
            this.crashReports.reportRejection('story-director/moment')(error);
            return { due: null, nudgeKeys: [] };
        }
    }

    /**
     * The beat played. Marks it (the truth state, doc 35 §8), starts the rest
     * window if it was pushed, and stamps any campaign this completed.
     *
     * Call this INSTEAD of `StoryStateService.markBeat` for a directed beat —
     * calling `markBeat` directly still works and loses only the rest window,
     * which is why the shipped scenes keep working while they are wired over.
     */
    async played(due: DueStoryBeat, ownedBy: () => boolean = () => true): Promise<void> {
        const owned = this.onThisSave(ownedBy);
        if (!owned()) return;
        await this.storyState.markBeat(due.beat.id, owned);
        if (!owned()) return;
        await this.afterScene(due.beat, owned);
        if (!owned()) return;
        const state = await this.storyState.campaignsRecord();
        if (!owned()) return;
        const next = afterBeatPlayed(state, due.delivery);
        if (next !== state) await this.storyState.setCampaignsRecord(next, owned);
        if (!owned()) return;
        await this.stampCompletion(due.campaignId, owned);
        if (!owned()) return;
        const snapshot = await this.snapshot();
        if (!owned()) return;
        await this.storyState.stampCampaignMilestones(snapshot, this.playableCampaigns(), undefined, owned);
    }

    /**
     * A beat played somewhere the director was not asked for it (doc 68
     * §1.2: the back-lanes chase is handed out by the square, and its beat
     * plays when the gang falls in the dungeon). Played as a `home` delivery
     * when its campaign is playable and the beat is still due; otherwise
     * nothing, so a replay or a save outside the act writes no beat.
     */
    async playedBeat(beatId: string, owned: () => boolean = () => true): Promise<void> {
        if (!owned()) return;
        const due = await this.dueBeat(beatId);
        if (due && owned()) await this.played(due, owned);
    }

    /**
     * The beat as the director would hand it out at its home, or null when
     * it is not due right now (not playable, already played, its gate or
     * clock not passing, or its campaign not playable for this save). Read
     * only: no counter moves.
     */
    async dueBeat(beatId: string): Promise<DueStoryBeat | null> {
        try {
            const campaign = this.playableCampaigns().find(entry => entry.beats.some(beat => beat.id === beatId));
            if (!campaign) return null;
            const snapshot = await this.snapshot();
            if (!isCampaignActive(campaign, snapshot) || isCampaignComplete(campaign, snapshot)) return null;
            const beat = playableBeats(campaign, snapshot).find(entry => entry.id === beatId);
            if (!beat) return null;
            return {
                campaignId: campaign.id,
                beat,
                delivery: 'home',
                waited: 0,
                deferrals: 0,
                summonsKey: null,
                dismissible: beat.dismissible !== false,
            };
        } catch (error) {
            this.crashReports.reportRejection('story-director/due-beat')(error);
            return null;
        }
    }

    /**
     * The boss beat this save would play on a dungeon's boss floor right now,
     * or null (doc 68 §3.8). A party's starter puts it on the run start, so
     * every follower plays the scene the starter's save calls for. Read only.
     */
    async bossBeatAt(dungeonId: string): Promise<string | null> {
        for (const campaign of this.playableCampaigns()) {
            for (const beat of campaign.beats) {
                if (beat.home.kind !== 'boss' || beat.home.dungeonId !== dungeonId) continue;
                if (await this.dueBeat(beat.id)) return beat.id;
            }
        }
        return null;
    }

    /**
     * The dungeons where going in can still move the story on
     * (`storyDungeons`): the Set Out gate's story beacon. Read only; never
     * throws (a failed read is reported and lights nothing, since no story
     * flag is better than a wrong one).
     */
    async storyDungeons(): Promise<ReadonlySet<string>> {
        try {
            return storyDungeons(this.playableCampaigns(), await this.snapshot());
        } catch (error) {
            this.crashReports.reportRejection('story-director/story-dungeons')(error);
            return new Set();
        }
    }

    /**
     * The story runs whose beat is due right now (R74), in `STORY_RUNS`
     * order: the Back Lanes after a "later" at the heist, Skyreach Steps at
     * Night once the climb is due. The square offers each on an entry; the
     * gate's Story tab and the Team Log list them, so a "later" never leaves
     * the run out of reach. Read only; never throws (`dueBeat` does not).
     */
    async waitingStoryRuns(): Promise<WaitingStoryRun[]> {
        const out: WaitingStoryRun[] = [];
        for (const [runId, run] of Object.entries(STORY_RUNS)) {
            const due = await this.dueBeat(run.beat);
            if (due) out.push({ runId, campaignId: due.campaignId });
        }
        return out;
    }

    /**
     * The mid-run story encounters (`story-floor-encounters.config.ts`) this
     * save has due in a dungeon right now, each on its own floor (doc 70
     * §8.1). A party's starter puts them on the run start, so every member
     * stages the same mini-boss on the same floor (`floorEncounterBeat`).
     * Read only.
     */
    async floorBeatsAt(dungeonId: string): Promise<string[]> {
        const due: string[] = [];
        for (const campaign of this.playableCampaigns()) {
            for (const beat of campaign.beats) {
                if (beat.home.kind !== 'floor' || beat.home.dungeonId !== dungeonId) continue;
                if (!floorEncounterDef(beat.id)) continue;
                if (await this.dueBeat(beat.id)) due.push(beat.id);
            }
        }
        return due;
    }

    /**
     * A full dungeon clear finished (owner 2026-12-06, #5705). For every
     * playable campaign, each beat whose clock takes clears
     * (`StoryClockGate.orAfterClear`), whose anchor has played and which has
     * not played itself gets its anchor stamped (`markClearedAfter`), which
     * makes the beat due now (`clockAllows`). The stamp names only the
     * anchor that had played at the time, so a clear before a Jirachi day
     * never counts for the day after it, and one clear moves the week at
     * most one day. First stamp wins.
     *
     * The caller decides what a full clear is (an escape or a faint is not);
     * this only records it. Never throws: a failed write leaves the clock to
     * the game day, the same stance `moment` takes.
     */
    async recordFullClear(ownedBy: () => boolean = () => true): Promise<void> {
        try {
            const owned = this.onThisSave(ownedBy);
            if (!owned()) return;
            const snapshot = await this.snapshot();
            if (!owned()) return;
            const anchors = new Set<string>();
            for (const campaign of this.playableCampaigns()) {
                for (const beat of campaign.beats) {
                    const clock = beat.clock;
                    if (!clock?.orAfterClear || snapshot.beats.has(beat.id)) continue;
                    if (!snapshot.beats.has(clock.after) || snapshot.clock?.clearedAfter?.has(clock.after)) continue;
                    anchors.add(clock.after);
                }
            }
            if (anchors.size === 0) return;
            await this.storyState.markClearedAfter([...anchors], this.clockReading().today, owned);
        } catch (error) {
            this.crashReports.reportRejection('story-director/record-full-clear')(error);
        }
    }

    /**
     * What the Dungeon Gate says about a beat that waits for real time (doc
     * 70 §15.3: the Long Walk and the next dusk), or null. The beat is built,
     * unplayed and its gate passes; its clock either still holds it
     * (`opensAt`, when it will not) or has let it in. One that is open comes
     * before one still held, since it can be played now. Offline too: the
     * snapshot's clock falls back to the device's. Read only.
     */
    async clockNudge(): Promise<StoryClockNudge | null> {
        const snapshot = await this.snapshot();
        let held: StoryClockNudge | null = null;
        for (const campaign of this.playableCampaigns()) {
            if (!isCampaignActive(campaign, snapshot) || isCampaignComplete(campaign, snapshot)) continue;
            for (const beat of campaign.beats) {
                if (!beat.clock || !beat.heldNudgeKey || !isBeatBuilt(beat) || snapshot.beats.has(beat.id)) continue;
                if (isBeatExcluded(beat, snapshot)) continue;
                if (beat.requires !== undefined && !evaluateGate(beat.requires, snapshot)) continue;
                const nudge = { heldKey: beat.heldNudgeKey, openKey: beat.nudgeKey ?? null, inSquare: beat.home.kind === 'hub' };
                if (clockAllows(beat, snapshot)) return { ...nudge, opensAt: null };
                const opensAt = clockOpensAt(beat.clock, snapshot.clock?.playedOn[beat.clock.after] ?? '');
                if (opensAt) held ??= { ...nudge, opensAt };
            }
        }
        return held;
    }

    /**
     * A key scene was seen to its END on this client without being this
     * save's beat to play (doc 68 §3.8): a guest in someone else's party, or
     * a scene a scene-owned gate played outside the director. Records it as
     * witnessed, which is what the act-complete check reads, and nothing
     * else: the beat is NOT marked, and no choice is taken from anyone
     * else's save. A guest AHEAD of the host (who has the beat already) gets
     * a no-op, so a replay changes nothing.
     *
     * Not a key scene, or not a beat at all: ignored.
     *
     * A PERSONAL key scene (doc 70 §15.1, `StoryBeatDef.personal`) is
     * recorded the same way, so the copy can be offered as a replay, but
     * the act gate never counts it (`isBeatSatisfied`): the guest's own
     * save has to play it.
     */
    async witnessed(beatId: string, ownedBy: () => boolean = () => true): Promise<void> {
        const owned = this.onThisSave(ownedBy);
        const def = storyBeat(beatId);
        if (!def?.key || !owned()) return;
        if (await this.storyState.hasBeat(beatId)) return;
        await this.storyState.markWitnessed(beatId, owned);
        if (!owned()) return;
        const campaign = storyCampaigns().find(entry => entry.beats.includes(def));
        if (campaign) await this.stampCompletion(campaign.id, owned);
    }

    /**
     * `owned`, and the save in use still the one this chain began on. A beat
     * played on a scene ledger replay's throwaway save writes its bookkeeping
     * one write at a time, and the replay may put the real save back while
     * the last of it is still under way; without this the tail (a milestone
     * stamp) landed on the real save.
     */
    private onThisSave(owned: () => boolean): () => boolean {
        const swaps = this.storyDev.saveSwaps();
        return () => owned() && this.storyDev.saveSwaps() === swaps;
    }

    /**
     * What a played beat writes beside itself: a key scene is witnessed
     * (played counts), and a beat another beat's clock waits on records the
     * game day it played (doc 68 §3.7, Jirachi's Week).
     */
    private async afterScene(beat: StoryBeatDef, owned: () => boolean): Promise<void> {
        if (beat.key) await this.storyState.markWitnessed(beat.id, owned);
        if (!owned()) return;
        const anchor = clockAnchorKind(beat.id);
        if (anchor) {
            // A `next-dusk` clock waits on the evening its anchor played in
            // (doc 70 §15.3); a `next-game-day` one on the game day.
            const stamp = anchor === 'next-dusk' ? this.duskReading() : this.clockReading().today;
            await this.storyState.setClockDay(beat.id, stamp, {}, owned);
        }
    }

    /**
     * The player waved a pushed beat away (doc 35 §3). The beat is NOT marked:
     * it stays due, backs off for a full patience window, and after
     * `MAX_BEAT_DEFERRALS` dismissals stops pushing while remaining playable
     * at its home forever.
     */
    async dismissed(due: DueStoryBeat): Promise<void> {
        const state = await this.storyState.campaignsRecord();
        await this.storyState.setCampaignsRecord(
            afterBeatDismissed(state, due.campaignId, due.beat.id),
        );
    }

    /**
     * Every campaign with its evaluated state — a campaign list's rows.
     *
     * Stamps milestones first (doc 35 §8.2), which is what makes a save that
     * finished Act 1 before campaigns existed read as finished rather than
     * as never-started. The stamp writes nothing when nothing changed, so
     * this stays a read for every save after the first look.
     */
    async status(): Promise<readonly StoryCampaignStatus[]> {
        const campaigns = this.playableCampaigns();
        await this.storyState.stampCampaignMilestones(await this.snapshot(), campaigns);
        const snapshot = await this.snapshot();
        const state = await this.storyState.campaignsRecord();
        return campaignStatuses(campaigns, snapshot, state);
    }

    /**
     * Stamp a campaign's `completionBeat` once every required beat is played
     * (doc 35 §6.1), so that "the main story is done" is an ordinary beat gate
     * and no consumer of `Gate` has to learn about campaigns.
     *
     * Idempotent: `markBeat` only ever sets true, and Act 1's completion beat
     * is additionally written by `DungeonScene` after Lugia, which is exactly
     * why this has to be safe to run twice.
     */
    private async stampCompletion(campaignId: string, owned: () => boolean = () => true): Promise<void> {
        if (!owned()) return;
        const campaign = this.playableCampaigns().find(entry => entry.id === campaignId);
        if (!campaign?.completionBeat) return;
        const snapshot = await this.snapshot();
        if (!owned()) return;
        if (!isCampaignComplete(campaign, snapshot)) return;
        if (await this.storyState.hasBeat(campaign.completionBeat)) return;
        await this.storyState.markBeat(campaign.completionBeat, owned);
    }

    /**
     * The gate snapshot, built from local RxDB.
     *
     * The same shape `FeatureGateService` builds, and deliberately built
     * again rather than shared: that service's snapshot is a *town feature*
     * question with its own refresh lifecycle, and coupling a cutscene's
     * timing to a Charter page's cache would make one of them wrong.
     */
    private async snapshot(): Promise<StorySnapshot> {
        await this.progress.whenLoaded();
        const profile = await this.save.getProfile();
        // Use the same read-only legacy migration as StoryState. Otherwise
        // an old awakening save would be offered the new tutorial again.
        const story = migrateStoryRecord(profile.story);
        const stripSpine = (key: string) =>
            key.startsWith('spine.') ? key.slice('spine.'.length) : key;

        const beats = new Set(
            Object.entries(story.beats)
                .filter(([, done]) => done === true)
                .map(([key]) => stripSpine(key)),
        );
        const choices = Object.fromEntries(
            Object.entries(story.choices).map(([key, option]) => [
                stripSpine(key),
                option,
            ]),
        );
        const clearedCounts: Record<string, number> = {};
        for (const dungeon of DUNGEON_REGISTRY) {
            if (this.progress.isCleared(dungeon.id)) clearedCounts[dungeon.id] = 1;
        }

        const witnessed = new Set(
            Object.entries(story.witnessed)
                .filter(([, seen]) => seen === true)
                .map(([key]) => stripSpine(key)),
        );
        const clockPrefix = storyClockChoiceId('');
        const clearPrefix = storyClockClearChoiceId('');
        const playedOn: Record<string, string> = {};
        const clearedAfter = new Set<string>();
        for (const [id, value] of Object.entries(choices)) {
            if (typeof value !== 'string') continue;
            if (id.startsWith(clockPrefix)) playedOn[id.slice(clockPrefix.length)] = value;
            else if (id.startsWith(clearPrefix)) clearedAfter.add(id.slice(clearPrefix.length));
        }
        const clock: StoryClockReading = { ...this.clockReading(), dusk: this.duskReading(), playedOn, clearedAfter };

        return {
            beats,
            choices,
            clearedCounts,
            rankTier: rankForRp(profile.rankPoints).tier,
            tokens: {},
            keys: new Set(),
            regions: new Set(),
            witnessed,
            clock,
        };
    }

    /**
     * Jirachi's Week as it stands (doc 68 §2.6): the square reads it to put
     * Jirachi to sleep on the crossroads stone between scenes, and the story
     * browser to show and move the week. Null with no Act 2 registered.
     */
    async jirachiWeek(): Promise<JirachiWeekState | null> {
        const act2 = this.playableCampaigns().find(campaign => campaign.id === 'act2');
        if (!act2) return null;
        return jirachiWeekState(act2, await this.snapshot());
    }

    /**
     * The Team Log's Story page (doc 68 §3.6): every registered campaign,
     * released or not, with its status chip. An unreleased one reads
     * "Coming soon" outside the dev story slot.
     */
    async journal(): Promise<StoryJournalRow[]> {
        try {
            return storyJournalRows(storyCampaigns(), await this.snapshot(), { preview: this.storyDev.devSlot() });
        } catch (error) {
            this.crashReports.reportRejection('story-director/journal')(error);
            return [];
        }
    }

    /**
     * The Story page's "In your own words" (doc 68 §3.4, doc 70 §14 item 13,
     * doc 71 §15 item 12): each vow the hero answered and what they kept, in
     * story order, with the Partner's name for a label that says it. Read
     * only (`peekCast`, never `cast`), and never throws: a failed read is
     * reported, and shows nothing (the rows) or the fallback name (the
     * Partner's).
     */
    async vowLog(): Promise<VowLog> {
        let rows: VowLog['rows'];
        try {
            rows = vowLogRows(await this.snapshot());
        } catch (error) {
            this.crashReports.reportRejection('story-director/vow-log')(error);
            return EMPTY_VOW_LOG;
        }
        if (rows.length === 0) return EMPTY_VOW_LOG;
        try {
            const cast = await this.storyState.peekCast();
            return { rows, partner: cast?.current.partner.name ?? null };
        } catch (error) {
            this.crashReports.reportRejection('story-director/vow-log')(error);
            return { rows, partner: null };
        }
    }

    /**
     * The story's key items (doc 71 §21 item 6: beats, not items), derived
     * from the beats this save PLAYED. A key scene only witnessed in another
     * player's party hands this save nothing. Never throws: a failed read is
     * reported and lists nothing.
     */
    async keyItems(): Promise<StoryKeyItemsView> {
        try {
            // The items stand on the beats alone: a roster that will not read
            // costs the lines their names, never the list its rows.
            const [snapshot, cast] = await Promise.all([
                this.snapshot(),
                this.storyState.peekCast().catch((error: unknown) => {
                    this.crashReports.reportRejection('story-director/key-items-cast')(error);
                    return null;
                }),
            ]);
            return {
                items: heldKeyItems(snapshot.beats),
                names: cast ? { player: cast.current.hero.name, partner: cast.current.partner.name } : null,
            };
        } catch (error) {
            this.crashReports.reportRejection('story-director/key-items')(error);
            return { items: [], names: null };
        }
    }

    /**
     * The square's weather during Movement 3 (doc 68 §2.5, "two weathers"),
     * or null when it is the square's own. Never throws. A dev pin
     * (`pinSquareWeather`) answers first, whatever the story or the day.
     */
    async squareWeather(): Promise<SquareWeather | null> {
        const pinned = this.weatherPin();
        if (pinned) return pinned;
        try {
            const act2 = this.playableCampaigns().find(campaign => campaign.id === 'act2');
            if (!act2) return null;
            return squareWeather(act2, await this.snapshot());
        } catch (error) {
            this.crashReports.reportRejection('story-director/square-weather')(error);
            return null;
        }
    }

    /**
     * The square's repeat stutter (doc 70 §3 A3-0a, `square-stutter.ts`):
     * whether this visit gets one, and after what delay, rolled from
     * `random` (a presentation stream, never the gameplay RNG). Null outside
     * the window (before A3-0a, after A3-2a, no Act 3) or on a miss. Never
     * throws.
     */
    async squareStutterForVisit(random: () => number = Math.random): Promise<SquareStutterPlan | null> {
        try {
            const act3 = this.playableCampaigns().find(campaign => campaign.id === 'act3');
            if (!act3) return null;
            return squareStutterForVisit(act3, await this.snapshot(), random);
        } catch (error) {
            this.crashReports.reportRejection('story-director/square-stutter')(error);
            return null;
        }
    }

    /** Is the square still stuttering (A3-0a played, A3-2a not)? Read again when a visit's stutter fires. Never throws. */
    async squareStutterActive(): Promise<boolean> {
        try {
            const act3 = this.playableCampaigns().find(campaign => campaign.id === 'act3');
            if (!act3) return false;
            return squareStutterActive(act3, await this.snapshot());
        } catch (error) {
            this.crashReports.reportRejection('story-director/square-stutter')(error);
            return false;
        }
    }

    /**
     * Dev tools → Time and previews → Square weather: force a rain day or a
     * sun day over the square (and the Two weathers scene, A2-3a), whatever
     * the game day's parity and the story; undefined goes back to the
     * story. Not saved: a reload is the story's weather again.
     */
    pinSquareWeather(weather: SquareWeather | undefined): void {
        this.weatherPin.set(weather);
    }

    /**
     * Today's game day (doc 68 §3.7): api-time's game day while the clock is
     * trusted (`source: 'server'`), this device's own otherwise
     * (`'local'`), which is the offline path every clock gate declares.
     * Never a network read: the game clock answers from its last sync or the
     * device clock, and the request that syncs it belongs to the daily cycle.
     */
    /**
     * The campaigns this save plays: released ones, plus unreleased ones in
     * the dev story slot (doc 68: Act 2 is built beat by beat behind this).
     */
    private playableCampaigns(): readonly StoryCampaign[] {
        return playableStoryCampaigns({ preview: this.storyDev.devSlot() });
    }

    /**
     * The evening we are in (`duskKey`, doc 70 §15.3), on the same clock as
     * `clockReading`: the game clock's `now()`, which is api-time's instant while
     * trusted and this device's own otherwise, so the Long Walk's wait has
     * its offline path. Never a network read.
     */
    duskReading(): string {
        return duskKey(this.clock.now());
    }

    clockReading(): Omit<StoryClockReading, 'playedOn' | 'dusk' | 'clearedAfter'> {
        return { today: this.clock.gameDay(), source: this.clock.trusted() ? 'server' : 'local' };
    }
}

/**
 * Does any beat's clock wait on this one? Then its play day (or, for a
 * `next-dusk` clock, its evening) is recorded. Null when nothing waits.
 */
function clockAnchorKind(beatId: string): StoryClockGate['kind'] | null {
    for (const campaign of storyCampaigns()) {
        for (const beat of campaign.beats) if (beat.clock?.after === beatId) return beat.clock.kind;
    }
    return null;
}

export type { StoryCampaign, StoryCampaignStatus, DueStoryBeat };
