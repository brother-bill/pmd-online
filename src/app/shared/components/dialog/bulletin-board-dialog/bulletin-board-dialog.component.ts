import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { generateDailyBoard } from '@singularity/pmd-contracts';
import type { Mission } from '@singularity/pmd-contracts';
import { getDungeonById } from '../../../config/dungeon-registry';
import { getItemDef } from '../../../config/item-registry';
import { SaveService } from '../../../../core/services/save/save.service';
import type { PmdMissionDoc, PmdRunState } from '../../../../core/services/database/database.service';
import { PIT_ID, PIT_NAME } from '../../../config/pit-config';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { StoryTextDialogComponent } from '../story-text-dialog/story-text-dialog.component';
import type { StoryTextData } from '../story-text-dialog/story-text-dialog.component';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { ItemGrantService } from '../../../../core/services/grant/item-grant.service';
import {
    availableStoryQuests,
    getStoryQuest,
    storyQuestToMission,
} from '../../../config/story-quests';
import { availableNotices, noticeSeenFlag } from '../../../config/board-notices';
import { BOARD } from '../../../config/balance.config';
import type { StoryQuestDef } from '../../../config/story-quests';
import { rankForRp } from '../../../lib/dungeon/progression';
import { DatabaseService } from '../../../../core/services/database/database.service';
import {
    RESCUE_REWARD_RP,
    RescueService,
    rescueJobToMission,
} from '../../../../core/services/rescue/rescue.service';
import type { RescueJob } from '../../../../core/services/rescue/rescue.service';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { StoryStateService } from '../../../../core/services/story/story-state.service';
import { ProgressService } from '../../../../core/services/progress/progress.service';
import { TranslationService } from '@singularity/ngx-utils';
import { AppEvents, EventBus } from '../../../events';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';

/**
 * Bulletin board (doc 08 §2). The daily tab renders the seeded shared
 * board (same rotation for every player); accepting missions and rescue
 * jobs arrive with M6/M8.
 */
