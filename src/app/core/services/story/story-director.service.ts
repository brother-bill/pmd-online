import { migrateStoryRecord } from '../../../shared/lib/story/story-record';
import { Injectable, inject } from '@angular/core';
import { SaveService } from '../save/save.service';
import { ProgressService } from '../progress/progress.service';
import { StoryStateService } from './story-state.service';
import { rankForRp } from '../../../shared/lib/dungeon/progression';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import type { GateSnapshot } from '../../../shared/lib/progression/gate';
import type { StoryCampaign, StoryMoment } from '../../../shared/lib/story/campaign';
import { storyCampaigns } from '../../../shared/lib/story/campaign-registry';
import type {
    DueStoryBeat,
    StoryCampaignStatus,
} from '../../../shared/lib/story/story-director';
import {
    afterBeatDismissed,
    afterBeatPlayed,
    campaignStatuses,
    runStoryMoment,
} from '../../../shared/lib/story/story-director';
import { isCampaignComplete } from '../../../shared/lib/story/campaign';
// Side-effecting import: registers the campaigns that ship with the game.
import '../../../shared/lib/story/campaigns';
import { CrashReportService } from '../crash-report/crash-report.service';
import { MapPreviewStateService } from '../map-preview/map-preview-state.service';
import { StoryDevStateService } from '../story-dev/story-dev-state.service';

/** What a moment answered with — the beat to play and what the town may hint. */
export interface StoryMomentAnswer {
    due: DueStoryBeat | null;
    nudgeKeys: readonly string[];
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
            const campaigns = storyCampaigns();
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
    async played(due: DueStoryBeat, owned: () => boolean = () => true): Promise<void> {
        if (!owned()) return;
        await this.storyState.markBeat(due.beat.id, owned);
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
        await this.storyState.stampCampaignMilestones(snapshot, storyCampaigns(), undefined, owned);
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
        const campaigns = storyCampaigns();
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
        const campaign = storyCampaigns().find(entry => entry.id === campaignId);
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
    private async snapshot(): Promise<GateSnapshot> {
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

        return {
            beats,
            choices,
            clearedCounts,
            rankTier: rankForRp(profile.rankPoints).tier,
            tokens: {},
            keys: new Set(),
            regions: new Set(),
        };
    }
}

export type { StoryCampaign, StoryCampaignStatus, DueStoryBeat };
