import { localizeMissionClient } from '../../../../dungeon/lib/rescue-code/rescue-code-client';
import { missionTitle } from '../../../lib/missions/mission-title';
import { eggReceiptLine, turnInCreditLine } from '../../../lib/missions/turn-in-lines';
import { boardDust } from '../../../lib/missions/board-dust';
import { boardRecruit } from '../../../lib/missions/board-recruit';
import {
    afterRenderEffect,
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    DOCUMENT,
    EnvironmentInjector,
    effect,
    computed,
    inject,
    signal,
    viewChild,
} from '@angular/core';
import type { DialogRef } from '@angular/cdk/dialog';
import { firstValueFrom } from 'rxjs';
import type { Subscription } from 'rxjs';
import type { EffectRef } from '@angular/core';
import { SceneService } from '../../../../../core/services/scene/scene.service';
import { boardEgg } from '@singularity/pmd-contracts';
import type { Mission, PmdMissionClaim } from '@singularity/pmd-contracts';
import { dungeonNameById, getDungeonById, missionFloorFor } from '../../../../../shared/config/dungeon-registry';
import { ItemIconComponent } from '../../../../../shared/components/item-icon/item-icon.component';
import { hasItemIcon } from '../../../../../shared/lib/items/item-icon';
import { itemNameText } from '../../../../../shared/lib/items/item-name';
import { portraitCoatKey, portraitCoatOf } from '../../../../../shared/lib/portraits/portrait-face';
import { spriteVariantFor } from '../../../../../shared/lib/sprites/sprite-variant';
import { documentLocale } from '../../../../../shared/lib/util/intl-locale';
import { within } from '../../../../../shared/lib/util/within';
import { boardTreasure } from '../../../../../shared/lib/items/board-treasure';
import type { NewEgg } from '../../../../../shared/lib/records/egg-records';
import { noticeEgg } from '../../../lib/eggs/board-egg';
import { EggService, type EggReceipt } from '../../../services/egg.service';
import { DungeonSpawnTablesService } from '../../../../dungeon/services/dungeon-spawn-tables.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import { TEAM_AWAITING_RESCUE_KEY, parkedRunBlocksJob, teamAwaitingRescue } from '../../../../../core/services/save/parked-job';
import type { PmdMissionDoc, PmdRosterEntry, PmdRunState } from '../../../../../core/services/database/database.service';
import { PIT_ID, pitName } from '../../../../../shared/config/pit-config';
import { getRegion } from '../../../../../shared/config/regions/regions.config';
import { scopeToRegion } from './region-board-scope';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { StoryTextDialogComponent } from '../../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryTextData, StoryTextResult, StoryLine } from '../../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { ItemGrantService } from '../../../../../core/services/grant/item-grant.service';
import { ServerClock } from '../../../../../core/services/clock/server-clock.service';
import {
    availableStoryQuests,
    getStoryQuest,
    storyQuestBoard,
    storyBeatIds,
    tutorialSettled,
} from '../../../../story/config/story-quests';
import { dungeonsInReach } from '../../../../story/lib/notice-reach';
import { availableNotices, noticeSeenFlag, type NoticeAction } from '../../../config/board-notices';
import { BOARD_BEAT_SCENES, BOARD_NOTICE_ROWS, type BoardBeatScene } from '../../../lib/board-notice/board-beat-scenes';
import type { DueStoryBeat } from '../../../../story/lib/story-director';
import { BALANCE, BOARD } from '../../../../../shared/config/balance.config';
import type { StoryQuestDef } from '../../../../story/config/story-quests';
import { rankForRp } from '../../../../dungeon/lib/progression';
import { DatabaseService } from '../../../../../core/services/database/database.service';
import {
    RescueService,
    rescueJobToMission,
    rescueJobIdFrom,
    rescueMissionAsPaid,
    rescueOfferPaid,
    rescuePointsWithheld,
    rescueRewardLeft,
    rescueRewardRp,
    rescueTargetFloor,
} from '../../../../dungeon/services/rescue.service';
import type { RescueClaimResult, RescueCompletionResult, RescueJob } from '../../../../dungeon/services/rescue.service';
import { rescueFromGuildmate, rescueRewardClaimed, rescuersOnTheWay, rescueSosTimeLeft, sortRescueJobs } from '../../../../dungeon/services/rescue-board-order';
import { GuildRollService } from '../../../services/guild-roll/guild-roll.service';
import { GuildEmblemComponent } from '../../guild-emblem/guild-emblem.component';
import { offerRescueReclaim } from '../../../../dungeon/services/rescue-reclaim';
import { RescueConfirmService } from '../../../../dungeon/services/rescue-confirm.service';
import { BoardRecruitOfferService } from '../../../services/mission-turn-in/board-recruit-offer.service';
import { MissionPayoutService } from '../../../services/mission-turn-in/mission-payout.service';
import { MissionTurnInService, rescueLimitLine } from '../../../services/mission-turn-in/mission-turn-in.service';
import type { ConfirmedRescue, TurnInPaid } from '../../../services/mission-turn-in/mission-turn-in.service';
import { rescueShortTime, hasLiveRescueDeadline } from '../../../../dungeon/services/rescue-claim-time';
import { posterClaimText, rescuerClaimText, withdrawSosText } from '../../../../dungeon/services/rescue-claim-text';
import { RescueCodeDialogComponent } from '../../../../dungeon/ui/dialog/rescue-code-dialog/rescue-code-dialog.component';
import type {
    RescueCodeDialogData,
    RescueCodeDialogResult,
} from '../../../../dungeon/ui/dialog/rescue-code-dialog/rescue-code-dialog.component';
import { PmdAuthService } from '../../../../../core/services/auth/pmd-auth.service';
import { StoryStateService } from '../../../../story/services/story-state.service';
import { StoryDirectorService } from '../../../../story/services/story-director.service';
import { ProgressService } from '../../../../../core/services/progress/progress.service';
import { PartyGoodsService } from '../../../../../core/services/party-goods/party-goods.service';
import { TownRecordsService } from '../../../../../core/services/town-ledger/town-records.service';
import { withoutEarlierFloors, type PmdSeededRecord } from '../../../../../shared/lib/records/seeded-records';
import { SeededReleaseStore } from '../../../../dungeon/services/seeded-release.store';
import { SPECIALS_OPEN_AFTER } from '../../../../dungeon/ui/dialog/dungeon-select-dialog/gate-rows';
import { SEEDED_BUILD_GENERATOR, seededStatusLine } from '../../../../dungeon/lib/seeded-entry';
import { ProgressionService } from '../../../../story/services/progression.service';
import { StoryQuestService } from '../../../../story/services/story-quest.service';
import { TranslationService } from '@singularity/ngx-utils';
import { AppEvents, EventBus } from '../../../../../shared/events';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdTabStripComponent } from '../../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import { PmdCursorListDirective } from '../../../../../shared/components/cursor-list/pmd-cursor-list.directive';
import { PmdCursorRailComponent } from '../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdCursorRowDirective } from '../../../../../shared/components/cursor-list/pmd-cursor-row.directive';
import { AutoScrollOverflowDirective } from '../../../../../shared/directives/auto-scroll-overflow.directive';
import { missionBoardView } from '../../../../../shared/lib/mission-ledger/mission-status';
import { countActiveRescues, holdsJobPlace, isPlayerRescueMissionId } from '../../../../../shared/lib/mission-ledger/rescue-mission-ids';
import { claimRewardScene } from '../../../../dungeon/lib/missions/claim-reward-scene';
import { RewardSceneService } from '../../../../story/services/reward-scene.service';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { LibDisclosureDirective, LibGameButtonDirective } from '@singularity/ngx-ui';
import { NgTemplateOutlet } from '@angular/common';
import { PmdPointerMediaService } from '../../../../../shared/components/hover-detail/pmd-pointer-media.service';
import { PmdDialogScrollDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { PmdScrollShellComponent } from '../../../../../shared/components/scrollbar/pmd-scroll-shell.component';
import { BULLETIN_BOARD_DIALOG, type QuestBoardId } from '../../../../../core/dialogs/bulletin-board.dialog';
import { injectDialogData, injectDialogRef } from '../../../../../core/services/dialog/dialog-key';
import { ONLINE_FEATURES } from '../../../../../shared/lib/http/online-features';

/**
 * A place's own board's words (doc 71 §15 item 16): its title, the story
 * tab's empty line and the accepted tab's.
 */
const QUEST_BOARD_TEXT: Record<Exclude<QuestBoardId, 'square'>, { title: string; emptyStory: string; emptyAccepted: string }> = {
    lastlight: {
        title: 'story.board.lastlight.title',
        emptyStory: 'story.region.lastlight.board.1',
        emptyAccepted: 'story.board.lastlight.empty-accepted',
    },
};

/** Per-instance ids for the notes region's label. */
let notesLabelSeq = 0;

/** A1-8's two board beats, which the wrongness note plays (`initWrongness`). */
const WRONGNESS_BEATS: ReadonlySet<string> = new Set(['act1.wrongness-posted', 'act1.wrongness-1']);

/** One generic notice as this visit shows it (board-notices.ts), resolved. */
interface BoardNoticeView {
    id: string;
    text: string;
    once: boolean;
    /** Names a pay notice's hint, which describes its button. */
    hintId: string;
    /** The button, when the notice has one and its beat is due with a scene to play. */
    action: (NoticeAction & { label: string }) | null;
}

/** What `handOffBoard` gives the story it hands the board to. */
interface BoardHandoff {
    readonly owns: () => boolean;
    say(lines: (string | StoryLine)[]): Promise<StoryTextResult | null>;
}

/**
 * One posting on the board, whichever tab pinned it up.
 *
 * Five tabs used to render five `<ul>`s of five nearly-identical cards, each
 * with its own action column. One shape for all of them is what lets the
 * board hold ONE cursor list (doc 29 §7b) — and, more importantly, what makes
 * every row the same HEIGHT, which is the precondition a measured window has
 * and the reason §7 filed this dialog as the hard one ("5 tabs,
 * variable-height cards, async content").
 */
interface BoardRow {
    id: string;
    title: string;
    detail: string;
    /** The reward item chips, gold, after the detail line: each names one item and shows its picture. */
    bonus: readonly { itemId: string; text: string }[];
    /**
     * A line about the reward in place of the chip, in the info color: a
     * shared SOS whose reward a first rescue already took says "Reward
     * claimed: rescue points only" here (parent #6019). '' for none.
     */
    rewardNote?: string;
    /** "Your guildmate" on an SOS a member of the player's own guild posted (doc 102 §4 idea 4), before the detail. */
    guildmate?: string;
    /**
     * A daily notice whose "???" is an Egg (doc 91 §3.1) or a rescued
     * Pokémon who asks to join (`board-recruit.ts`): the "???" shown, and
     * the name a screen reader reads in its place ("Mystery reward").
     */
    mystery?: { text: string; name: string };
    /** The row's ONE control. Never empty — see `disabled`. */
    action: string;
    actionAria: string;
    /** Turn-in rows paint their button gold. */
    claim: boolean;
    /**
     * Stated with `aria-disabled`, never `disabled` (doc 29 §3.2): a row
     * that cannot take focus breaks "cursor index n is row n", and a row
     * already accepted is exactly what a planning player wants to read.
     */
    disabled: boolean;
    /** What the press does. Guarded on `disabled` by the handler. */
    run: () => void | Promise<void>;
}

/**
 * Bulletin board (doc 08 §2). The daily tab renders the seeded shared
 * board (same rotation for every player); accepting missions and rescue
 * jobs arrive with M6/M8.
 *
 * ## One windowed list, five tabs (doc 29 §7a / §7b)
 *
 * A posting is a title, a detail line and ONE button, so this is an
 * `appPmdCursorList` rather than an Aria grid. The five tabs share that one
 * list over one row shape, the window is measured (`pageSize="auto"`), an
 * `app-pmd-cursor-rail` says which page it is, and the frame declares
 * `scroll="none"`.
 *
 * Doc 29 §7 flagged this as the migration where §3.5's ceiling hurts most,
 * and it was right about the reason: a window measures ONE row's stride and
 * applies it to all of them, so cards whose height depends on their own
 * contents make the measurement a lie. Two changes fix that rather than
 * paper over it — the action column moved BESIDE the text instead of under
 * it (a row is two stated lines against one button, not three stacked
 * blocks), and every line ellipses instead of wrapping. The pinned notes
 * above the list are prose and stay prose; they sit outside the list.
 *
 * ## Two stacked sections: the notes yield, the list holds (#3392 step 4)
 *
 * The tab panel stacks two sections. The NOTES yield: a floor of one note
 * line, a cap of half the panel, and past that they scroll, as the app's
 * one scroll-region idiom (`appAutoScrollOverflow` on the y axis, marked
 * `appPmdDialogScroll`, in an `app-pmd-scroll-shell`), so the custom bar is
 * a keyboard AND pad stop (`DialogService` scrolls the region it controls)
 * and a reduced-motion player still has a scrollable box. The LIST holds:
 * it takes what the notes leave and never less than one row plus its rail.
 * The CSS hooks are `stacked-section` and `stacked-section--floor`.
 *
 * What was measured first (2026-11-03, the `verify` probe on the e2e
 * build, daily tab with the Trade Post notice, the wrongness cancellation
 * and its talk button, and seven feature notices; 2560x1440 and 844x390):
 *
 * - The shape that landed in #1239 (`libStackedSections` with two
 *   `libStackedSection`s) never laid out here. ngx-ui emits its section
 *   rules under `html.look-retro` (`themes/_retro.scss` → `components()`),
 *   and this page never carries a look class (styles.scss, "The one
 *   game-button text colour"). Only the game-* rules are emitted at root
 *   scope. So both sections computed `min-height: 0px`, neither scrolled,
 *   the notes ran 720px (phone) and 1931px (desktop) down past the frame
 *   body, the `<ul>` was 0px tall, and NO job row was visible at either
 *   size. The directives' JS worked (the measured row variable was set),
 *   which is why the jsdom specs stayed green. The lib section is also a
 *   keyboard stop only: the pad scrolls a region `appPmdDialogScroll`
 *   marks, and nothing else. These hooks stand in until ngx-ui emits that
 *   sheet at root scope and gives its section a pad stop.
 * - Candidate 1, the pre-#1239 notes (`flex: 0 1 auto`,
 *   `overflow: hidden`): yes. Shrinking clipped the wrongness note's
 *   44px talk button out of reach, and the last note's clipped margin
 *   left the notes abutting the rows. The notes scroll now, focusing the
 *   button scrolls it into view, and the panel's `gap` spaces the
 *   sections, not a note's margin.
 * - Candidate 2, `pageSize="auto"` measuring before the notices resolve:
 *   no. The cursor list's ResizeObserver watches the `<ul>` itself, and
 *   the `<ul>` is `flex: 1 1 0`, so when the notices arrive and the
 *   section shrinks, the window re-measures down (to 1 row on the phone,
 *   2 on the desktop, here). No change to the measurement.
 * - Candidate 3, the old `min-height: calc(92px * …)` on `.pane`: it was
 *   described as a one-row floor, but one `.mission` stride is 42px and
 *   the rail is 26px, so one row plus rail is 68px. 92px is about two
 *   strides (84px) plus change, and it never counted the rail. The floor
 *   is now one stride on `.window` (the list's own box) and the rail on
 *   top of it, by the pane's `min-height: auto`, so neither number is
 *   restated.
 *
 * The frame still declares `scroll="none"`: the list windows its rows
 * rather than scrolling them (doc 29). The notes are the ONE prose region
 * a windowed dialog may mark `appPmdDialogScroll`, and their overflow comes
 * from the directive's host binding, never a literal in this source, which
 * is what `dialog-scroll-ownership.spec.ts` audits.
 *
 * ## A short screen folds the notes away (hub UI audit 2026-11-06)
 *
 * On an 844x390 phone the notes took their whole half of the panel, the
 * second one was cut mid-line at the cap, and ONE posting showed ("Page 1 /
 * 8"). On a short screen (`UI_SHORT_SCREEN_QUERY`) the notes sit behind
 * ngx-ui's disclosure on a native details element, "📌 Notices (3)", the
 * list takes the panel, and its rows sit a little tighter, so three show
 * down to a 640x360 phone. It starts OPEN when this visit carries
 * something the story counts as shown: the wrongness posting (its beat is
 * "displayed", and its cancellation has a button) or a `once` notice,
 * which this visit marks seen. Open, the notes keep their cap and scroll as
 * they do on a tall screen. The summary carries a tabindex, so the pad's
 * dialog walk stops on it (the Zosma row's "What is Zosma?" does the same),
 * and Enter, Space, a tap or the pad's confirm toggles it. A tall screen, a
 * phone held upright included, is unchanged.
 *
 * There is no footer Close: the frame's header X is the one Close (#3392),
 * and B and Escape still close the board.
 */
@Component({
    selector: 'app-bulletin-board-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        GuildEmblemComponent,
        ItemIconComponent,
        LibGameButtonDirective,
        PmdDialogFrameComponent,
        PmdTabStripComponent,
        PmdCursorListDirective,
        PmdCursorRowDirective,
        PmdCursorRailComponent,
        AutoScrollOverflowDirective,
        PmdDialogScrollDirective,
        PmdScrollShellComponent,
        LibDisclosureDirective,
        NgTemplateOutlet,
    ],
    host: {
        '[class.short]': 'short()',
    },
    template: `
        <app-pmd-dialog-frame [label]="ownTitle ? boardTitle : t('story.board.label')" scroll="none">
            <h2 class="title" pmdDialogHeader>{{ boardTitle }}</h2>
            <app-pmd-tab-strip
                #strip="pmdTabStrip"
                class="tabs"
                pmdDialogHeader
                [tabs]="tabs"
                [selected]="tab()"
                (selectedChange)="switchTab($event)"
                [ariaLabel]="t('story.board.tabs-label')" />
            <!-- One panel per tab, so the strip's aria-controls points at
                 something and a shoulder press can land focus back in the
                 list. A flex COLUMN that takes the body's leftover height
                 (which is what the list measures its window against) and
                 never grows past it, so its two stacked sections give way
                 to their floors instead of pushing the dialog. -->
            <div
                class="tab-panel"
                role="tabpanel"
                [id]="strip.panelId(tab())"
                [attr.aria-labelledby]="strip.tabId(tab())">
            <!-- The pinned notes are PROSE and stay prose: they are not
                 choosable, they wrap, and they sit outside the list so the
                 window never has to measure one of them. They are the
                 section that YIELDS: a floor of one note line, a cap, and
                 past that they scroll, through the app's one scroll region
                 idiom, so the custom bar is the keyboard and pad stop and a
                 reduced-motion player can still scroll them. -->
            @if (tab() === 'daily') {
            @if (short()) {
            <!-- A short screen: the notes behind one summary line, so the
                 list keeps the panel (see "A short screen folds the notes
                 away"). [open] is the START state only: it changes once, as
                 the visit's notes resolve, and the player's own toggle is
                 never overridden after that. -->
            <details libDisclosure class="notices" [open]="noticesStartOpen()">
                <summary tabindex="0">
                    <span class="pin" aria-hidden="true">📌</span>
                    {{ t('story.board.notices', { count: noticeCount() }) }}
                </summary>
                <ng-container [ngTemplateOutlet]="prose" [ngTemplateOutletContext]="{ $implicit: 'notes' }" />
            </details>
            } @else {
            <ng-container [ngTemplateOutlet]="prose" [ngTemplateOutletContext]="{ $implicit: 'notes' }" />
            }
            }
            <!-- ONE list for all five tabs. A posting is two stated lines and
                 one button, so this is a cursor list and not a grid (doc 29
                 §7a); the rows are uniform by arithmetic, which is what the
                 measured window divides by. This is the section that HOLDS:
                 it takes what the notes leave, and never less than one row
                 (.window's floor) plus its rail. It never scrolls; the list
                 windows instead. -->
            <div class="pane stacked-section stacked-section--floor">
                <div class="window">
                <ul
                    class="missions"
                    [appPmdCursorList]="rows()"
                    pageSize="auto"
                    #list="appPmdCursorList"
                    [ariaLabel]="listLabel()">
                    @for (slot of list.window(); track slot.item.id) { @let row = slot.item;
                    <li class="mission" [appPmdCursorRow]="slot">
                        <!-- A guildmate's SOS (doc 102 §4 idea 4) carries
                             the guild's emblem. It is decoration: the words
                             beside it, and the button's name, say it. -->
                        @if (row.guildmate && guildEmblem(); as emblem) {
                        <app-guild-emblem class="guild-emblem" [emblem]="emblem" />
                        }
                        <span class="lines">
                            <span class="mission-title" appAutoScrollLine>{{ row.title }}</span>
                            <span class="mission-detail" appAutoScrollLine>
                                @if (row.guildmate) {
                                <span class="guildmate">{{ row.guildmate }}</span> ·
                                }
                                {{ row.detail }}
                                <!-- The item a posting pays is rolled per posting
                                     (board-rewards.ts) — it is half of what makes
                                     one row worth taking over another, so it is
                                     ON the row. -->
                                @if (row.bonus.length > 0) {
                                <span class="bonus">@for (chip of row.bonus; track $index) {@if (!$first) {&ngsp;}{{ chip.text }}@if (showsIcon(chip.itemId)) {<app-item-icon class="item-art" [itemId]="chip.itemId" (failed)="iconFailed(chip.itemId)" />}}</span>
                                }
                                <!-- A daily notice's Egg (doc 91 §3.1) is
                                     shown as EoS shows it, "???", and named
                                     in words for a screen reader. -->
                                @if (row.mystery) {
                                <span class="bonus"><span aria-hidden="true">{{ row.mystery.text }}</span><span class="sr-only">{{ row.mystery.name }}</span></span>
                                }
                                <!-- A shared SOS a first rescue already paid
                                     out says so before it is accepted: no
                                     item, the rescue points only. -->
                                @if (row.rewardNote) {
                                <span class="reward-note">{{ row.rewardNote }}</span>
                                }
                            </span>
                        </span>
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="action"
                            [class.claim]="row.claim"
                            [class.taken]="row.disabled"
                            [attr.aria-disabled]="row.disabled ? 'true' : null"
                            [attr.aria-label]="row.actionAria"
                            [attr.aria-current]="slot.active ? 'true' : null"
                            [attr.tabindex]="slot.active ? 0 : -1"
                            (pointerenter)="hoverRow($event, slot.index)"
                            (focus)="list.pointTo(slot.index)"
                            (click)="press(row)">
                            {{ row.action }}
                        </button>
                    </li>
                    } @empty {
                    <li class="mission empty">{{ emptyMessage() }}</li>
                    }
                </ul>
                </div>
                <app-pmd-cursor-rail [list]="list" />
            </div>
            <!-- What was turned in today and yesterday (doc 82 §9), below
                 the jobs still to finish: read, never chosen, so it is
                 prose beside the list and not rows of it. It is the same
                 yielding section the daily tab's notes are, through the
                 same template, since a windowed dialog keeps ONE prose
                 region. -->
            @if (tab() === 'accepted' && turnedInRows().length > 0) {
            <ng-container [ngTemplateOutlet]="prose" [ngTemplateOutletContext]="{ $implicit: 'turned-in' }" />
            }
            </div>
            <!-- Mounted for the whole visit and only emptied, never
                 inserted with its text already in it: a status region a
                 screen reader has not seen before it speaks is one it may
                 not announce, and the turn-in's pending line is usually the
                 visit's first notice. -->
            <p class="notice" role="status" [class.idle]="!notice()">{{ notice() }}</p>
        </app-pmd-dialog-frame>
        <!-- The tab's prose: the daily tab's notes, in the panel or inside
             the short screen's disclosure, or the Accepted tab's "Turned
             in". One copy of the region either way. -->
        <!-- The region's name by aria-labelledby, not a bound aria-label:
             appPmdDialogScroll keeps a region's OWN name only as the static
             attribute it reads at construction, and host-binds aria-label
             over a bound one. A hidden element still names by reference,
             and the scrollbar reads the same name. The label sits inside
             the region, so the panel keeps its two sections. -->
        <ng-template #prose let-kind>
            <app-pmd-scroll-shell class="stacked-section">
            <div
                [class.notes]="kind !== 'turned-in'"
                [class.turned-in]="kind === 'turned-in'"
                role="region"
                [attr.aria-labelledby]="kind === 'turned-in' ? turnedInLabelId : notesLabelId"
                appAutoScrollOverflow
                autoScrollAxis="y"
                appPmdDialogScroll>
                @if (kind === 'turned-in') {
                <!-- Each row is a title and what the job paid, as text:
                     no control, no cursor and no focus stop. -->
                <h3 class="turned-in-heading" [id]="turnedInLabelId">{{ t('story.board.turned-in.heading') }}</h3>
                <ul class="turned-in-list">
                    @for (row of turnedInRows(); track row.id) {
                    <li class="turned-in-row">
                        <span class="turned-in-title">{{ row.title }}</span>
                        <span class="turned-in-paid">{{ row.paid }}</span>
                    </li>
                    }
                </ul>
                } @else {
                <span hidden [id]="notesLabelId">{{ t('story.board.announcements') }}</span>
                <!-- Trade Post opening notice (doc 24 §5): the town learns about
                     the counter from the board, and regulation 7-C is stated where
                     everyone reads it. -->
                <div class="post-notice pmd-notice-card" role="note">
                    <span class="pin" aria-hidden="true">📮</span>
                    <span class="note-body">{{ postNotice }}</span>
                </div>
                @if (wrongnessNote(); as note) {
                <div class="wrongness-note pmd-notice-card" role="note">
                    <span class="pin" aria-hidden="true">📌</span>
                    <div class="note-body wrongness-body">
                        <span>{{ note }}</span>
                        @if (wrongnessCancellationReady()) {
                            <button type="button" libGameBtn variant="secondary" class="wrongness-talk" [disabled]="wrongnessReadRequested()"
                                (click)="readWrongness()">{{ wrongnessTalkLabel }}</button>
                        }
                    </div>
                </div>
                }
                <!-- The Daily Descent (doc 87 §4.4, SR-3): today's seed is
                     posted here once the Pit and the raid open, and its
                     button opens the gate on the same row the gate lists. -->
                @if (seededNotice(); as seeded) {
                <div class="wrongness-note seeded-note pmd-notice-card" role="note" data-board-seeded>
                    <span class="pin" aria-hidden="true">☀</span>
                    <div class="note-body wrongness-body">
                        <span>{{ seeded }}</span>
                        <button type="button" libGameBtn variant="secondary" class="wrongness-talk" data-board-seeded-open
                            (click)="openSeededEntry()">{{ t('story.board.seeded.open') }}</button>
                    </div>
                </div>
                }
                <!-- Generic notices (doc 13 §7 / doc 14 P1 #5): pinned text,
                     never an acceptable mission — town-feature announcements
                     ride here (board-notices.ts). A notice with an action
                     (doc 70 item 15) gets one button that hands the board to
                     its beat, as the wrongness note's does; a pay notice
                     says where the fee is paid, and the board takes none. -->
                @for (note of boardNotices(); track note.id) {
                <div class="wrongness-note pmd-notice-card" role="note" [attr.data-board-notice]="note.id">
                    <span class="pin" aria-hidden="true">📌</span>
                    @if (note.action; as action) {
                    <div class="note-body wrongness-body">
                        <span>{{ note.text }}</span>
                        @if (action.kind === 'pay') {
                        <span class="pay-hint" [id]="note.hintId">{{ t('story.board.notice-action.pay-hint') }}</span>
                        }
                        <button type="button" libGameBtn variant="secondary" class="wrongness-talk" data-board-notice-action
                            [disabled]="noticeActionRequested()"
                            [attr.aria-describedby]="action.kind === 'pay' ? note.hintId : null"
                            (click)="playNoticeAction(note)">{{ action.label }}</button>
                    </div>
                    } @else {
                    <span class="note-body">{{ note.text }}</span>
                    }
                </div>
                }
                }
            </div>
            </app-pmd-scroll-shell>
        </ng-template>
    `,
    styles: [
        `
            /* A DEFINITE height, not a max-height, and load-bearing rather
               than cosmetic: pageSize="auto" measures the box the frame body
               hands the list, so that box has to come from the PANEL and not
               from the rows in it. A content-sized panel is circular and
               settles on whatever the first paint measured — in practice one
               row. It also gives the old "constant frame across tabs" for
               free: a short tab leaves empty space rather than resizing the
               dialog. */
            app-pmd-dialog-frame {
                width: 420px;
                height: calc(92dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            .title {
                margin: 0 0 var(--ui-space-4);
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .tabs {
                display: block;
                margin-bottom: var(--ui-space-4);
            }

            /* Carries the frame body's leftover height through to the
               list: a bounded flex column (min-height: 0, or it grows to
               its content and the list measures nothing), with the gap
               between the two sections stated here rather than borrowed
               from a note's margin. */
            .tab-panel {
                display: flex;
                flex-direction: column;
                flex: 1 1 auto;
                min-height: 0;
                gap: var(--ui-space-4);
            }

            /* The stack's two hooks, named for ngx-ui's libStackedSections
               (the stacked-section / floor pair it will take over once its
               sheet reaches this page; see the class doc).

               A .stacked-section YIELDS: content-sized while there is room,
               it gives height back down to its floor, never takes more than
               its cap, and scrolls what is left (here that is the notes,
               whose scroll region is the .notes inside the shell). The floor
               is ONE line of the first note, by arithmetic like a row's:

                 line    11 x 1.45 (the .post-notice's font and box) = 16
                 box     6 + 6 padding + 1 + 1 border                = 14
                 floor                                               = 30

               The cap is half the panel, so a full set of notices still
               leaves the list room for more than its floor.

               No bleed: the frame hands --pmd-scroll-shell-bleed down for a
               shell that is the BODY's own child, and this one sits a level
               deeper. Inheriting it put the notes' bar in the body's
               padding, where scroll="none" clips it, and focusing the bar
               then scrolled the whole body sideways (measured 2026-11-03).
               At 0 the bar sits inside the panel, its edge on the rows'. */
            .stacked-section {
                --pmd-scroll-shell-bleed: 0px;
                flex: 0 1 auto;
                min-width: 0;
                min-height: calc(max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))) * 1.45 + 14px);
                max-height: 50%;
            }

            /* A .stacked-section--floor HOLDS: it takes the panel's leftover
               height (flex-grow, no cap) and its floor is its own content's
               minimum — min-height: auto over the .window's one-row floor
               plus the rail — so the yielding section reaches its floor
               first and the list never loses its last row or its pager.
               Growing is load-bearing, not cosmetic: a measured window's
               content is whatever the box let it render, so a content-sized
               pane is circular and settles on the first paint. */
            .stacked-section--floor {
                display: flex;
                flex-direction: column;
                flex: 1 1 auto;
                min-height: auto;
                max-height: none;
            }

            /* The list's own box, and the reason it is a wrapper rather than
               the <ul>: PmdCursorListDirective host-binds flex: 1 1 0 and
               min-height: 0 on the list (an inline style, which beats this
               sheet) so that the measured box is "what the container had
               left". The one-row floor therefore sits one level up: one
               .mission stride (38 + 4, see .mission), which measureRowFit
               reads as exactly one row. */
            .window {
                display: flex;
                flex-direction: column;
                flex: 1 1 0;
                min-height: calc(38px * var(--ui-font-scale, 1) + 4px);
            }

            /* The short screen's disclosure: content-sized, so closed it is
               one summary line and the list takes the rest. Open, its notes
               keep a cap of their own, because inside a content-sized
               details the stack's 50% resolves against nothing: the same
               half of the panel, as a share of the frame's height cap. */
            .notices {
                flex: none;
                min-width: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
            }

            /* The header's own bottom margin already parts it from the body;
               on a short screen the strip's extra space goes to the list. */
            :host(.short) .tabs {
                margin-bottom: 0;
            }

            .notices > summary {
                min-height: var(--ui-target-min, 24px);
                padding: 2px 4px;
                line-height: 1.3;
            }

            .notices .pin {
                margin-inline-end: var(--ui-space-2, 4px);
            }

            .notices > .stacked-section {
                display: block;
                margin-top: var(--ui-space-3, 6px);
                max-height: calc(40dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            /* The last note owes no margin: the panel's gap is the space
               between the notes and the list. */
            .notes > :last-child {
                margin-bottom: 0;
            }

            /* The Accepted tab's "Turned in" (doc 82 §9): a heading and
               plain lines in the notes' type, wrapping rather than panning,
               since nothing here is windowed. Read-only, so no cursor or
               focus look: the one stop is the region's scroll bar, and only
               while it overflows. */
            .turned-in {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.45;
            }

            .turned-in-heading {
                margin: 0 0 var(--ui-space-3, 6px);
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                line-height: 1.2;
            }

            .turned-in-list {
                list-style: none;
                margin: 0;
                padding: 0;
            }

            .turned-in-row {
                display: flex;
                flex-direction: column;
                padding: var(--ui-space-2, 4px) 0;
                border-top: 1px solid rgba(255, 255, 255, 0.12);
            }

            .turned-in-paid {
                color: var(--pmd-info);
            }

            /* Trade Post notice: a pinned card on the shared notice surface
               (.pmd-notice-card in styles.scss: fill, text and its 1px
               frame, which the floor's arithmetic above counts). Plain, as
               ordinary town business is; the wrongness note is the warmer one. */
            .post-notice {
                display: flex;
                gap: var(--ui-space-4);
                align-items: flex-start;
                border-radius: var(--ui-radius-sm);
                padding: 6px 8px;
                margin-bottom: var(--ui-space-4);
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.45;
            }

            /* A1-8 wrongness posting (and the generic board notices): a
               pinned note, visibly NOT a mission row (no accept button). The
               shared dark notice surface (R71: the cream paper fill read as
               light mode against every other notice); the paper survives as
               an accent, a paper-toned edge beside the pin, never a fill. */
            .wrongness-note {
                display: flex;
                gap: var(--ui-space-4);
                align-items: flex-start;
                border-inline-start: 4px solid #c9b280;
                border-radius: var(--ui-radius-sm);
                padding: var(--ui-space-4) calc(10px * var(--ui-chrome, 1));
                margin-bottom: calc(10px * var(--ui-chrome, 1));
                font-size: 12px;
                line-height: 1.45;
                white-space: pre-line;
            }

            .wrongness-body {
                display: flex;
                flex: 1;
                min-width: 0;
                flex-direction: column;
                gap: var(--ui-space-4);
            }
            /* The game's own secondary button on the dark note: its fill,
               text, frame, ring and disabled look are ngx-ui's tokens. Only
               the size is the note's. */
            .wrongness-note .wrongness-talk {
                align-self: flex-start;
                max-width: 100%;
                min-height: calc(44 * var(--ui-real-px, 1px));
                padding: var(--ui-space-4) var(--ui-space-5);
                font: inherit;
                font-weight: 600;
                line-height: 1.3;
                white-space: normal;
            }

            .missions {
                list-style: none;
                margin: 0;
                padding: 0;
                /* No scroller and no flex of its own — see .window above. */
            }

            /* Uniform by arithmetic, never by a clip (doc 29 §6.1). The
               action column moved BESIDE the text rather than under it,
               which is what took a card from three stacked blocks to two
               stated lines against one button:

                 text    title 12 x 1 + detail 10 x 1       = 22
                 button  10 x 1 + 12 padding + 2 border     = 24
                 row     max(22, 24) + 12 padding + 2 border = 38
                 stride  38 + 4 margin                       = 42

               min-height rather than height, and nothing clips: if a future
               line breaks the arithmetic the rows grow instead of silently
               eating their own text. */
            .mission {
                display: flex;
                align-items: center;
                gap: var(--ui-space-4);
                box-sizing: border-box;
                min-height: calc(38px * var(--ui-font-scale, 1));
                background: rgba(255, 255, 255, 0.07);
                border: 1px solid rgba(255, 255, 255, 0.2);
                border-radius: var(--ui-radius-sm);
                padding: 6px 8px;
                margin-bottom: 4px;
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            /* A short screen tightens the stride, so a 640x360 phone holds
               three postings under the folded notes:

                 row     max(22, 24) + 6 padding + 2 border = 32
                 stride  32 + 3 margin                      = 35

               The window's one-row floor (.window) follows it. */
            :host(.short) .mission {
                min-height: calc(32px * var(--ui-font-scale, 1));
                padding: 3px 8px;
                margin-bottom: 3px;
            }

            :host(.short) .window {
                min-height: calc(32px * var(--ui-font-scale, 1) + 3px);
            }

            /* The cursor's row, so the window's position reads without
               waiting for the focus ring on the button inside it. */
            .mission.pmd-cursor-active {
                background: rgba(128, 216, 255, 0.18);
                border-color: rgba(128, 216, 255, 0.5);
            }

            .lines {
                display: flex;
                flex-direction: column;
                flex: 1;
                /* A flex item's automatic minimum is min-content — wide
                   enough to hold the whole unbroken title — so the ellipsis
                   below never engages without this. */
                min-width: 0;
            }

            /* One line each. A wrapped line is a taller row, and one taller
               row desynchronises the measured window from the rows it
               measured. Both state their box rather than leaving 'normal'
               to a font size the pane zoom varies: a posting carries ★ 🎁 🆘
               ⛺ 📜, none of which Pokemon-MD has.
               NOT ellipsed — a mission brief is the thing being read, and
               half of one is worse than none. appAutoScrollLine pans it
               and owns the overflow of both lines. */
            .mission-title,
            .mission-detail {
                white-space: nowrap;
                line-height: 1;
            }

            .mission-title {
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .mission-detail {
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                color: var(--pmd-info);
            }

            .bonus {
                color: var(--pmd-gold-bright);
            }

            /* As tall as the row's two lines (12 + 10) and no taller, so a
               guildmate's row is the height of every other row. */
            .guild-emblem {
                font-size: calc(22px * var(--ui-font-scale, 1));
            }

            .guildmate {
                color: var(--pmd-gold-bright);
            }

            /* Exactly the line's own height, so a row with a picture is as
               tall as one without and the measured window stays true. */
            .item-art {
                display: inline-flex;
                width: 1em;
                height: 1em;
                margin-inline-start: 0.3em;
                vertical-align: top;
            }

            .reward-note {
                color: var(--pmd-info);
            }

            /* Both show when other rescuers are on the way to an SOS whose
               reward is still there: the race note follows the offer chip. */
            .bonus + .reward-note {
                margin-inline-start: 0.5em;
            }

            .action {
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                /* Stated: screen space re-resolves AND re-rounds 'normal' at
                   every used font size, and a button whose box varies with
                   the pane zoom desynchronises the measured window. */
                line-height: 1;
                padding: var(--ui-space-3) calc(10px * var(--ui-chrome, 1));
                white-space: nowrap;
            }

            .action.claim {
                border-color: var(--pmd-gold-bright);
                color: var(--pmd-gold-bright);
            }

            /* aria-disabled, not [disabled]: an accepted posting stays
               focusable so cursor index n is always row n, and press()
               guards the activation. The state is in the button's own word
               ("Accepted"), not in the colour (1.4.1). */
            .action.taken {
                color: var(--pmd-ok);
                opacity: 0.7;
                cursor: default;
            }

            .notice {
                margin: var(--ui-space-4) 0 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.2;
                color: var(--pmd-info);
            }

            /* Empty: no line box and no margin, so it takes no room. */
            .notice.idle {
                margin: 0;
            }

            .mission.empty {
                justify-content: flex-start;
                opacity: 0.75;
                white-space: normal;
            }
        `,
    ],
})
export class BulletinBoardDialogComponent {
    static readonly dialogKey = BULLETIN_BOARD_DIALOG;