@Component({
    selector: 'app-bulletin-board-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame label="Bulletin board" scroll="child">
            <h2 class="title" pmdDialogHeader>Bulletin Board</h2>
            <div class="tabs" role="tablist" pmdDialogHeader>
                @for (t of tabs; track t.key) {
                <button
                    type="button"
                    role="tab"
                    class="tab"
                    [attr.aria-selected]="tab() === t.key"
                    [class.active]="tab() === t.key"
                    (click)="tab.set(t.key)">
                    {{ t.label }}
                </button>
                }
            </div>
            <!-- Fixed-height panel: switching tabs must not resize the frame -->
            <div class="tab-panel">
            @if (tab() === 'daily') {
            <!-- Trade Post opening notice (doc 24 §5): the town learns about
                 the counter from the board, and regulation 7-C is stated where
                 everyone reads it. -->
            <div class="post-notice" role="note">
                <span class="pin" aria-hidden="true">📮</span>
                <span class="note-body">{{ postNotice }}</span>
            </div>
            @if (wrongnessNote(); as note) {
            <div class="wrongness-note" role="note">
                <span class="pin" aria-hidden="true">📌</span>
                <span class="note-body">{{ note }}</span>
            </div>
            }
            <!-- Generic notices (doc 13 §7 / doc 14 P1 #5): pinned text,
                 never an acceptable mission — town-feature announcements
                 ride here (board-notices.ts). -->
            @for (note of boardNotices(); track note.id) {
            <div class="wrongness-note" role="note">
                <span class="pin" aria-hidden="true">📌</span>
                <span class="note-body">{{ note.text }}</span>
            </div>
            }
            <ul class="missions">
                @for (mission of missions(); track mission.id) {
                <li class="mission">
                    <span class="mission-title">
                        {{ missionTitle(mission) }}
                    </span>
                    <span class="mission-detail">
                        {{ dungeonName(mission.dungeonId) }} · B{{ mission.targetFloor }}F ·
                        {{ '★'.repeat(mission.difficulty) }} · {{ mission.reward.money }}P +
                        {{ mission.reward.rp }} RP
                        <!-- The item a notice pays is rolled per notice
                             (board-rewards.ts) — it is half of what makes one
                             row worth taking over another, so it is ON the row. -->
                        @if (mission.reward.item) {
                        <span class="bonus">+ 🎁 {{ itemLabel(mission.reward.item) }}</span>
                        }
                    </span>
                    <span class="mission-actions">
                        @if (acceptedIds().has(mission.id)) {
                        <span class="taken">Accepted</span>
                        } @else {
                        <button
                            type="button"
                            class="pmd-button action"
                            [attr.aria-label]="'Accept mission ' + missionTitle(mission)"
                            (click)="accept(mission)">
                            Accept
                        </button>
                        }
                    </span>
                </li>
                }
            </ul>
            } @else if (tab() === 'story') {
            <ul class="missions">
                @for (quest of storyQuests(); track quest.id) {
                <li class="mission">
                    <span class="mission-title">📜 {{ quest.title }}</span>
                    <span class="mission-detail">
                        {{ dungeonName(quest.mission.dungeonId) }} · B{{ quest.mission.targetFloor }}F ·
                        {{ quest.reward.money }}P + {{ quest.reward.rp }} RP
                        @if (quest.reward.item) {
                        <span class="bonus">+ 🎁 {{ itemLabel(quest.reward.item) }}</span>
                        }
                    </span>
                    <span class="mission-actions">
                        <button
                            type="button"
                            class="pmd-button action"
                            [attr.aria-label]="'Accept quest ' + quest.title"
                            (click)="acceptStory(quest)">
                            Accept
                        </button>
                    </span>
                </li>
                } @empty {
                <li class="mission">
                    No story leads right now — clear more dungeons and check back.
                </li>
                }
            </ul>
            } @else if (tab() === 'accepted') {
            <ul class="missions">
                @for (doc of accepted(); track doc.id) { @let mission = asMission(doc);
                <li class="mission">
                    <span class="mission-title">{{ missionTitle(mission) }}</span>
                    <span class="mission-detail">
                        {{ dungeonName(mission.dungeonId) }} · B{{ mission.targetFloor }}F ·
                        {{ mission.reward.money }}P + {{ mission.reward.rp }} RP
                        @if (mission.reward.item) {
                        <span class="bonus">+ 🎁 {{ itemLabel(mission.reward.item) }}</span>
                        }
                        @if (mission.reward.bonusItem) {
                        <span class="bonus">+ 🎁 {{ itemLabel(mission.reward.bonusItem) }}</span>
                        }
                    </span>
                    <span class="mission-actions">
                        @if (doc.status === 'completed') {
                        <button
                            type="button"
                            class="pmd-button action claim"
                            [attr.aria-label]="'Claim reward for ' + missionTitle(mission)"
                            (click)="claim(doc)">
                            Claim
                        </button>
                        } @else {
                        <button
                            type="button"
                            class="pmd-button action"
                            [attr.aria-label]="'Abandon ' + missionTitle(mission)"
                            (click)="abandon(doc)">
                            Abandon
                        </button>
                        }
                    </span>
                </li>
                } @empty {
                <li class="mission">You haven't accepted any missions.</li>
                }
            </ul>
            } @else if (tab() === 'expeditions') {
            <ul class="missions">
                @for (state of runStates(); track state.id) {
                <li class="mission">
                    <span class="mission-title">
                        {{ state.status === 'awaiting-rescue' ? '🆘' : '⛺' }}
                        {{ expeditionName(state) }}
                    </span>
                    <span class="mission-detail">
                        B{{ state.floorNumber }}F · Belly {{ state.belly }} ·
                        {{ state.money ?? 0 }}P carried ·
                        {{ state.status === 'awaiting-rescue' ? 'awaiting rescue' : 'resting (parked)' }}
                    </span>
                    <span class="mission-actions">
                        <button
                            type="button"
                            class="pmd-button action"
                            [attr.aria-label]="'Review expedition in ' + expeditionName(state)"
                            (click)="reviewExpeditions()">
                            Resume / review
                        </button>
                    </span>
                </li>
                } @empty {
                <li class="mission">No expeditions in progress.</li>
                }
            </ul>
            } @else { @if (!signedIn()) {
            <p class="empty">Sign in from the main menu to see live rescue jobs.</p>
            } @else {
            <ul class="missions">
                @for (job of rescueJobs(); track job.id) {
                <li class="mission">
                    <span class="mission-title">
                        🆘 {{ job.teamName }} ({{ job.leaderSpecies }})
                    </span>
                    <span class="mission-detail">
                        Fell in {{ dungeonName(job.dungeonId) }} · B{{ job.floor }}F · same-seed
                        run · {{ rescueRp }} RP
                        @if (job.rewardItemId) {
                        <span class="bonus">+ 🎁 {{ itemLabel(job.rewardItemId) }}</span>
                        }
                    </span>
                    <span class="mission-actions">
                        <button
                            type="button"
                            class="pmd-button action"
                            [attr.aria-label]="'Claim rescue for ' + job.teamName"
                            (click)="claimRescue(job)">
                            Claim
                        </button>
                    </span>
                </li>
                } @empty {
                <li class="mission">
                    No open rescue jobs right now — fallen teams will appear here.
                </li>
                }
            </ul>
            } }
            </div>
            @if (notice()) {
            <p class="notice" role="status">{{ notice() }}</p>
            }
            <button type="button" class="pmd-button action close" pmdDialogFooter (click)="dialogRef.close()">
                Close
            </button>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 420px;
            }

            .title {
                margin: 0 0 8px;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .tabs {
                display: flex;
                gap: 4px;
                margin-bottom: 8px;
            }

            .tab {
                flex: 1;
                background: rgba(255, 255, 255, 0.08);
                border: 1px solid rgba(255, 255, 255, 0.3);
                border-radius: 4px 4px 0 0;
                color: inherit;
                font: inherit;
                font-size: calc(12px * var(--ui-font-scale, 1));
                padding: 4px;
                cursor: pointer;
            }

            .tab.active {
                background: rgba(255, 255, 255, 0.25);
            }

            /* Constant frame across tabs (short lists leave empty space
               instead of shrinking the dialog); long lists scroll inside.
               The panel is the scroll owner (scroll="child" on the frame);
               min-height 0 lets it shrink — still scrolling — when the
               frame is viewport-clamped, instead of overflowing the body. */
            .tab-panel {
                height: calc(50dvh * var(--ui-dialog-zoom-inv, 0.3333));
                min-height: 0;
                overflow-y: auto;
            }

            /* Trade Post notice: a pinned card, same paper family as the
               wrongness note but cooler — it is ordinary town business. */
            .post-notice {
                display: flex;
                gap: 8px;
                align-items: flex-start;
                background: rgba(255, 255, 255, 0.1);
                border: 1px solid rgba(255, 255, 255, 0.3);
                border-radius: 4px;
                padding: 6px 8px;
                margin-bottom: 8px;
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1.45;
            }

            /* A1-8 wrongness posting: a pinned paper note, visibly NOT a
               mission row (no accept button, warmer paper tone) */
            .wrongness-note {
                display: flex;
                gap: 8px;
                align-items: flex-start;
                background: #f3e7c8;
                color: #4a3b22;
                border: 2px solid #c9b280;
                border-radius: 4px;
                padding: 8px 10px;
                margin-bottom: 10px;
                font-size: 12px;
                line-height: 1.45;
                white-space: pre-line;
            }

            .missions {
                list-style: none;
                margin: 0;
                padding: 0;
            }

            .mission {
                display: flex;
                flex-direction: column;
                background: rgba(255, 255, 255, 0.07);
                border: 1px solid rgba(255, 255, 255, 0.2);
                border-radius: 4px;
                padding: 6px 8px;
                margin-bottom: 4px;
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .mission-detail {
                font-size: calc(10px * var(--ui-font-scale, 1));
                color: #80d8ff;
            }

            .bonus {
                color: var(--pmd-gold-bright);
            }

            .mission-actions {
                margin-top: 4px;
                display: flex;
                gap: 6px;
                align-items: center;
            }

            .taken {
                font-size: calc(10px * var(--ui-font-scale, 1));
                color: #a5d6a7;
            }

            .action {
                font-size: calc(10px * var(--ui-font-scale, 1));
                padding: 2px 10px;
                align-self: flex-start;
            }

            .action.claim {
                border-color: var(--pmd-gold-bright);
                color: var(--pmd-gold-bright);
            }

            .notice {
                margin: 8px 0 0;
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: #80d8ff;
            }

            .empty {
                min-height: 80px;
                margin: 0;
                font-size: calc(13px * var(--ui-font-scale, 1));
                opacity: 0.75;
                line-height: 1.5;
            }

            .action.close {
                margin-top: 10px;
                align-self: flex-end;
                font: inherit;
                padding: 4px 14px;
            }
        `,
    ],
})
export class BulletinBoardDialogComponent {
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    private readonly save = inject(SaveService);
    private readonly dialogService = inject(DialogService);
    private readonly sync = inject(SyncService);
    private readonly grants = inject(ItemGrantService);
    /** Mission ids being turned in right now — the double-press guard. */
    private readonly claiming = new Set<string>();
    protected readonly tabs = [
        { key: 'daily' as const, label: 'Daily' },
        { key: 'story' as const, label: 'Story' },
        { key: 'rescue' as const, label: 'Rescues' },
        { key: 'accepted' as const, label: 'Accepted' },
        { key: 'expeditions' as const, label: 'Expeditions' },
    ];
    protected readonly tab = signal<
        'daily' | 'story' | 'rescue' | 'accepted' | 'expeditions'
    >('daily');

    /** Parked/frozen runs (doc 05 §4) — visible again after hub entry. */
    protected readonly runStates = signal<PmdRunState[]>([]);
    /** Same seeded board the server generates (doc 05 §2 offline fallback). */
    protected readonly missions = signal<Mission[]>(
        generateDailyBoard(new Date().toISOString().slice(0, 10)),
    );

    protected readonly accepted = signal<PmdMissionDoc[]>([]);
    protected readonly acceptedIds = signal<ReadonlySet<string>>(new Set());
    protected readonly notice = signal('');

    protected readonly storyQuests = signal<StoryQuestDef[]>([]);
    private readonly db = inject(DatabaseService);
    private readonly rescueService = inject(RescueService);
    private readonly auth = inject(PmdAuthService);

    protected readonly rescueRp = RESCUE_REWARD_RP;
    protected readonly signedIn = this.auth.isSignedIn;
    protected readonly rescueJobs = signal<RescueJob[]>([]);

    /** Display name for the SOS thank-you item on rescue rows. */
    protected itemLabel(itemId: string): string {
        return getItemDef(itemId)?.name ?? itemId;
    }

    private readonly storyState = inject(StoryStateService);
    private readonly progress = inject(ProgressService);
    private readonly trans = inject(TranslationService);

    /** A1-8 wrongness posting text (null = no note this open). */
    protected readonly wrongnessNote = signal<string | null>(null);

    /** Standing Trade Post notice (doc 24 §5) — keyed, unlike the legacy rows. */
    protected readonly postNotice = String(
        this.trans.instant('story.square.post.board-notice'),
    );
    /** Generic board notices this visit (board-notices.ts), resolved. */
    protected readonly boardNotices = signal<{ id: string; text: string }[]>([]);

    constructor() {
        void this.refresh();
        void this.loadRescues();
        void this.initWrongness();
        void this.initNotices();
        void this.db.listRunStates().then(states => this.runStates.set(states));
    }

    /**
     * Generic notices (doc 13 §7's notice kind as data): filtered against
     * beats / rank / seen-flags; a `once` notice records its display the
     * same way the wrongness posting does — shown means seen.
     */
    private async initNotices(): Promise<void> {
        const profile = await this.save.getProfile();
        const stripSpine = (key: string) =>
            key.startsWith('spine.') ? key.slice('spine.'.length) : key;
        const beats = new Set(
            Object.entries(profile.story?.beats ?? {})
                .filter(([, done]) => done === true)
                .map(([key]) => stripSpine(key)),
        );
        const seen = new Set(
            Object.keys(profile.storyFlags)
                .filter(f => profile.storyFlags[f] === true && f.startsWith('board-notice-'))
                .map(f => f.slice('board-notice-'.length)),
        );
        const active = availableNotices({
            beats,
            rankTier: rankForRp(profile.rankPoints).tier,
            seen,
        });
        this.boardNotices.set(
            active.map(n => ({
                id: n.id,
                text: this.trans.instant(`${n.keyBase}.notice`),
            })),
        );
        for (const notice of active.filter(n => n.once)) {
            await this.save.setStoryFlag(noticeSeenFlag(notice.id));
        }
    }

    protected expeditionName(state: PmdRunState): string {
        return state.dungeonId === PIT_ID
            ? PIT_NAME
            : (getDungeonById(state.dungeonId)?.displayName ?? state.dungeonId);
    }

    /** Close the board and reopen the frozen-run review (hub listens). */
    protected reviewExpeditions(): void {
        this.dialogRef.close();
        EventBus.emit(AppEvents.OPEN_EXPEDITION_REVIEW, {});
    }

    /**
     * A1-8 (doc 15): the board learns to lie. After dungeon 6 unlocks, one
     * board visit shows an escort-home request; the NEXT visit shows its
     * cancellation ("the road isn't anywhere anymore"); then it's gone,
     * unfulfilled — the request is a NOTE, never an acceptable mission.
     * `act1.wrongness-1` records that the cancellation was DISPLAYED (the
     * payoff needs the chance to have seen it, not proof it was read).
     */
    private async initWrongness(): Promise<void> {
        if (this.progress.highestUnlockedIndex() < 6) return;
        if (await this.storyState.hasBeat('act1.wrongness-1')) return;
        if (await this.storyState.hasBeat('act1.wrongness-posted')) {
            this.wrongnessNote.set(this.trans.instant('story.act1.wrongness1.cancel'));
            await this.storyState.markBeat('act1.wrongness-1');
        } else {
            this.wrongnessNote.set(this.trans.instant('story.act1.wrongness1.post'));
            await this.storyState.markBeat('act1.wrongness-posted');
        }
    }

    /**
     * Open jobs, filtered to dungeons I've unlocked (doc 05 §4 rule 2) and
     * excluding my own SOS posts — someone ELSE has to rescue your team.
     * The server also filters and rejects self-claims; this keeps them off
     * the list even against an older API.
     */
    private async loadRescues(): Promise<void> {
        if (!this.auth.isSignedIn()) return;
        const [jobs, mine, progress] = await Promise.all([
            this.rescueService.listOpen(),
            this.rescueService.listMine(),
            this.db.getProgress(),
        ]);
        const myJobIds = new Set(mine.map(j => j.id));
        this.rescueJobs.set(
            jobs.filter(
                j => !myJobIds.has(j.id) && j.dungeonIndex <= progress.highestUnlockedIndex,
            ),
        );
    }

    /** One shared notice for every job type blocked by a parked expedition. */
    private static readonly EXPEDITION_NOTICE =
        'You have a pending expedition — finish or abandon it before taking new jobs.';

    /** …and one for the mission cap, which `acceptMission` enforces. */
    private static readonly FULL_NOTICE =
        `You already carry ${BOARD.maxAcceptedMissions} missions — finish or abandon one first.`;

    /** Claim locks the job server-side, then rides the mission runtime. */
    protected async claimRescue(job: RescueJob): Promise<void> {
        // Check capacity/expedition BEFORE locking the job for everyone else
        if ((await this.db.listRunStates()).length > 0) {
            this.notice.set(BulletinBoardDialogComponent.EXPEDITION_NOTICE);
            return;
        }
        const active = (await this.save.getMissions()).filter(m => m.status !== 'claimed');
        if (active.length >= BOARD.maxAcceptedMissions) {
            this.notice.set(BulletinBoardDialogComponent.FULL_NOTICE);
            return;
        }
        const claimed = await this.rescueService.claim(job.id);
        if (!claimed) {
            this.notice.set('Could not claim — someone may have beaten you to it.');
            await this.loadRescues();
            return;
        }
        const result = await this.save.acceptMission(rescueJobToMission(claimed));
        if (result === 'full' || result === 'expedition') {
            this.notice.set(
                result === 'expedition'
                    ? BulletinBoardDialogComponent.EXPEDITION_NOTICE
                    : BulletinBoardDialogComponent.FULL_NOTICE,
            );
            return;
        }
        this.notice.set(
            `Rescue claimed! Enter ${this.dungeonName(job.dungeonId)} — the floors will match theirs exactly.`,
        );
        await Promise.all([this.refresh(), this.loadRescues()]);
    }

    protected asMission(doc: PmdMissionDoc): Mission {
        return doc.missionJson as unknown as Mission;
    }

    /** Accept a story quest: intro dialogue, then the shared mission runtime. */
    protected async acceptStory(quest: StoryQuestDef): Promise<void> {
        const result = await this.save.acceptMission(storyQuestToMission(quest));
        if (result === 'expedition') {
            this.notice.set(BulletinBoardDialogComponent.EXPEDITION_NOTICE);
            return;
        }
        if (result === 'full') {
            this.notice.set(BulletinBoardDialogComponent.FULL_NOTICE);
            return;
        }
        this.notice.set(`Quest accepted: ${quest.title}`);
        this.dialogService.open<StoryTextDialogComponent, StoryTextData>(StoryTextDialogComponent, {
            data: { lines: quest.intro },
        });
        await this.refresh();
    }

    protected async accept(mission: Mission): Promise<void> {
        const result = await this.save.acceptMission(mission);
        this.notice.set(
            result === 'accepted'
                ? 'Mission accepted! Objectives appear on the target floor.'
                : result === 'expedition'
                  ? BulletinBoardDialogComponent.EXPEDITION_NOTICE
                  : result === 'full'
                    ? BulletinBoardDialogComponent.FULL_NOTICE
                    : 'Already accepted.',
        );
        await this.refresh();
    }

    protected async abandon(doc: PmdMissionDoc): Promise<void> {
        await this.save.abandonMission(doc.id);
        this.notice.set('Mission abandoned.');
        await this.refresh();
    }

    /** Turn-in (doc 04): rewards + RP; rank-ups celebrate right here. */
    protected async claim(doc: PmdMissionDoc): Promise<void> {
        if (doc.status !== 'completed') return;
        // `doc` is a snapshot off the accepted() signal and never updates, so
        // the status check above is no guard at all against a double press —
        // both clicks read 'completed' from the same stale object. This one
        // is (2026-09-12): the reward item is protected by its grant id, but
        // the money and the RP are not, and the owner has been explicit that
        // spamming confirm must not pay twice.
        if (this.claiming.has(doc.id)) return;
        this.claiming.add(doc.id);
        try {
            await this.settleClaim(doc);
        } finally {
            this.claiming.delete(doc.id);
        }
    }

    /** One mission turn-in, start to finish. Re-entered only via `claim`. */
    private async settleClaim(doc: PmdMissionDoc): Promise<void> {
        const mission = this.asMission(doc);
        // Reward items are OWED before the mission is marked claimed
        // (2026-09-12). The status flip is the pay-once bound, so a reload
        // between it and the credit used to lose the reward outright with
        // the ledger insisting it had been paid; a queued grant survives
        // that reload, and the deterministic id makes a second press a
        // no-op rather than a second prize.
        if (mission.reward.item) {
            await this.grants.grant({
                id: `mission:${doc.id}:reward`,
                itemId: mission.reward.item,
                source: 'mission',
            });
        }
        // Rescue thank-you (2026-07-21): the item the fallen player attached
        if (mission.reward.bonusItem) {
            await this.grants.grant({
                id: `mission:${doc.id}:bonus`,
                itemId: mission.reward.bonusItem,
                source: 'bonus',
            });
        }
        await this.save.setMissionStatus(doc.id, 'claimed');
        await this.save.earnMoney(mission.reward.money);
        const { crossed } = await this.save.awardRp(mission.reward.rp);
        const itemNames = [mission.reward.item, mission.reward.bonusItem]
            .filter((id): id is string => !!id)
            .map(id => getItemDef(id)?.name ?? id);
        this.notice.set(
            `Claimed ${mission.reward.money}P + ${mission.reward.rp} RP` +
                (itemNames.length ? ` + ${itemNames.join(' + ')}` : '') +
                '!',
        );
        // Server-side idempotent completion record (RP audit, doc 05 §2);
        // plus a hub checkpoint for the save snapshot
        void this.sync.completeBoardMission(doc.boardDate, doc.id);
        this.sync.markDirty();

        // Make-room step BEFORE the outro (owner, 2026-09-12): the case he
        // hit is a reward handed over inside a cutscene he could not skip,
        // so the "discard or leave it" panel has to come first. Anything
        // that fitted was already placed silently and this is a no-op; a
        // grant the player leaves undecided stays owed for the hub drain,
        // so the outro below plays either way.
        await this.grants.drain({ interactive: true });

        // Story quests write their flags and play the outro (doc 05 §3)
        if (mission.kind === 'story') {
            const quest = getStoryQuest(mission.id.replace(/^story-/, ''));
            if (quest) {
                // Read inside the lock: the RP award above and the notice
                // flags written on board open are profile writes too, and a
                // spread of a stale flag map would undo them.
                await this.save.mutateProfile(current => {
                    const storyFlags = { ...current.storyFlags };
                    for (const flag of quest.setsFlags) storyFlags[flag] = true;
                    return { patch: { storyFlags }, result: null };
                });
                this.dialogService.open<StoryTextDialogComponent, StoryTextData>(
                    StoryTextDialogComponent,
                    { data: { lines: quest.outro } },
                );
            }
        }
        await this.refresh();

        for (const tier of crossed) {
            this.dialogService.open<StoryTextDialogComponent, StoryTextData>(
                StoryTextDialogComponent,
                {
                    data: {
                        lines: [
                            'Congratulations! Your team ranked up!',
                            `${tier.badge} You are now a ${tier.name} Rank rescue team!`,
                            tier.rewardMoney > 0
                                ? `Tier reward: ${tier.rewardMoney} Poké! Bag expanded to ${tier.bagSlots} slots.`
                                : `Bag expanded to ${tier.bagSlots} slots.`,
                        ],
                    },
                },
            );
        }
    }

    private async refresh(): Promise<void> {
        const missions = await this.save.getMissions();
        this.accepted.set(missions.filter(m => m.status !== 'claimed'));
        this.acceptedIds.set(new Set(missions.map(m => m.id)));

        // Story availability: prereqs from cleared dungeons, rank, and flags
        const [profile, progress] = await Promise.all([
            this.save.getProfile(),
            this.db.getProgress(),
        ]);
        const storyIds = (prefixStatus: (m: PmdMissionDoc) => boolean) =>
            missions
                .filter(m => m.id.startsWith('story-') && prefixStatus(m))
                .map(m => m.id.replace(/^story-/, ''));
        this.storyQuests.set(
            availableStoryQuests({
                clearedIds: progress.clearedIds,
                rankTier: rankForRp(profile.rankPoints).tier,
                storyFlags: profile.storyFlags,
                claimedQuestIds: storyIds(m => m.status === 'claimed'),
                acceptedQuestIds: storyIds(m => m.status !== 'claimed'),
            }),
        );
    }

    protected dungeonName(id: string): string {
        return getDungeonById(id)?.displayName ?? id;
    }

    protected missionTitle(mission: Mission): string {
        switch (mission.type) {
            case 'rescue':
                return `${mission.client}: "Please rescue ${mission.target}!"`;
            case 'defeat-outlaw':
                return `WANTED: ${mission.target}`;
            case 'find-item':
                return `${mission.client}: "Find my ${mission.target}!"`;
            case 'deliver-item':
                return `${mission.client}: "Deliver a ${mission.target}!"`;
            case 'escort':
                return `${mission.client}: "Escort me, please!"`;
        }
    }
}