    protected readonly dialogRef = injectDialogRef(BULLETIN_BOARD_DIALOG);
    /** Optional: opened from the gate's "requests for this place" (doc 69 G4). */
    private readonly openedFor = injectDialogData(BULLETIN_BOARD_DIALOG);
    /**
     * A region map's board (doc 68 §5): the square's postings narrowed to
     * this region's dungeons (`region-board-scope.ts`), never postings of its
     * own. Undefined: the square's board.
     */
    private readonly regionId = this.openedFor?.regionId;
    /**
     * Which board this is (doc 71 §15 item 16): the square's, or a place's
     * own (`lastlight`, Kirlia's), which posts only the story quests homed
     * there, open and accepted. No daily missions, rescues, expeditions or
     * notes are pinned to a place's own board.
     */
    private readonly home: QuestBoardId = this.openedFor?.board ?? 'square';
    /** A place's own board: its texts, `QUEST_BOARD_TEXT`. Null on the square's. */
    private readonly placeBoard = this.home === 'square' ? null : QUEST_BOARD_TEXT[this.home];
    private readonly save = inject(SaveService);
    private readonly dialogService = inject(DialogService);
    private readonly grants = inject(ItemGrantService);
    private readonly serverClock = inject(ServerClock);
    private readonly document = inject(DOCUMENT);
    /**
     * Mission ids being turned in right now: the double-press guard, and what
     * paints a row's pending state while its turn-in waits on the network
     * (up to `BOARD.completeTimeoutMs` for the server's word on a board job).
     */
    private readonly claiming = signal<ReadonlySet<string>>(new Set());
    /** Above `tabs`: their labels are read as the field initializes. */
    private readonly trans = inject(TranslationService);
    /** The region's short name ("Sealed Coast") on a region board; null on the square's. */
    protected readonly regionName: string | null = (() => {
        if (this.regionId === undefined) return null;
        const region = getRegion(this.regionId);
        return region ? this.t(`${region.keyBase}.short`) : null;
    })();
    protected readonly boardTitle = this.placeBoard
        ? this.t(this.placeBoard.title)
        : this.regionName
          ? this.t('story.board.region.title', { region: this.regionName })
          : this.t('story.board.title');
    /** The frame is named by the board's own title, not the square's generic label. */
    protected readonly ownTitle = this.placeBoard !== null || this.regionName !== null;
    /**
     * Expeditions are the player's own parked runs, not postings in any one
     * region, so that tab stays on the square's board only. A place's own
     * board posts story quests alone: its open ones and the ones taken.
     */
    protected readonly tabs = [
        { key: 'daily' as const, label: this.t('story.board.tab.daily') },
        { key: 'story' as const, label: this.t('story.board.tab.story') },
        { key: 'rescue' as const, label: this.t('story.board.tab.rescue') },
        { key: 'accepted' as const, label: this.t('story.board.tab.accepted') },
        { key: 'expeditions' as const, label: this.t('story.board.tab.expeditions') },
    ]
        .filter(tab => this.regionId === undefined || tab.key !== 'expeditions')
        .filter(tab => this.placeBoard === null || tab.key === 'story' || tab.key === 'accepted');
    protected readonly tab = signal<
        'daily' | 'story' | 'rescue' | 'accepted' | 'expeditions'
    >(this.placeBoard ? 'story' : 'daily');

    /** The one cursor list; the tabs take turns filling it. */
    private readonly list = viewChild(PmdCursorListDirective);

    /** Parked/frozen runs (doc 05 §4) — visible again after hub entry. */
    protected readonly runStates = signal<PmdRunState[]>([]);
    /**
     * Today's daily jobs for this team (`TownRecordsService.postDailyJobs`):
     * in the dungeons it has reached (`notice-reach.ts`), and any it already
     * took. Null until `refresh` has read the save, so a place it has not
     * come to is never named even for a moment.
     */
    protected readonly missions = signal<readonly Mission[] | null>(null);

    protected readonly accepted = signal<PmdMissionDoc[]>([]);
    /** Daily postings with a live (accepted/completed) doc — see `missionBoardView`. */
    protected readonly acceptedIds = signal<ReadonlySet<string>>(new Set());
    /** …and the ones already turned in, which say so rather than "Accepted". */
    protected readonly claimedIds = signal<ReadonlySet<string>>(new Set());
    /** What each claimed job paid, by id, where its doc carries the record (doc 82 §9). */
    private readonly claimRecords = signal<ReadonlyMap<string, PmdMissionClaim>>(new Map());
    /** The jobs turned in today and yesterday, newest first: the Accepted tab's "Turned in" (doc 82 §9). */
    protected readonly turnedIn = signal<PmdMissionDoc[]>([]);
    protected readonly notice = signal('');

    protected readonly storyQuests = signal<StoryQuestDef[]>([]);
    private readonly db = inject(DatabaseService);
    private readonly rescueService = inject(RescueService);
    private readonly rescueConfirm = inject(RescueConfirmService);
    private readonly sync = inject(SyncService);
    private readonly payout = inject(MissionPayoutService);
    private readonly recruitOffers = inject(BoardRecruitOfferService);
    private readonly turnIns = inject(MissionTurnInService);
    /** The tables a notice's Egg is named from (doc 91 §3.2), loaded only when one is on the board. */
    private readonly spawnTables = inject(DungeonSpawnTablesService);
    private readonly eggs = inject(EggService);
    /** The player holds a waiting Egg: an Egg notice says one is all they can carry (doc 91 §3.4). */
    protected readonly holdingEgg = signal(false);
    private readonly auth = inject(PmdAuthService);

    protected readonly signedIn = this.auth.isSignedIn;
    /** False in the community build: no live rescue board, only the codes. */
    private readonly online = inject(ONLINE_FEATURES);
    protected readonly rescueJobs = signal<RescueJob[]>([]);
    protected readonly mineJobs = signal<RescueJob[]>([]);
    private readonly guilds = inject(GuildRollService);
    /** The player's own guild's emblem, for a guildmate's SOS; null until it is known. */
    protected readonly guildEmblem = computed(() => this.guilds.myGuild()?.emblem ?? null);
    private readonly destroyRef = inject(DestroyRef);
    private readonly closed = signal(false);
    protected readonly now = signal(this.serverClock.now().getTime());
    private readonly cancelling = new Set<number>();
    private readonly releasing = new Set<number>();
    /** Rescue mission ids being given up right now: the double-press guard. */
    private readonly givingUp = new Set<string>();
    /** Is a Claim on an SOS out? One at a time, whichever row: a press meanwhile does nothing. */
    private claimingRescue = false;

    private ownsSos(job: RescueJob): boolean {
        return job.postedByMe === true || (job.postedByMe === undefined &&
            this.runStates().some(state => state.status === 'awaiting-rescue' && state.rescueJobId === job.id));
    }

    /**
     * ` · Waiting for Bree to set out · 18m left` on my SOS, or ` · Enter the
     * dungeon within 18m` on a rescue I claimed: the server's `startedAt` and
     * `claimExpiresAt`, never a window worked out here (`rescue-claim-text.ts`).
     */
    private claimDetail(job: RescueJob | undefined, as: 'poster' | 'rescuer'): string {
        if (job?.status !== 'claimed') return '';
        const t = (key: string, params?: Record<string, string | null | undefined>) => String(this.trans.instant(key, params));
        return ` · ${(as === 'poster' ? posterClaimText : rescuerClaimText)(job, this.now(), t)}`;
    }

    /** Release waits for the server's `releasableAt`; a row without one leaves the call to the server. */
    private releaseLocked(job: RescueJob): boolean {
        return hasLiveRescueDeadline(job.releasableAt, this.now());
    }

    /**
     * The Release row under my claimed SOS: its own row and button, because
     * a posting has ONE control (see `BoardRow`). Withdraw stays on the SOS
     * row with its penalty; this one never applies it, and says so.
     */
    private releaseRow(job: RescueJob): BoardRow {
        const title = job.claimedByName
            ? this.t('story.rescue.release-name', { name: job.claimedByName })
            : this.t('story.rescue.release-name-unnamed');
        const locked = this.releaseLocked(job);
        const detail = locked
            ? this.t('story.rescue.release-locked', { time: rescueShortTime(job.releasableAt, this.now()) ?? '' })
            : this.t('story.rescue.release-ready');
        return {
            id: `release-sos-${job.id}`,
            title,
            detail,
            bonus: [],
            action: this.t('story.rescue.release'),
            // A locked button is aria-disabled and still focusable, so its
            // name carries when it opens rather than leaving that to the row.
            actionAria: locked ? `${title}: ${detail}` : title,
            claim: false,
            disabled: locked,
            run: () => this.releaseSos(job),
        };
    }

    private async releaseSos(job: RescueJob): Promise<void> {
        if (!this.ownsSos(job) || this.releasing.has(job.id) || this.releaseLocked(job)) return;
        const account = this.auth.accountVersion;
        const ownsVisit = () => !this.closed() && this.auth.accountVersion === account;
        this.releasing.add(job.id);
        try {
            const confirmed = await this.dialogService.confirm({
                title: job.claimedByName
                    ? this.t('story.rescue.release-title', { name: job.claimedByName })
                    : this.t('story.rescue.release-title-unnamed'),
                body: this.t('story.rescue.release-body'),
                confirmLabel: this.t('story.rescue.release'),
                cancelLabel: this.t('story.rescue.keep-waiting'),
                defaultTo: 'cancel',
            });
            if (!confirmed || !ownsVisit()) return;
            const result = await this.rescueService.release(job.id);
            if (!ownsVisit()) return;
            this.notice.set(this.t(
                result.kind === 'released'
                    ? result.job.status === 'open' ? 'story.rescue.released'
                        : result.job.status === 'rescued' ? 'story.expeditions.already-rescued' : 'story.rescue.release-refused'
                    : {
                        'too-soon': 'story.rescue.release-too-soon',
                        refused: 'story.rescue.release-refused',
                        unavailable: 'story.rescue.release-unavailable',
                    }[result.kind],
            ));
            // Re-read either way: a too-soon answer brings the row the time
            // Release really opens, and a release puts the SOS back as open.
            if (result.kind !== 'unavailable') await this.loadRescues();
        } finally {
            this.releasing.delete(job.id);
        }
    }

    /**
     * Give up a rescue I claimed: the SOS goes back on the board for someone
     * else, with no penalty, and I may never take it again (`claim-barred`).
     * The mission leaves my list once the server has dropped the claim, or
     * said it was no longer mine; an unreachable server keeps both.
     */
    private async giveUpRescue(doc: PmdMissionDoc, jobId: number): Promise<void> {
        if (this.givingUp.has(doc.id)) return;
        const account = this.auth.accountVersion;
        const ownsVisit = () => !this.closed() && this.auth.accountVersion === account;
        const team = this.clientName(this.asMission(doc));
        this.givingUp.add(doc.id);
        try {
            const confirmed = await this.dialogService.confirm({
                title: this.t('story.rescue.give-up-title'),
                body: this.t('story.rescue.give-up-body', { team }),
                confirmLabel: this.t('story.rescue.give-up'),
                cancelLabel: this.t('story.rescue.give-up-keep'),
                defaultTo: 'cancel',
            });
            if (!confirmed || !ownsVisit()) return;
            const result = await this.rescueService.drop(jobId);
            if (!ownsVisit()) return;
            if (result.kind === 'unavailable') {
                this.notice.set(this.t('story.rescue.give-up-unavailable'));
                return;
            }
            await this.save.abandonMission(doc.id);
            if (!ownsVisit()) return;
            this.notice.set(result.kind === 'dropped'
                ? this.t('story.rescue.given-up', { team })
                : this.t('story.rescue.give-up-ended'));
            await Promise.all([this.refresh(), this.loadRescues()]);
        } finally {
            this.givingUp.delete(doc.id);
        }
    }

    /** ` · 31h 5m left` on an SOS, by the server's `closesAt` or its post time; '' when neither is readable. */
    private expiryDetail(job: RescueJob): string {
        const time = rescueSosTimeLeft(job, this.now());
        return time ? ` · ${this.t('story.rescue.time-left', { time })}` : '';
    }

    /**
     * ` · 2 rescuers on the way` on my SOS (shared SOS: every live claim on
     * it), from the server's `rescuersOnTheWay`; '' when none, or from an
     * older server that does not send it.
     */
    private onTheWayDetail(job: RescueJob): string {
        const count = rescuersOnTheWay(job);
        if (count <= 0) return '';
        return ` · ${this.t(count === 1 ? 'story.rescue.rescuers-on-the-way-one' : 'story.rescue.rescuers-on-the-way-many', { count })}`;
    }

    /**
     * One SOS on the Rescues tab (shared SOS, parent #6297). Other rescuers
     * already on the way add their count to the detail; while the reward is
     * still there the note says setting out before the first rescue lands
     * gets the item too, and once a paid rescue took it the note stays "Reward claimed" with the
     * count still in the detail. The Claim button's name replaces the row
     * text for a screen reader, so it carries the same count and note, each
     * case one whole sentence of its own. Accepting never depends on it.
     *
     * A guildmate's SOS (doc 102 §4 idea 4) says "Your guildmate" before the
     * detail and before the button's name. It pays what any other SOS pays.
     */
    private rescueJobRow(job: RescueJob): BoardRow {
        const pointsOnly = rescueRewardClaimed(job);
        const count = rescuersOnTheWay(job);
        const one = count === 1;
        const ariaKey = count === 0
            ? (pointsOnly ? 'story.board.aria.claim-rescue-points-only' : 'story.board.aria.claim-rescue')
            : pointsOnly
                ? (one ? 'story.board.aria.claim-rescue-points-only-on-the-way-one' : 'story.board.aria.claim-rescue-points-only-on-the-way-many')
                : (one ? 'story.board.aria.claim-rescue-in-time-one' : 'story.board.aria.claim-rescue-in-time-many');
        const guildmate = rescueFromGuildmate(job);
        const claimName = this.t(ariaKey, { team: job.teamName, count });
        const onTheWay = count === 0 ? ''
            : ` · ${this.t(one ? 'story.board.rescue-job.on-the-way-one' : 'story.board.rescue-job.on-the-way-many', { count })}`;
        return {
            id: String(job.id),
            title: this.t('story.board.rescue-job.title', { team: job.teamName, species: job.leaderSpecies }),
            detail: this.t('story.board.rescue-job.detail', {
                dungeon: this.dungeonName(job.dungeonId),
                floor: job.floor,
                rp: rescueRewardRp(rescueTargetFloor(job.dungeonId, job.dungeonIndex, job.floor)),
            }) + onTheWay + this.expiryDetail(job),
            bonus: pointsOnly ? [] : this.bonusLabel(rescueOfferPaid(job)),
            rewardNote: pointsOnly ? this.t('story.board.rescue-job.reward-claimed')
                : count > 0 ? this.t('story.board.rescue-job.set-out-in-time') : '',
            action: this.t('story.board.action.claim'),
            guildmate: guildmate ? this.t('story.board.rescue-job.guildmate') : '',
            actionAria: guildmate ? this.t('story.board.aria.claim-rescue-guildmate', { claim: claimName }) : claimName,
            claim: true,
            disabled: false,
            run: () => this.claimRescue(job),
        };
    }

    private async withdrawSos(job: RescueJob): Promise<void> {
        if (!this.ownsSos(job) || this.cancelling.has(job.id)) return;
        const account = this.auth.accountVersion;
        const ownsVisit = () => !this.closed() && this.auth.accountVersion === account;
        this.cancelling.add(job.id);
        try {
            const frozenRun = async () => (await this.db.listRunStates()).find(state =>
                state.status === 'awaiting-rescue' && state.rescueJobId === job.id);
            // Runs that cannot be read are no reason to stop a withdrawal: it names no amount.
            const held = await frozenRun().catch(() => undefined);
            if (!ownsVisit()) return;
            const confirmed = await this.dialogService.confirm({
                title: String(this.trans.instant('story.rescue.withdraw-title')),
                body: withdrawSosText(job.claimedByName, held, (key, params) => String(this.trans.instant(key, params))),
                confirmLabel: String(this.trans.instant('story.rescue.withdraw')),
                cancelLabel: String(this.trans.instant('story.rescue.keep-waiting')),
                defaultTo: 'cancel',
            });
            if (!confirmed || !ownsVisit()) return;
            const result = await this.rescueService.cancel(job.id);
            if (!ownsVisit()) return;
            if (!result || (result.status !== 'cancelled' && result.status !== 'expired')) {
                this.notice.set(this.t(result?.status === 'rescued' ? 'story.expeditions.already-rescued' : 'story.rescue.withdraw-unavailable'));
                return;
            }
            await this.loadRescues();
            if (!ownsVisit()) return;
            const state = await frozenRun();
            if (!ownsVisit()) return;
            if (state) {
                // The Hub owns all collapse writes. Its serialized review keeps
                // simultaneous withdrawal/review callers from refunding twice.
                this.reviewExpeditions();
            }
        } finally {
            this.cancelling.delete(job.id);
        }
    }

    /** Display name for the SOS thank-you item on rescue rows. */
    protected itemLabel(itemId: string): string {
        return itemNameText(itemId, (key, params) => this.t(key, params));
    }

    /** Items whose picture would not load: the name stands alone. */
    private readonly brokenIcons = signal<ReadonlySet<string>>(new Set());

    protected showsIcon(itemId: string): boolean {
        return hasItemIcon(itemId) && !this.brokenIcons().has(itemId);
    }

    protected iconFailed(itemId: string): void {
        this.brokenIcons.update(ids => new Set(ids).add(itemId));
    }

    // ─── The one row shape, per tab (doc 29 §7b) ───

    /** `+ 🎁 Oran Berry` and `+ 🎁 Reviver Seed`, or none when a posting pays none. */
    private bonusLabel(...itemIds: (string | null | undefined)[]): BoardRow['bonus'] {
        return itemIds
            .filter((id): id is string => !!id)
            .map(itemId => ({ itemId, text: this.t('story.board.bonus', { item: this.itemLabel(itemId) }) }));
    }

    /**
     * This notice's Egg (doc 91 §3), or null: none on the notice, or the
     * spawn tables that name its species not loaded yet (they load when a
     * notice `boardEgg` picks is on the board, `readEggs`).
     */
    private eggOf(mission: Mission): NewEgg | null {
        if (!boardEgg(mission)) return null;
        const tables = this.spawnTables.tables();
        return tables ? noticeEgg(mission, tables) : null;
    }

    /**
     * A notice's Egg on its row (doc 91 §3.1, §3.4): the "???" with its
     * spoken name, and, while the player already holds an Egg, "You can
     * carry only one Egg." (`warn`: the job can still be taken or turned
     * in; a claimed one says nothing more).
     */
    private eggLabel(mission: Mission, warn: boolean): Pick<BoardRow, 'mystery' | 'rewardNote'> {
        if (!this.eggOf(mission)) return this.recruitLabel(mission);
        return {
            mystery: this.mystery(),
            ...(warn && this.holdingEgg() ? { rewardNote: this.t('story.board.egg.one-only') } : {}),
        };
    }

    /**
     * A daily rescue notice whose "???" is the rescued Pokémon
     * (`board-recruit.ts`): the same "???" an Egg shows, so the row does not
     * give away which it is. Never on an Egg notice (`boardRecruit`).
     */
    private recruitLabel(mission: Mission): Pick<BoardRow, 'mystery'> {
        return boardRecruit(mission) ? { mystery: this.mystery() } : {};
    }

    /** A notice's "???" and the name a screen reader reads in its place. */
    private mystery(): NonNullable<BoardRow['mystery']> {
        return { text: this.t('story.board.egg.mystery'), name: this.t('story.board.egg.mystery-name') };
    }

    /**
     * The Accepted tab's "Turned in" section (doc 82 §9): the jobs claimed on
     * today's and yesterday's game days (`missionBoardView`'s `turnedIn`),
     * each with what it paid. Scoped like the tab's own rows: a region board
     * by the job's dungeon, a place's own board to its own quests. These
     * rows are read, not chosen, so they are prose beside the list and not
     * rows of it: no control, no cursor, no focus stop.
     */
    protected readonly turnedInRows = computed<readonly { id: string; title: string; paid: string }[]>(() =>
        scopeToRegion(this.turnedIn(), this.regionId, doc => this.asMission(doc).dungeonId)
            .filter(doc => this.home === 'square' || this.boardOf(doc) === this.home)
            .map(doc => ({
                id: doc.id,
                title: this.missionTitle(this.asMission(doc)),
                paid: doc.claim ? this.claimLine(doc.claim) : this.t('story.board.turned-in.plain'),
            })),
    );

    /**
     * "Turned in on return: 300 Poké, 20 RP, Oran Berry" (doc 82 §9): who
     * turned the job in, then what its claim record says it paid, listed the
     * way the active pack's language lists things. An Egg is named when one
     * reached the bag or Storage (`holding` is the job that paid none,
     * because one was already carried), and Poké minted into the Post Vault
     * after the wallet's.
     */
    private claimLine(claim: PmdMissionClaim): string {
        const parts = [
            ...(claim.money > 0 ? [this.t('story.board.turned-in.money', { money: claim.money })] : []),
            ...(claim.rp > 0 ? [this.t('story.board.turned-in.rp', { rp: claim.rp })] : []),
            ...claim.rewardItemIds.map(id => this.itemLabel(id)),
            ...(claim.egg === 'bag' || claim.egg === 'storage' ? [this.t('story.board.turned-in.egg')] : []),
            ...(claim.vaultPoke ? [this.t('story.board.turned-in.vault', { poke: claim.vaultPoke })] : []),
        ];
        const paid = parts.length === 0 ? this.t('story.board.turned-in.nothing') : this.listText(parts);
        return this.t(claim.via === 'arrival' ? 'story.board.turned-in.arrival' : 'story.board.turned-in.board', { paid });
    }

    /** `parts` as a short list in the active pack's language ("a, b, c"). */
    private listText(parts: readonly string[]): string {
        try {
            return new Intl.ListFormat(documentLocale(this.document), { type: 'unit', style: 'short' }).format(parts);
        } catch {
            return parts.join(', ');
        }
    }

    /**
     * Every tab, in the one shape the cursor list renders. Rows always carry
     * a control — an already-accepted posting gets an `aria-disabled` button
     * saying "Accepted" rather than an inert `<span>`, because a row that
     * cannot take focus breaks the cursor's "index n is row n" invariant
     * (doc 29 §3.2, the same call the dungeon gate makes for a locked row).
     */
    protected readonly rows = computed<BoardRow[]>(() => {
        switch (this.tab()) {
            case 'daily':
                return scopeToRegion(this.missions() ?? [], this.regionId, mission => mission.dungeonId).map(mission => {
                    const title = this.missionTitle(mission);
                    // Both states refuse a second accept (the id is the doc's
                    // key); the label says which one it is. A claimed job
                    // reading "Accepted" was the owner's 2026-09-23 report.
                    const claimed = this.claimedIds().has(mission.id);
                    const taken = claimed || this.acceptedIds().has(mission.id);
                    // What it paid, after the posting's own offer (doc 82
                    // §9). A claim with no record adds nothing: the button
                    // already says "Claimed".
                    const record = claimed ? this.claimRecords().get(mission.id) : undefined;
                    return {
                        id: mission.id,
                        title,
                        detail: this.t('story.board.detail.daily', {
                            dungeon: this.dungeonName(mission.dungeonId),
                            floor: this.jobFloor(mission),
                            stars: '★'.repeat(mission.difficulty),
                            money: mission.reward.money,
                            rp: mission.reward.rp,
                        }),
                        bonus: this.bonusLabel(mission.reward.item, boardTreasure(mission), boardDust(mission)),
                        ...this.eggLabel(mission, !claimed),
                        ...(record ? { rewardNote: this.claimLine(record) } : {}),
                        action: this.t(claimed
                            ? 'story.board.action.claimed'
                            : taken ? 'story.board.action.accepted' : 'story.board.action.accept'),
                        actionAria: this.t(claimed
                            ? 'story.board.aria.already-claimed'
                            : taken
                              ? 'story.board.aria.already-accepted'
                              : 'story.board.aria.accept-mission', { title }),
                        claim: false,
                        disabled: taken,
                        run: () => this.accept(mission),
                    };
                });
            case 'story':
                return scopeToRegion(this.storyQuests(), this.regionId, quest => quest.mission.dungeonId).map(quest => ({
                    id: quest.id,
                    title: this.t('story.board.quest-title', { title: this.t(quest.titleKey) }),
                    detail: this.t('story.board.detail.reward', {
                        dungeon: this.dungeonName(quest.mission.dungeonId),
                        floor: this.jobFloor(quest.mission),
                        money: quest.reward.money,
                        rp: quest.reward.rp,
                    }),
                    bonus: this.bonusLabel(quest.reward.item),
                    action: this.t('story.board.action.accept'),
                    actionAria: this.t('story.board.aria.accept-quest', { title: this.t(quest.titleKey) }),
                    claim: false,
                    disabled: false,
                    run: () => this.acceptStory(quest),
                }));
            case 'accepted':
                return scopeToRegion(this.accepted(), this.regionId, doc => this.asMission(doc).dungeonId)
                    .filter(doc => this.home === 'square' || this.boardOf(doc) === this.home)
                    .map(doc => {
                        const mission = this.asMission(doc);
                        const title = this.missionTitle(mission);
                        const done = doc.status === 'completed';
                        // A turn-in in flight keeps its row and its focus, says
                        // so on the button, and refuses a second press.
                        const pending = done && this.claiming().has(doc.id);
                        // A board rescue I hold is given up on the server, so the
                        // SOS goes back for someone else (parent #5694); signed
                        // out there is no server to tell, and Abandon stays.
                        const jobId = rescueJobIdFrom(doc.id);
                        const giveUp = !done && jobId !== null && this.signedIn() && this.online;
                        return {
                            id: doc.id,
                            title,
                            // First, because the reward chips follow the detail.
                            detail:
                                (done && isPlayerRescueMissionId(doc.id) ? `${this.t('story.rescue.finished-waiting')} · ` : '') +
                                this.t('story.board.detail.reward', {
                                    dungeon: this.dungeonName(mission.dungeonId),
                                    floor: this.jobFloor(mission),
                                    money: mission.reward.money,
                                    rp: mission.reward.rp,
                                }) +
                                this.claimDetail(this.mineJobs().find(job => job.id === jobId), 'rescuer'),
                            bonus: this.bonusLabel(mission.reward.item, mission.reward.bonusItem, boardTreasure(mission), boardDust(mission)),
                            ...this.eggLabel(mission, !pending),
                            action: pending
                                ? this.t('story.board.turn-in.pending-action')
                                : giveUp ? this.t('story.rescue.give-up')
                                    : this.t(done ? 'story.board.action.claim' : 'story.board.action.abandon'),
                            actionAria: giveUp
                                ? this.t('story.rescue.give-up-aria', { title })
                                : this.t(pending
                                    ? 'story.board.turn-in.pending-aria'
                                    : done ? 'story.board.aria.claim-reward' : 'story.board.aria.abandon', { title }),
                            claim: done,
                            disabled: pending,
                            run: () => (done ? this.claim(doc) : giveUp ? this.giveUpRescue(doc, jobId) : this.abandon(doc)),
                        };
                    });
            case 'expeditions':
                return this.runStates().map(state => {
                    const name = this.expeditionName(state);
                    const lost = state.status === 'awaiting-rescue';
                    return {
                        id: state.id,
                        title: this.t(lost ? 'story.board.expedition.title-lost' : 'story.board.expedition.title-parked', { name }),
                        detail: this.t(lost ? 'story.board.expedition.detail-lost' : 'story.board.expedition.detail-parked', {
                            floor: state.floorNumber,
                            belly: state.belly,
                            money: state.money ?? 0,
                        }),
                        bonus: [],
                        action: this.t('story.board.action.review'),
                        actionAria: this.t('story.board.aria.review-expedition', { name }),
                        claim: false,
                        disabled: false,
                        run: () => this.reviewExpeditions(),
                    };
                });
            default: {
                // Codes come FIRST and are there signed out, because signed
                // out is exactly when they are the only rescue there is
                // (doc 16 tier 3).
                // A region board lists postings in its dungeons only, and the
                // codes are no dungeon's: they stay on the square's board.
                const codes: BoardRow[] = this.regionId !== undefined ? [] : [
                    {
                        id: 'rescue-codes',
                        title: this.t('story.board.codes.title'),
                        // Signed out this row IS the rescue tab, so it also
                        // carries the reason the live board below it is
                        // empty — that sentence used to be the tab's empty
                        // message, which a non-empty list no longer shows.
                        // Four whole sentences rather than a joined suffix,
                        // so a translation is never two halves glued.
                        // In the community build (no server) there is no live
                        // board to sign in for, so the codes stand alone,
                        // and the empty message below says why.
                        detail: this.t(
                            this.myCode()
                                ? this.signedIn() || !this.online ? 'story.board.codes.detail-mine' : 'story.board.codes.detail-mine-signed-out'
                                : this.signedIn() || !this.online ? 'story.board.codes.detail-friend' : 'story.board.codes.detail-friend-signed-out',
                        ),
                        bonus: [],
                        action: this.t('story.board.action.open'),
                        actionAria: this.t('story.board.aria.open-codes'),
                        claim: false,
                        disabled: false,
                        run: () => this.openRescueCodes(),
                    },
                ];
                // Signed out, the live board has nothing to show and the
                // reason is the empty message — not a separate branch that
                // would have taken the list out of the DOM under a viewChild.
                if (!this.signedIn()) return codes;
                // Only a LIVE SOS (open or claimed) is listed: Withdraw is
                // its one action, and it means nothing once the call ended.
                // A claimed one is followed by its Release row.
                // `/pmd/rescues/mine` also returns the account's finished
                // history (up to 50 rows, with no way to delete one), and
                // listing that here left every expired, rescued or withdrawn
                // SOS on the board for good behind a disabled Withdraw. A
                // finished call still owed to a frozen run on this device is
                // settled by the Hub's expedition review (the Expeditions
                // tab), which is also what tells the player it expired.
                const owned: BoardRow[] = scopeToRegion(this.mineJobs(), this.regionId, job => job.dungeonId)
                    .filter((job): job is RescueJob & { status: 'open' | 'claimed' } =>
                        (job.status === 'open' || job.status === 'claimed') && this.ownsSos(job))
                    .flatMap(job => [{
                        id: `my-sos-${job.id}`,
                        title: this.t('story.board.my-sos-title', {
                            label: this.t('story.rescue.my-sos'),
                            dungeon: this.dungeonName(job.dungeonId),
                        }),
                        detail: String(this.trans.instant({ open: 'story.rescue.status-open', claimed: 'story.rescue.status-claimed' }[job.status])) +
                            this.onTheWayDetail(job) +
                            (job.status === 'claimed' ? this.claimDetail(job, 'poster') : this.expiryDetail(job)),
                        // The thank-you this SOS offers, as rescuers see it
                        bonus: this.bonusLabel(this.runStates().find(state =>
                            state.status === 'awaiting-rescue' && state.rescueJobId === job.id)?.rescueRewardItem ?? job.rewardItemId),
                        action: String(this.trans.instant('story.rescue.withdraw')),
                        actionAria: String(this.trans.instant('story.rescue.withdraw-title')),
                        claim: false,
                        disabled: false,
                        run: () => this.withdrawSos(job),
                    }, ...(job.status === 'claimed' ? [this.releaseRow(job)] : [])]);
                // A guildmate's SOS first (doc 102 §4 idea 4), then the
                // reward still there, then an offer, then the
                // shallower floor, then the soonest to close
                // (`sortRescueJobs`), each row saying its time left. A shared
                // SOS a first rescue already paid out says so, with no offer
                // item: accepting it now earns the rescue points alone. Other
                // rescuers on the way never reorder it (`rescueJobRow`).
                const open = scopeToRegion(sortRescueJobs(this.rescueJobs()), this.regionId, job => job.dungeonId);
                return codes.concat(owned, open.map(job => this.rescueJobRow(job)));
            }
        }
    });

    /** My own frozen run's SOS code, when it went out as a code. */
    protected readonly myCode = computed(
        () =>
            this.runStates().find(s => s.status === 'awaiting-rescue' && s.rescueCode)
                ?.rescueCode ?? null,
    );

    /**
     * The code window: hand mine out, or take one in. Opened from the
     * rescue tab because that is where a player looks for a rescue — the
     * fact that this half needs no server is not a reason to file it
     * somewhere else.
     */
    protected async openRescueCodes(): Promise<void> {
        const code = this.myCode();
        const ref = this.dialogService.open<
            RescueCodeDialogComponent,
            RescueCodeDialogData,
            RescueCodeDialogResult
        >(RescueCodeDialogComponent, {
            data: code
                ? {
                      show: {
                          code,
                          title: this.t('story.board.codes.sos-title'),
                          body: this.t('story.board.codes.sos-body'),
                      },
                  }
                : {},
        });
        const result = await firstValueFrom(ref.closed);
        if (result?.action === 'accepted') {
            this.notice.set(this.t('story.board.notice.rescue-taken', { dungeon: result.dungeonName }));
        } else if (result?.action === 'revived') {
            this.notice.set(this.t('story.board.notice.rescue-revived', { dungeon: result.dungeonName }));
        }
        await this.refresh();
        void this.db.listRunStates().then(states => this.runStates.set(states));
    }

    /** One whole key per tab, so a translation never glues a tab name to a suffix. */
    private static readonly LIST_LABELS = {
        daily: 'story.board.list-label.daily',
        story: 'story.board.list-label.story',
        rescue: 'story.board.list-label.rescue',
        accepted: 'story.board.list-label.accepted',
        expeditions: 'story.board.list-label.expeditions',
    } as const;

    protected readonly listLabel = computed(() => this.t(BulletinBoardDialogComponent.LIST_LABELS[this.tab()]));

    protected readonly emptyMessage = computed(() => {
        // A place's own board says it in its own words: the empty board's
        // line (the prop's, before it was a board), or nothing taken from it.
        if (this.placeBoard) return this.t(this.tab() === 'accepted' ? this.placeBoard.emptyAccepted : this.placeBoard.emptyStory);
        // The save is still being read: not "bare", only not answered yet.
        if (this.tab() === 'daily' && this.missions() === null) return '';
        // A region board says the region has nothing posted, in one keyed
        // line, unless the reason is the rescue board's own (signed out, or
        // a build with no server).
        const regionEmpty = this.regionName === null
            ? null
            : this.t('story.board.region.empty', { region: this.regionName });
        if (regionEmpty !== null && (this.tab() !== 'rescue' || (this.online && this.signedIn()))) return regionEmpty;
        switch (this.tab()) {
            case 'daily':
                return this.t('story.board.empty.daily');
            case 'story':
                return this.t('story.board.empty.story');
            case 'accepted':
                return this.t('story.board.empty.accepted');
            case 'expeditions':
                return this.t('story.board.empty.expeditions');
            default:
                if (!this.online) return this.t('online_unavailable.title');
                return this.t(this.signedIn() ? 'story.board.empty.rescue' : 'story.board.empty.rescue-signed-out');
        }
    });

    /**
     * Tabs share one list, so the cursor comes home with them: left where it
     * was, a stale OFFSET survives into a shorter tab and the window shows
     * page two's rows under a counter reading "Page 1" (doc 29 §3.1).
     * `toEdge` is the move that pulls the window; `pointTo` moves only the
     * cursor.
     */
    protected switchTab(tab: BulletinBoardDialogComponent['tabs'][number]['key']): void {
        if (this.tab() === tab) return;
        this.tab.set(tab);
        this.list()?.toEdge(-1);
    }

    /**
     * Mouse hover moves the cursor; a TAP does not (doc 29 §3.4).
     * `pointerenter` fires for touch too, and a phantom cursor move before
     * the tap's own activation is the double-fire that gate exists to stop.
     */
    protected hoverRow(event: PointerEvent, index: number): void {
        if (event.pointerType !== 'mouse') return;
        this.list()?.pointTo(index);
    }

    /** One posting's button. `aria-disabled` rows stay focusable and inert. */
    protected press(row: BoardRow): void {
        if (row.disabled) return;
        void row.run();
    }

    private readonly storyState = inject(StoryStateService);
    private readonly storyDirector = inject(StoryDirectorService);
    private readonly progress = inject(ProgressService);
    private readonly townRecords = inject(TownRecordsService);
    private readonly partyGoods = inject(PartyGoodsService);
    private readonly progression = inject(ProgressionService);
    private readonly storyQuestService = inject(StoryQuestService);
    private readonly rewardScene = inject(RewardSceneService);
    private readonly crashReports = inject(CrashReportService);

    /** A1-8 wrongness posting text (null = no note this open). */
    protected readonly wrongnessNote = signal<string | null>(null);
    protected readonly wrongnessCancellationReady = signal(false);
    protected readonly wrongnessReadRequested = signal(false);
    private readonly sceneService = inject(SceneService);
    private readonly environmentInjector = inject(EnvironmentInjector);

    protected readonly wrongnessTalkLabel = String(this.trans.instant('story.act1.wrongness1.talk'));

    /** Standing Trade Post notice (doc 24 §5). */
    protected readonly postNotice = String(
        this.trans.instant('story.square.post.board-notice'),
    );
    /** Generic board notices this visit (board-notices.ts), resolved. */
    /** Names the notes region (see the template's note on aria-labelledby). */
    protected readonly notesLabelId = `board-notes-label-${++notesLabelSeq}`;
    protected readonly turnedInLabelId = `${this.notesLabelId}-turned-in`;
    protected readonly boardNotices = signal<BoardNoticeView[]>([]);
    /** A notice's button was pressed this visit: one handoff per board, as the wrongness note's. */
    protected readonly noticeActionRequested = signal(false);
    private readonly noticeRows = inject(BOARD_NOTICE_ROWS);
    private readonly boardBeatScenes = inject(BOARD_BEAT_SCENES);

    /** The seeded runs' record, read once this open (doc 87 §4.4); empty until it lands. */
    private readonly seededRecord = signal<PmdSeededRecord>({});
    /** The floor generator this build plays the seeded runs on (#7345). */
    private readonly seededGenerator = inject(SEEDED_BUILD_GENERATOR);
    /** The released runs as the gate last read them: whether today's started again on new floors (doc 87 §12). */
    private readonly seededReleases = inject(SeededReleaseStore);
    /**
     * The Daily Descent's notice: today's seed is posted, and where today's
     * attempt stands, or why this build cannot play today's run (#7345).
     * Null until the Pit and the raid open (Tiny Woods cleared,
     * `SPECIALS_OPEN_AFTER`), as the gate's row is.
     */
    protected readonly seededNotice = computed<string | null>(() => {
        // The Daily Descent is the square's notice only (doc 68 §5).
        if (this.regionId !== undefined) return null;
        if (!this.progress.isCleared(SPECIALS_OPEN_AFTER)) return null;
        const released = this.seededReleases.today();
        const status = seededStatusLine(
            {
                t: (key, params) => this.t(key, params),
                record: withoutEarlierFloors(this.seededRecord(), released, this.seededGenerator),
                released,
                dayKey: this.serverClock.gameDay(),
                weekKey: this.serverClock.gameWeek(),
                generatorVersion: this.seededGenerator,
            },
            'daily',
        );
        return this.t('story.board.seeded.notice', { status });
    });

    /** Close the board and open the gate on the Daily Descent's row (the hub listens). */
    protected openSeededEntry(): void {
        this.dialogRef.close();
        EventBus.emit(AppEvents.OPEN_SEEDED_ENTRY, { mode: 'daily' });
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    /** A short screen: the notes fold behind a disclosure. */
    protected readonly short = inject(PmdPointerMediaService).shortScreen;
    /** How many notes the disclosure's summary counts: the Trade Post's, the wrongness posting, the rest. */
    protected readonly noticeCount = computed(
        () =>
            1 +
            (this.wrongnessNote() === null ? 0 : 1) +
            (this.seededNotice() === null ? 0 : 1) +
            this.boardNotices().length,
    );
    /**
     * Whether the disclosure starts open: when this visit shows something
     * the story counts as seen (the wrongness posting, a `once` notice), it
     * is shown, not folded away.
     */
    protected readonly noticesStartOpen = computed(
        () => this.wrongnessNote() !== null || this.boardNotices().some(note => note.once),
    );

    constructor() {
        // A place's own board pins no notes and lists no rescues, so it reads
        // none of them, and never marks a note seen that it did not show.
        if (this.placeBoard === null) this.initSquareNotes();
        const subscription = this.dialogRef.closed?.subscribe(() => this.closed.set(true));
        this.destroyRef.onDestroy(() => subscription?.unsubscribe());
        this.destroyRef.onDestroy(() => this.closed.set(true));
        effect(onCleanup => {
            const jobs = this.mineJobs();
            const live = () => jobs.some(job => {
                const now = this.serverClock.now().getTime();
                return job.status === 'claimed' &&
                    (hasLiveRescueDeadline(job.claimExpiresAt, now) || hasLiveRescueDeadline(job.releasableAt, now));
            });
            if (this.closed() || !live()) return;
            const timer = setInterval(() => {
                if (this.closed()) return;
                this.now.set(this.serverClock.now().getTime());
                if (!live()) clearInterval(timer);
            }, 1000);
            onCleanup(() => clearInterval(timer));
        });
        void this.refresh();
        void this.db.listRunStates().then(states => this.runStates.set(states));
        this.openOnRequestedPosting();
    }

    /** The square's notes and live rescues: the seeded run's record, the A1-8 posting, the notices. */
    private initSquareNotes(): void {
        void this.townRecords
            .seeded()
            .then(record => this.seededRecord.set(record))
            .catch(this.crashReports.reportRejection('board/seeded-record'));
        void this.loadRescues();
        void this.initWrongness();
        void this.initNotices();
    }

    /** The board an accepted job's story quest is posted on; a job that is no story quest is the square's. */
    private boardOf(doc: PmdMissionDoc): QuestBoardId {
        const quest = doc.id.startsWith('story-') ? getStoryQuest(doc.id.slice('story-'.length)) : undefined;
        return quest ? storyQuestBoard(quest) : 'square';
    }

    /**
     * Opened for one posting (the gate's request row, doc 69 G4): start on
     * its tab, and put the cursor on it once its row exists. One shot: the
     * player's own moves are never overridden after that.
     */
    private openOnRequestedPosting(): void {
        const wanted = this.openedFor;
        if (!wanted?.tab) return;
        this.tab.set(wanted.tab);
        if (!wanted.missionId) return;
        // After render: the cursor list's own input is bound by then.
        const watch = afterRenderEffect(() => {
            const list = this.list();
            const index = this.rows().findIndex(row => row.id === wanted.missionId);
            if (!list || index < 0) return;
            list.moveTo(index);
            watch.destroy();
        });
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
        const active = availableNotices(
            {
                beats,
                rankTier: rankForRp(profile.rankPoints).tier,
                seen,
            },
            this.noticeRows,
        );
        const views: BoardNoticeView[] = [];
        for (const n of active) {
            views.push({
                id: n.id,
                text: this.trans.instant(`${n.keyBase}.notice`),
                once: n.once === true,
                hintId: `${this.notesLabelId}-${n.id}-hint`,
                action: n.action && (await this.noticeActionReady(n.action))
                    ? { ...n.action, label: this.t(n.action.labelKey) }
                    : null,
            });
        }
        this.boardNotices.set(views);
        for (const notice of active.filter(n => n.once)) {
            await this.save.setStoryFlag(noticeSeenFlag(notice.id));
        }
    }

    protected expeditionName(state: PmdRunState): string {
        return state.dungeonId === PIT_ID
            ? pitName(key => this.t(key))
            : (dungeonNameById(key => this.t(key), state.dungeonId) ?? state.dungeonId);
    }

    /** Close the board and reopen the frozen-run review (hub listens). */
    protected reviewExpeditions(): void {
        this.dialogRef.close();
        EventBus.emit(AppEvents.OPEN_EXPEDITION_REVIEW, {});
    }

    /** Captures the actual scene visit and local save/account, without stamping a cast. */
    private captureWrongnessVisit() {
        const scene = this.sceneService.getCurrentScene();
        if (!scene || !('debugLifecycleVisit' in scene) || typeof scene.debugLifecycleVisit !== 'number') return null;
        const visit = scene.debugLifecycleVisit;
        const events = scene.events;
        const account = this.auth.accountVersion;
        const signedIn = this.auth.isSignedIn();
        const generation = this.db.saveGeneration;
        const owns = () => this.sceneService.getCurrentScene() === scene && scene.events === events && scene.scene.isActive() &&
            'debugLifecycleVisit' in scene && scene.debugLifecycleVisit === visit &&
            this.auth.accountVersion === account && this.auth.isSignedIn() === signedIn && this.db.saveGeneration === generation;
        return { scene, events, owns };
    }

    /** Optional, explicitly requested Partner response; never a template/render side effect. */
    protected async readWrongness(): Promise<void> {
        if (!this.wrongnessCancellationReady() || this.wrongnessReadRequested() || this.closed() || this.destroyRef.destroyed) return;
        this.wrongnessReadRequested.set(true);
        await this.handOffBoard(
            'board/wrongness-partner',
            owns => this.wrongnessPartnerLines(owns),
            async (handoff, lines) => { await handoff.say(lines); },
        );
    }

    /**
     * The Partner's reply to the canceled road, or null when there is no
     * recorded Partner to say it.
     */
    private async wrongnessPartnerLines(owns: () => boolean): Promise<StoryLine[] | null> {
        const collections = await this.db.collections();
        if (!owns()) return null;
        // getProfile can create a fresh profile. This optional reaction reads only
        // an existing anchor and never calls cast(), which may backfill one.
        const document = await collections.pmdProfile.findOne('main').exec();
        if (!owns() || !document) return null;
        const { partnerRosterId: partnerId, heroRosterId: heroId } = document.toJSON();
        if (!partnerId) return null;
        const roster = await this.save.getRoster();
        if (!owns()) return null;
        const partner = roster.find(entry => entry.id === partnerId);
        if (!partner) return null;
        // The hero's one line is said only by a recorded hero; with none, the Partner speaks alone.
        const hero = heroId && heroId !== partnerId ? roster.find(entry => entry.id === heroId) : undefined;
        const line = (key: string, who: PmdRosterEntry, emotion: string): StoryLine => {
            // Its own face: its coat, and its form's portrait.
            const coat = portraitCoatOf(spriteVariantFor(who));
            return {
                text: String(this.trans.instant(key)),
                speaker: {
                    dexNo: who.dexNo,
                    name: this.storyState.speciesName(who.species),
                    emotion,
                    ...(portraitCoatKey(coat) ? { variant: coat } : {}),
                },
            };
        };
        // #5072 R42: the pair are rattled by the post and say what little they know
        // (Alakazam's "silence spreads", the guild's W-4), without solving it.
        return [
            line('story.act1.wrongness1.partner.1', partner, 'Surprised'),
            ...(hero ? [line('story.act1.wrongness1.hero.1', hero, 'Worried')] : []),
            line('story.act1.wrongness1.partner.2', partner, 'Worried'),
            line('story.act1.wrongness1.partner.3', partner, 'Worried'),
            line('story.act1.wrongness1.partner.4', partner, 'Determined'),
        ];
    }

    /**
     * A notice's button (doc 70 item 15, #6490): the board hands itself to
     * the notice's beat, through the same handoff as the wrongness reply.
     * The beat's scene (`BOARD_BEAT_SCENES`) plays once the board has closed;
     * when it says the beat happened, the director records it as played at
     * its home. A pay scene takes its own fee; the board never does.
     */
    protected async playNoticeAction(note: BoardNoticeView): Promise<void> {
        const action = note.action;
        if (!action || this.noticeActionRequested() || this.closed() || this.destroyRef.destroyed) return;
        this.noticeActionRequested.set(true);
        await this.handOffBoard<{ scene: BoardBeatScene; due: DueStoryBeat }>(
            'board/notice-action',
            async owns => {
                const scene = this.boardBeatScenes.get(action.beat);
                if (!scene) return null;
                const due = await this.storyDirector.dueBeat(action.beat);
                return owns() && due ? { scene, due } : null;
            },
            async (handoff, { scene, due }) => {
                const happened = await scene({ beat: action.beat, kind: action.kind, owns: handoff.owns, say: handoff.say });
                if (happened && handoff.owns()) await this.storyDirector.played(due, handoff.owns);
            },
        );
    }

    /**
     * A notice shows its button only while its beat has a scene that can
     * play from here (`BoardBeatScene.playableHere`) and is due.
     */
    private async noticeActionReady(action: NoticeAction): Promise<boolean> {
        const scene = this.boardBeatScenes.get(action.beat);
        if (!scene || scene.playableHere?.() === false) return false;
        return (await this.storyDirector.dueBeat(action.beat)) !== null;
    }

    /**
     * Hands the board to a story over the scene it was opened on (A1-8's
     * Partner reply, a notice's beat), keeping the visit's scene and save
     * epochs safe throughout:
     *
     * 1. `prepare` runs while the board is still open, and a null answer
     *    leaves the board where it is.
     * 2. The board closes, and `play` runs after it has, unless the visit
     *    was lost meanwhile or another dialog took the screen.
     * 3. A scene change, a save swap or an account change retires the
     *    handoff at once: `owns()` goes false and the one story box the
     *    handoff opened is closed. A box opened by anyone else is never
     *    touched.
     */
    private async handOffBoard<T>(
        where: string,
        prepare: (owns: () => boolean) => Promise<T | null>,
        play: (handoff: BoardHandoff, prepared: T) => Promise<void>,
    ): Promise<void> {
        const visit = this.captureWrongnessVisit();
        if (!visit || !visit.owns()) return;
        let handedOff = false;
        let retired = false;
        let response: DialogRef<StoryTextResult, StoryTextDialogComponent> | undefined;
        let responseOpen = false;
        let epochObserver: EffectRef | undefined;
        let responseClose: Subscription | undefined;
        let releaseDestroy: (() => void) | undefined;
        const owns = () => !retired && visit.owns() &&
            (handedOff || (!this.closed() && !this.destroyRef.destroyed));
        const retire = () => {
            const firstRetirement = !retired;
            retired = true;
            // Close only this response: a replacement dialog never belongs to us.
            if (firstRetirement && responseOpen) response?.close();
            visit.events.off('shutdown', retire);
            visit.events.off('destroy', retire);
            responseClose?.unsubscribe(); responseClose = undefined;
            epochObserver?.destroy(); epochObserver = undefined;
            releaseDestroy?.(); releaseDestroy = undefined;
        };
        visit.events.once('shutdown', retire);
        visit.events.once('destroy', retire);
        releaseDestroy = this.destroyRef.onDestroy(() => { if (!handedOff) retire(); });
        // The root-owned observer survives ONLY the deliberate board-to-story handoff.
        // A scene change and real save/account epochs invalidate it; finally always disposes it.
        epochObserver = effect(() => { this.sceneService.currentScene(); if (!owns()) retire(); }, {
            injector: this.environmentInjector, manualCleanup: true,
        });
        const say = async (lines: (string | StoryLine)[]): Promise<StoryTextResult | null> => {
            if (!owns() || this.dialogService.hasOpenDialogs()) return null;
            const opened = this.dialogService.open<StoryTextDialogComponent, StoryTextData, StoryTextResult>(
                StoryTextDialogComponent, { data: { lines }, disableClose: true,
                    backdropClass: 'cdk-overlay-transparent-backdrop' });
            response = opened;
            responseOpen = true;
            responseClose?.unsubscribe();
            responseClose = opened.closed.subscribe(() => { responseOpen = false; });
            const finished = firstValueFrom(opened.closed, { defaultValue: undefined });
            // A synchronous allocation callback can retire the scene while opening.
            if (!owns()) opened.close();
            const result = await finished;
            return owns() ? (result ?? {}) : null;
        };
        try {
            if (!owns()) return;
            const prepared = await prepare(owns);
            if (!owns() || prepared === null) return;
            // Subscribe before close: CDK destroys the component BEFORE closed emits.
            const boardClosed = firstValueFrom(this.dialogRef.closed);
            handedOff = true;
            this.dialogRef.close();
            await boardClosed;
            if (!owns() || this.dialogService.hasOpenDialogs()) return;
            await play({ owns, say }, prepared);
        } catch (error) {
            this.crashReports.reportRejection(where)(error);
        } finally {
            retire();
        }
    }

    /**
     * A1-8 (doc 15): the board learns to lie. After dungeon 6 unlocks, one
     * board visit shows an escort-home request; the NEXT visit shows its
     * cancellation ("the road isn't anywhere anymore"); then it's gone,
     * unfulfilled — the request is a NOTE, never an acceptable mission.
     * `act1.wrongness-1` records that the cancellation was DISPLAYED (the
     * payoff needs the chance to have seen it, not proof it was read).
     *
     * The board is a story moment (`station` / `board`, doc 35 §2.1), raised
     * behind its own dungeon-6 gate — the registry cannot express that gate
     * and says so, so the board stays its authority.
     */
    private async initWrongness(): Promise<void> {
        const visit = this.captureWrongnessVisit();
        const owns = () => visit !== null && visit.owns() && !this.closed() && !this.destroyRef.destroyed;
        if (!owns() || this.progress.highestUnlockedIndex() < 6) return;
        const { due } = await this.storyDirector.moment({ kind: 'station', where: 'board' }, owns);
        if (!owns()) return;
        // The board is home to other beats too (a notice's, doc 70 item 15):
        // those play from their notice's button, never from this note.
        const home = due?.delivery === 'home' && WRONGNESS_BEATS.has(due.beat.id) ? due : null;
        const beat = home?.beat.id ?? (await this.wrongnessBeatWithoutDirector());
        if (!owns()) return;
        switch (beat) {
            case 'act1.wrongness-posted':
                this.wrongnessNote.set(this.trans.instant('story.act1.wrongness1.post'));
                break;
            case 'act1.wrongness-1':
                this.wrongnessNote.set(this.trans.instant('story.act1.wrongness1.cancel'));
                break;
            default:
                return;
        }
        if (home?.beat.id === beat) await this.storyDirector.played(home, owns);
        else await this.storyState.markBeat(beat, owns);
        if (owns() && beat === 'act1.wrongness-1') this.wrongnessCancellationReady.set(true);
    }

    /**
     * The note the board posts whether or not the director hands it out.
     *
     * The director is silent here in two cases the board is not: the
     * registry's stand-in gate for the posting (`act1.vignette-bell`, the
     * nearest thing to "dungeon 6 is open" it can write) has not played, or
     * Act 1 is already complete — a complete campaign offers nothing, and
     * neither wrongness beat is required. Kept until the owner says which is
     * meant.
     */
    private async wrongnessBeatWithoutDirector(): Promise<string | null> {
        if (await this.storyState.hasBeat('act1.wrongness-1')) return null;
        if (await this.storyState.hasBeat('act1.wrongness-posted')) return 'act1.wrongness-1';
        return 'act1.wrongness-posted';
    }

    /**
     * Open jobs, filtered to dungeons I've unlocked (doc 05 §4 rule 2) and
     * excluding my own SOS posts — someone ELSE has to rescue your team.
     * The server also filters and rejects self-claims; this keeps them off
     * the list even against an older API.
     */
    private async loadRescues(): Promise<void> {
        if (!this.auth.isSignedIn()) return;
        const [jobs, mine] = await Promise.all([
            this.rescueService.listOpen(),
            this.rescueService.listMine(),
            // Doc 21 §3.4's one client line: the filter asks whether THIS
            // dungeon is open, not whether its index is under a bound. Under
            // a web the bound is meaningless — you can have dungeon 40 open
            // without 20 — and `isUnlocked(id)` is both stricter and correct.
            // (api-time keeps its `dungeonIndex > highestUnlocked` check; the
            // bound is maintained as `max(index over unlockedIds)`, so it
            // degrades from a rule into a permissive sanity check and needs
            // no server change.)
            this.progression.refresh(),
        ]);
        if (this.closed()) return;
        this.mineJobs.set(mine);
        const myJobIds = new Set(mine.map(j => j.id));
        this.rescueJobs.set(
            jobs.filter(j => !myJobIds.has(j.id) && this.progress.isUnlocked(j.dungeonId)),
        );
        // The emblem those rows wear is the player's own guild's. Asked for
        // only when a row needs it; without an answer the words stand alone.
        if (this.guilds.myGuild() === null && this.rescueJobs().some(rescueFromGuildmate)) void this.guilds.loadMine();
    }

    /** One shared notice for every job type blocked by a run parked in the job's own dungeon, which it names. */
    private expeditionNotice({ dungeonId }: Pick<Mission, 'dungeonId'>): string {
        return this.t('story.board.notice.expedition', { dungeon: this.dungeonName(dungeonId) });
    }

    /** …and one for the mission cap, which `acceptMission` enforces. */
    private fullNotice(): string {
        return this.t('story.board.notice.full', { count: BOARD.maxAcceptedMissions });
    }

    /** …and one for the player-rescue cap inside it (`BOARD.maxAcceptedRescues`). */
    private rescuesFullNotice(): string {
        return this.t('story.board.notice.rescues-full', { count: BOARD.maxAcceptedRescues });
    }

    /** Claim locks the job server-side, then rides the mission runtime. */
    protected async claimRescue(job: RescueJob): Promise<void> {
        if (this.claimingRescue) return;
        this.claimingRescue = true;
        try {
            await this.settleRescueClaim(job);
        } finally {
            this.claimingRescue = false;
        }
    }

    /**
     * Ask the server for the claim. It judges the dungeon by the last save it
     * stored, so an SOS in a dungeon that opened since then is refused until
     * the next push (production, 2026-12-31: ten presses, ten 403s). On that
     * refusal alone the save is pushed once and the claim sent once more; the
     * second answer stands, whatever it is. `unsynced`: the push did not land
     * in time, so nothing more was sent. Null: the board closed, or the
     * account changed, during the push, and a claim nobody is waiting for is
     * not taken.
     */
    private async claimOnSyncedSave(jobId: number): Promise<RescueClaimResult | { kind: 'unsynced' } | null> {
        const account = this.auth.accountVersion;
        const first = await this.rescueService.claimOutcome(jobId);
        if (first.kind !== 'gone' || !first.beyondUnlocks) return first;
        const landed = await within(this.sync.pushSnapshot(), BOARD.claimPushWaitMs, false);
        if (this.closed() || this.auth.accountVersion !== account) return null;
        return landed ? this.rescueService.claimOutcome(jobId) : { kind: 'unsynced' };
    }

    /** One claim, start to finish. Re-entered only via `claimRescue`. */
    private async settleRescueClaim(job: RescueJob): Promise<void> {
        // Check the team, the expedition and capacity BEFORE locking the job for everyone else
        const parked = await this.db.listRunStates();
        if (teamAwaitingRescue(parked)) {
            this.notice.set(this.t(TEAM_AWAITING_RESCUE_KEY));
            return;
        }
        if (parkedRunBlocksJob(parked, job.dungeonId)) {
            this.notice.set(this.expeditionNotice(job));
            return;
        }
        const active = (await this.save.getMissions()).filter(holdsJobPlace);
        if (active.length >= BOARD.maxAcceptedMissions) {
            this.notice.set(this.fullNotice());
            return;
        }
        if (countActiveRescues(active) >= BOARD.maxAcceptedRescues) {
            this.notice.set(this.rescuesFullNotice());
            return;
        }
        const outcome = await this.claimOnSyncedSave(job.id);
        if (outcome === null) return;
        if (outcome.kind === 'unsynced') {
            // "The guild could not be reached, so nothing changed. Try again."
            this.notice.set(this.t('story.rescue.release-unavailable'));
            return;
        }
        if (outcome.kind !== 'claimed') {
            // A rescuer who gave this SOS up is its barred last claimer.
            this.notice.set(this.t(outcome.kind === 'gone' && outcome.barred ? 'story.rescue.claim-barred' : 'story.board.notice.claim-failed'));
            await this.loadRescues();
            return;
        }
        // A claim's answer may not carry `rewardClaimed` (the board and
        // `/mine` rows do), so the board row's word stands in for a missing
        // one: a shared SOS already paid out is accepted as points only.
        const claimed = { ...outcome.job, rewardClaimed: outcome.job.rewardClaimed ?? job.rewardClaimed };
        const result = await this.save.acceptMission(rescueJobToMission(claimed));
        if (result === 'full' || result === 'rescues-full' || result === 'expedition') {
            this.notice.set(
                result === 'expedition'
                    ? this.expeditionNotice(job)
                    : result === 'rescues-full'
                      ? this.rescuesFullNotice()
                      : this.fullNotice(),
            );
            return;
        }
        this.notice.set(this.t('story.board.notice.rescue-claimed', { dungeon: this.dungeonName(job.dungeonId) }));
        await Promise.all([this.refresh(), this.loadRescues()]);
    }

    protected asMission(doc: PmdMissionDoc): Mission {
        return doc.missionJson as unknown as Mission;
    }

    /** Accept a story quest: intro dialogue, then the shared mission runtime. */
    protected async acceptStory(quest: StoryQuestDef): Promise<void> {
        const result = await this.storyQuestService.accept(quest);
        this.notice.set(this.storyQuestService.notice(result, quest));
        await this.refresh();
    }

    protected async accept(mission: Mission): Promise<void> {
        const result = await this.save.acceptMission(mission);
        this.notice.set(
            result === 'accepted'
                ? this.t('story.board.notice.accepted')
                : result === 'expedition'
                  ? this.expeditionNotice(mission)
                  : result === 'full'
                    ? this.fullNotice()
                    : result === 'rescues-full'
                      ? this.rescuesFullNotice()
                      : this.t('story.board.notice.already-accepted'),
        );
        await this.refresh();
    }

    protected async abandon(doc: PmdMissionDoc): Promise<void> {
        await this.save.abandonMission(doc.id);
        this.notice.set(this.t('story.board.notice.abandoned'));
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
        if (this.claiming().has(doc.id)) return;
        this.claiming.update(ids => new Set(ids).add(doc.id));
        try {
            await this.settleClaim(doc);
        } catch (error) {
            // Said, not only reported: the job is still on the list, and a
            // button that did nothing gives the player nothing to go on.
            this.crashReports.reportRejection('board/turn-in')(error);
            this.notice.set(this.t('story.turn-in-summary.failed'));
        } finally {
            this.claiming.update(ids => {
                const next = new Set(ids);
                next.delete(doc.id);
                return next;
            });
            // Every outcome writes its own notice; one that ended without a
            // word (the board closed under it) must not leave "waiting" up.
            if (this.notice() === this.t('story.board.turn-in.pending')) this.notice.set('');
        }
    }

    /**
     * A rescue turn-in the server refused. Only a rescue lost for good is
     * abandoned: a withdrawn SOS, a lapsed claim on a job no longer open, or
     * one the rescuer chose to let go. `rescue-too-soon` keeps the claim, and
     * a lapsed claim the server gives again (`offerRescueReclaim`) is too new
     * to confirm; both leave the job completed here while the confirmer asks
     * on, and the square turns it in. A new claim lapses after 20 minutes, so
     * without that asking a rescuer who came back later had to claim the same
     * rescue again every time (reported 2026-12-26).
     */
    private async settleRescueRefusal(
        doc: PmdMissionDoc,
        jobId: number,
        result: Exclude<RescueCompletionResult, { kind: 'success' }>,
    ): Promise<void> {
        const say = (key: string): void => { this.notice.set(String(this.trans.instant(key))); };
        if (result.kind === 'unavailable') { say(result.signedOut ? 'story.rescue.turn-in-signed-out' : 'story.rescue.unavailable'); return; }
        if (result.code === 'rescue-too-soon') { say('story.rescue.too-soon'); return; }
        const outcome = result.code === 'claim-expired'
            ? await offerRescueReclaim({
                rescue: this.rescueService,
                dialogs: this.dialogService,
                jobId,
                teamName: this.clientName(this.asMission(doc)),
                t: (key, params) => String(this.trans.instant(key, params)),
                alive: () => !this.closed(),
            })
            : 'gone';
        if (outcome === 'reclaimed') {
            void this.rescueConfirm.reclaimed(jobId).catch(this.crashReports.reportRejection('board/rescue-reconfirm'));
        }
        if (outcome === 'stale') return;
        if (outcome === 'reclaimed' || outcome === 'unavailable') {
            say(outcome === 'reclaimed' ? 'story.rescue.reclaimed' : 'story.rescue.reclaim-unavailable');
            return;
        }
        say(result.code === 'rescue-withdrawn' ? 'story.rescue.rescue-withdrawn'
            : outcome === 'gone' ? 'story.rescue.claim-taken' : 'story.rescue.claim-expired');
        await this.save.abandonMission(doc.id);
    }

    /**
     * One mission turn-in, start to finish. Re-entered only via `claim`.
     * `MissionTurnInService` decides and pays (doc 82 §6); the board confirms
     * a board rescue first, and shows whatever the turn-in came to.
     */
    private async settleClaim(doc: PmdMissionDoc): Promise<void> {
        const mission = this.asMission(doc);
        // On a hanging network the server's word can take
        // `BOARD.completeTimeoutMs`, so the player is told the turn-in is on
        // its way (the status region speaks it) and the row's button says so
        // until the outcome replaces it.
        const asking = (): void => this.notice.set(this.t('story.board.turn-in.pending'));
        let rescue: ConfirmedRescue | undefined;
        const jobId = rescueJobIdFrom(doc.id);
        if (jobId !== null) {
            // Through the confirmer: a too-soon keeps being asked in the
            // background, and the square turns the job in once it is confirmed.
            asking();
            const result = await this.rescueConfirm.confirm(jobId);
            if (this.closed()) return;
            if (result.kind !== 'success') {
                await this.settleRescueRefusal(doc, jobId, result);
                if (this.closed()) return;
                await this.refresh();
                return;
            }
            // The poster's thank-you offer is paid from the COMPLETION's copy
            // of the job, the server's word at the moment of the rescue, not
            // from what the board said when this was claimed. A shared SOS
            // another rescuer reached first, or a rescuer past their own
            // daily limit (`rewardLeft`): this completion won the rescue
            // points alone. Past the pair caps (#6390):
            // the rescue counts, the rank points do not.
            const pointsOnly = result.reward === 'points-only';
            const rpWithheld = rescuePointsWithheld(result.job);
            rescue = {
                mission: rescueMissionAsPaid(mission, rpWithheld),
                bonusItem: pointsOnly ? null : rescueOfferPaid(result.job),
                pointsOnly,
                rewardLeft: rescueRewardLeft(result.job),
                rpWithheld,
                postCredit: result.job.postCredit,
            };
            // Today's limit on goods from other players has no room for the
            // offered item (doc 100 §4.8): the job stays finished, and turns
            // in on a later day.
            if (rescue.bonusItem && (await this.partyGoods.refresh()) < 1) {
                if (this.closed()) return;
                this.notice.set(this.t('story.board.notice.goods-limit', {
                    item: this.itemLabel(rescue.bonusItem),
                    max: BALANCE.partyGoods.itemsPerDay,
                }));
                return;
            }
        }
        const outcome = await this.turnIns.turnIn(doc, { via: 'board', asking, rescue });
        switch (outcome.kind) {
            case 'expired':
                if (this.closed()) return;
                this.notice.set(this.t('story.board.expired.turn-in'));
                await this.refresh();
                return;
            case 'egg-unreadable':
                this.notice.set(this.t('story.board.egg.unreadable'));
                return;
            case 'already-turned-in':
                this.notice.set(this.t('story.board.notice.already-turned-in'));
                await this.refresh();
                return;
            case 'paid':
                await this.showPaid(mission, outcome);
                return;
        }
    }

    /**
     * A paid turn-in, as the board shows it: the notice line, the make-room
     * step, the reward scene (a story quest's outro inside it) and the
     * rank-ups. Everything is paid already; nothing here pays.
     */
    private async showPaid(mission: Mission, paid: TurnInPaid): Promise<void> {
        const { payment, pointsOnly, rewardLeft, rpWithheld, quest } = paid;
        const { itemNames, crossed } = payment;
        const reward = { money: mission.reward.money, rp: mission.reward.rp };
        const limitLine = rescueLimitLine(paid, reward.rp, (key, params) => this.t(key, params));
        this.notice.set(
            (rpWithheld
                ? `${itemNames.length
                    ? this.t('story.board.notice.claimed-items-only', { items: itemNames.join(' + ') })
                    : this.t('story.board.notice.rescue-confirmed')} ${this.t('story.board.notice.rp-withheld')}`
                : limitLine
                ? limitLine
                : pointsOnly
                ? this.t('story.board.notice.claimed-points-only', { rp: reward.rp })
                : itemNames.length
                ? this.t('story.board.notice.claimed-items', { ...reward, items: itemNames.join(' + ') })
                : this.t('story.board.notice.claimed', reward)) +
                this.creditLine(paid) +
                this.eggReceiptLine(payment.egg),
        );

        // Make-room step BEFORE the reward scene (owner, 2026-09-12): the
        // case he hit is a reward handed over inside a cutscene he could not
        // skip, so the "discard or leave it" panel has to come first.
        // Anything that fitted was already placed silently and this is a
        // no-op; a grant the player leaves undecided stays owed for the hub
        // drain, so the scene below plays either way.
        await this.grants.drain({ interactive: true });
        await this.refresh();

        // The reward scene (owner briefs 2026-10-13 and 2026-12-19): the
        // client steps up, thanks the team and hands over what was paid
        // above — a story quest's outro is read inside it, and a daily job
        // plays one too, as the square's arrival does. Everything is
        // already paid, so the scene grants nothing. The board closes first,
        // because the scene is staged on the map behind it.
        // `{{nib}}` and the cast's names, which A3-4b's outros say.
        const outro = quest ? this.storyQuestService.lines(quest.outro, await this.storyQuestService.lineParams()) : undefined;
        const scene = claimRewardScene(
            { ...paid.mission, reward: { ...paid.mission.reward, bonusItem: paid.bonusItem ?? undefined } },
            outro,
            itemId => this.itemLabel(itemId),
            { pointsOnly, rewardLeft, rpWithheld, treasure: paid.treasure, dust: paid.dust },
        );
        this.dialogRef.close();
        await this.rewardScene
            .play(scene)
            .catch(this.crashReports.reportRejection('board/reward-scene'));
        // The board is closed by now and took its notice with it, so the
        // reason there was no item gets a box, as on arrival.
        if (limitLine) {
            await this.rewardScene
                .play({ thankers: [], narration: [limitLine], rewards: [] })
                .catch(this.crashReports.reportRejection('board/rescue-limit'));
        }

        void this.afterScreens(crossed, paid.recruit);
    }

    /**
     * The rank-ups, then a rescued Pokémon's ask (`BoardRecruitOfferService`,
     * owner 2026-12-21: "It should ask to join the team after the turn-in"):
     * every turn-in screen is done before the client asks.
     */
    private async afterScreens(crossed: TurnInPaid['payment']['crossed'], recruit: TurnInPaid['recruit']): Promise<void> {
        await this.payout.showRankUps(crossed).catch(this.crashReports.reportRejection('board/rank-up'));
        if (recruit) await this.recruitOffers.ask(recruit).catch(this.crashReports.reportRejection('board/recruit'));
    }

    /** What the turn-in paid into the vault, or why nothing, led by a space, or '' (`turn-in-lines.ts`). */
    private creditLine(paid: TurnInPaid): string {
        const line = turnInCreditLine(paid, (key, params) => this.t(key, params));
        return line ? ` ${line}` : '';
    }

    /** The turn-in receipt's Egg sentence, led by a space, or '' (`turn-in-lines.ts`). */
    private eggReceiptLine(receipt: EggReceipt | null): string {
        const line = eggReceiptLine(receipt, (key, params) => this.t(key, params));
        return line ? ` ${line}` : '';
    }

    /**
     * What the rows need to show an Egg notice (doc 91 §3.1, §3.4): the spawn
     * tables, and whether the player already holds an Egg. Read only when a
     * notice on the board is one `boardEgg` picks, so a board with none never
     * fetches the tables. A failure is reported and leaves the "???" off.
     */
    private async readEggs(): Promise<void> {
        const shown = [...(this.missions() ?? []), ...this.accepted().map(doc => this.asMission(doc))];
        if (!shown.some(mission => boardEgg(mission))) return;
        await Promise.all([
            this.spawnTables.load().catch(this.crashReports.reportRejection('board/egg-tables')),
            this.eggs
                .waiting()
                .then(egg => this.holdingEgg.set(egg !== null))
                .catch(this.crashReports.reportRejection('board/egg-held')),
        ]);
    }

    private async refresh(): Promise<void> {
        // Board jobs whose turn-in window closed come off the list before it
        // is read, and the player is told how many went.
        const expired = await this.save.expireBoardMissions(this.serverClock.gameDay());
        if (expired.length > 0) {
            const line = expired.length === 1
                ? this.t('story.board.expired.one')
                : this.t('story.board.expired.many', { count: expired.length });
            this.notice.update(current => (current ? `${current} ${line}` : line));
        }
        const missions = await this.save.getMissions();
        const view = missionBoardView(missions, this.serverClock.gameDay());
        this.accepted.set(view.active);
        this.acceptedIds.set(view.taken);
        this.claimedIds.set(view.claimed);
        this.turnedIn.set(view.turnedIn);
        this.claimRecords.set(new Map(
            missions.flatMap(doc => (doc.status === 'claimed' && doc.claim ? [[doc.id, doc.claim] as const] : [])),
        ));

        // Story availability: the tutorial rescue finished or skipped, the
        // target dungeon unlocked, then rank, flags, prior quests, and any
        // genuinely separate clear prerequisite.
        const [profile, progress] = await Promise.all([
            this.save.getProfile(),
            this.db.getProgress(),
        ]);
        let unlockedIds = progress.unlockedIds ?? progress.clearedIds;
        try {
            unlockedIds = [...(await this.progression.refresh()).dungeons];
        } catch {
            // A read-only board should still render against the persisted
            // unlock set if progression refresh cannot complete this frame.
        }
        const storyIds = (prefixStatus: (m: PmdMissionDoc) => boolean) =>
            missions
                .filter(m => m.id.startsWith('story-') && prefixStatus(m))
                .map(m => m.id.replace(/^story-/, ''));
        const beats = storyBeatIds(profile.story);
        this.storyQuests.set(
            availableStoryQuests({
                tutorialSettled: tutorialSettled(profile.story),
                clearedIds: progress.clearedIds,
                unlockedIds,
                rankTier: rankForRp(profile.rankPoints).tier,
                storyFlags: profile.storyFlags,
                beats,
                claimedQuestIds: storyIds(m => m.status === 'claimed'),
                acceptedQuestIds: storyIds(m => m.status !== 'claimed'),
                board: this.home,
            }),
        );
        // No daily jobs are pinned to a place's own board.
        if (!this.placeBoard) {
            const reached = dungeonsInReach({ beats, clearedIds: progress.clearedIds, unlockedIds });
            this.missions.set(await this.townRecords.postDailyJobs(reached, missions.map(doc => doc.id)));
        }
        // Not awaited: the tables are a lazy chunk, and the rest of the board
        // need not wait for it. The rows pick the "???" up when it lands.
        void this.readEggs();
    }

    protected dungeonName(id: string): string {
        return dungeonNameById(key => this.t(key), id) ?? id;
    }

    /** "B3F": the floor the job is staged on in that dungeon (`missionFloorFor`). */
    private jobFloor(mission: Pick<Mission, 'dungeonId' | 'targetFloor'>): string {
        const def = getDungeonById(mission.dungeonId);
        return this.t('story.board.floor', {
            floor: def ? missionFloorFor(mission.targetFloor, def.floors) : mission.targetFloor,
        });
    }

    /** A mission's client as the player reads it (rescue codes store English). */
    private clientName(mission: Mission): string {
        return localizeMissionClient(mission.client, (key, params) => this.t(key, params));
    }

    /** The job's title (`mission-title.ts`, shared with the square's turn-in summary). */
    protected missionTitle(mission: Mission): string {
        return missionTitle(mission, (key, params) => this.t(key, params));
    }
}
