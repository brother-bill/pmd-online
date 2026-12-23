import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    InjectionToken,
    Injector,
    afterNextRender,
    computed,
    effect,
    inject,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import type { Provider } from '@angular/core';
import { FRIENDS_DIALOG } from '../../../../../core/dialogs/friends.dialog';
import { provideDialog } from '../../../../../core/services/dialog/dialog-key';
import { AuthFlowHostService } from '../../../../../core/services/auth/auth-flow-host.service';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { HomeVisitRequestService } from '../../../services/home-visit-request.service';
import { FRIEND_PLOT_CONFIG } from '@singularity/pmd-contracts';
import type { BlockedPlayer, Friend, FriendRequest, PlayerCard } from '@singularity/pmd-contracts';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdTabStripComponent } from '../../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import { PmdCursorListDirective } from '../../../../../shared/components/cursor-list/pmd-cursor-list.directive';
import { PmdCursorRailComponent } from '../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdCursorRowDirective } from '../../../../../shared/components/cursor-list/pmd-cursor-row.directive';
import { HomeService } from '../../../services/home.service';
import type { HomeDirectoryEntry } from '../../../services/home.service';
import { HomeVisitStore } from '../../../services/home-visit.store';
import { getModelHome } from '../../../config/model-homes';
import type { VisitTarget } from '../../../services/home-visit.store';
import { PartySessionService } from '../../../../multiplayer/services/party-session.service';
import { PmdAuthService } from '../../../../../core/services/auth/pmd-auth.service';
import { HOME_VISIBILITIES } from '../../../../../shared/lib/home-snapshot/home-snapshot';
import type { HomeVisibility } from '../../../../../shared/lib/home-snapshot/home-snapshot';
import { HOME_TIERS, clampHomeTier } from '../../../../../shared/config/home.config';
import { rankBadgeView } from '../../../../../shared/config/rank.config';
import type { RankBadgeView } from '../../../../../shared/config/rank.config';
import { RankBadgeComponent } from '../../../../../shared/components/rank-badge/rank-badge.component';
import { PlayerBadgesComponent } from '../../../../../shared/components/player-badges/player-badges.component';
import { cardBadges, playerBadgesOf, type PlayerBadgeView } from '../../../../../shared/lib/player-badges/player-badges';
import { AutoScrollOverflowDirective } from '../../../../../shared/directives/auto-scroll-overflow.directive';
import { ChatService } from '../../../../multiplayer/services/chat.service';
import { FriendMessagesService } from '../../../../multiplayer/services/friend-messages.service';
import { FriendsService } from '../../../../multiplayer/services/friends.service';
import type { FriendsActionResult, FriendsOutcome } from '../../../../multiplayer/services/friends.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { FriendActionComponent, friendCardName } from '../../../../multiplayer/ui/dialog/friend-action/friend-action.component';
import { FriendPlotsService } from '../../../services/friend-plots.service';
import type { MyDeed } from '../../../services/friend-plots.service';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { SpeciesArtCache } from '../../../../../shared/components/species-art-note/species-art-cache';
import { speciesPortrait } from '../../../../../shared/lib/portraits/species-portrait';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';

/**
 * The road sign (design doc 22 §6, T2c): "Visit — <team name>".
 *
 * Three tabs:
 *  - **Directory** — party members standing on the road right now (a LIVE
 *    visit, doc 22 §6.1) pinned above the public homes the server knows
 *    about (doc 22 §6.2).
 *  - **Friends** — doc 19 §4's account friends (`FriendsService`): requests
 *    waiting on me, then accepted friends (a card is a visit to their home,
 *    friends-only doors included), then requests waiting on them. Data-driven
 *    off `HomeService.friendsAvailable`. Signed out, loading, unreachable and
 *    empty are four different lines, never one; a failed load keeps a Retry.
 *    Under the list, **My deeds** (doc 22 §6.4, ticket #2018): each friend
 *    plot this account holds, by host, slot and decoration permission,
 *    with Visit (arrive at its sign), Pack up and Give up deed. Neither
 *    exit needs a visit, so a private host cannot trap a deed.
 *  - **Model homes** — the three authored neighbours (doc 22 §3.1). Always
 *    available, no network, no account, no failure mode.
 *
 * **The offline face is the default, not the error path** (doc 19 §7). With
 * the API down the Directory tab reads "The road is quiet today." and shows
 * the model homes; a guest sees the same list plus an invitation to sign in.
 * There is no spinner state that can strand a player and no error dialog.
 *
 * ## One windowed list, three tabs (doc 29 §7a / §7b)
 *
 * A row is a card with ONE button on it, so this is an `appPmdCursorList`
 * rather than an Aria grid; the window is measured (`pageSize="auto"`), an
 * `app-pmd-cursor-rail` replaces the bar, and the frame declares
 * `scroll="none"`.
 *
 * The Directory tab used to render TWO lists — live peers under one heading,
 * public homes under another. They are one list now, live rows pinned first,
 * and the live ones still say so on their own detail line. Two windowed
 * lists would have meant two 44px rails for a section that is empty unless a
 * teammate happens to be standing on the road; storage pays that price
 * because both of its lists always have contents, and this one does not.
 *
 * ## The selected card's actions
 *
 * A card stays ONE button. What else can be done with the selected card —
 * Add friend, Accept / Decline, Message, Remove friend, Block, Unblock —
 * lives in an action area
 * BELOW the list, with focus of its own, rather than as a second button
 * inside a list row. Only a canonical account card ever gets one: a live
 * peer, a model home and my own card have none, and nothing is guessed from
 * a team name. Remove asks first (`DialogService.confirm`, Cancel focused),
 * and what it captured — account, dialog, the friend — is checked again
 * after the answer, after the DELETE and when the focus move it schedules
 * actually runs, so an account switch or a newer prompt in between wins.
 * Block (doc 84 §4.2) asks and checks the same way.
 *
 * ## Online, Message and Blocked (doc 84 §4)
 *
 * A friend a direct message would reach (`FriendMessagesService`'s
 * `onlineFriendIds`) opens their detail line with the word Online, inside
 * the card's one button and so in its accessible name, and gets Message,
 * which closes this dialog and opens the chat on them.
 *
 * The Friends tab's "Blocked players" button is a toggle (`aria-pressed`)
 * that swaps the one list for the players I have blocked, whose action is
 * Unblock. It swaps rather than adding a list under the friends: there may
 * be 200 of them, and a windowed-list dialog owns no scroller (doc 29 §7b).
 *
 * Blocking also mutes their pseudonym, the name they carry in Zosma: the
 * relay drops a blocked player's party invites only while it holds my
 * friends token, which it does not with "Friends can message me" off, and a
 * mute declines them always (`PartyInviteService`). Unblocking leaves the
 * mute, and says so.
 *
 * Row height is uniform WITHIN a tab, which is all a measured window needs:
 * directory rows are two lines, model rows are three (the authored
 * neighbours carry a blurb), and Friends rows are three (the player's
 * pseudonym) beside their leader's portrait. `blurb` is `string | null`
 * rather than an optional, so a model entry whose blurb key is missing
 * still renders the line and cannot make one row shorter than its
 * neighbours.
 *
 * ## Telling two Glaceon apart (#6113)
 *
 * Two players with the same leader read the same on a detail line, so every
 * Friends-tab row puts the account's pseudonym (`PlayerCard.alias`, the name
 * Zosma draws over a stranger's ghost) on its third line and the leader's
 * portrait at its start. A teamless card already shows the alias as its
 * name (`friendCardName`), so its third line is left empty rather than
 * repeating it. The portrait is decorative: the species is still named in
 * words on the detail line, and the slot keeps its size, empty, for a save
 * with no leader or a species with no art, so the rows keep one stride. The
 * Directory and Model homes tabs have no portrait slot at all.
 */

type VisitTab = 'directory' | 'friends' | 'model';

/**
 * Which face of this dialog is up. `sign` is the road sign at the camp
 * (opened directly by `PlotScene`, closing with what to walk into);
 * `friends` is the Escape menu's Friends list (`FRIENDS_DIALOG`, owner
 * 2026-12-02): the same Friends tab, the same rows and actions, alone,
 * titled Friends, with no tab strip and none of the sign's own footer
 * (the door's visibility, Go home). Its Visit is begun from wherever the
 * player stands (`HomeVisitRequestService`), so it closes with nothing.
 */
export type HomeVisitFace = 'sign' | 'friends';

/** The face this dialog opens on; absent is the road sign. Provided by `provideFriendsDialog`. */
export const HOME_VISIT_FACE = new InjectionToken<HomeVisitFace>('HOME_VISIT_FACE');

/** What the sign hands back: a house to walk into, or "take me home". */
export type HomeVisitResult = VisitTarget | { kind: 'home' };

/** What activating a card does: walk in, or hand over to the action area. */
type RowKind = 'visit' | 'incoming' | 'outgoing' | 'blocked';

/** Whose friends-tab state a scheduled callback was started under. */
interface ActionOwner {
    version: number;
    userId: number | null;
    epoch: number;
}

/** What Remove and Block each ask and send (`part`); the words are i18n keys. */
interface PartingAsk {
    title: string;
    body: string;
    confirm: string;
    cancel: string;
    send: () => Promise<FriendsActionResult>;
    /** What a success says, or null for the service's own outcome line. */
    done: string | null;
}

/** One card, whichever tab it came from (doc 29 §7b). */
interface VisitRow {
    key: string;
    kind: RowKind;
    /**
     * The canonical account card, when the row IS an account — the only
     * thing the action area will act on. Live peers and model homes: none.
     */
    card: Readonly<PlayerCard> | null;
    /** Resolved once per row — the card is the only rank marker it has. */
    badge: RankBadgeView | null;
    /** The account's badges (#6137), off its card: none for a row with no card. */
    badges: readonly PlayerBadgeView[];
    teamName: string;
    /** A friend a message would reach now: the word Online opens the detail line. */
    online?: boolean;
    detail: string;
    /**
     * The third line, or `null` when this TAB has none. Not optional: a tab
     * where one row skips the line has rows of two different heights, and a
     * measured window divides by ONE stride.
     */
    blurb: string | null;
    /**
     * The leader whose portrait opens the card. Only the Friends tab's rows
     * set it, and only they render the slot: `undefined` is no slot (the
     * Directory and Model homes tabs), `null` is the slot left empty (a save
     * with no party leader).
     */
    portraitSpecies?: string | null;
    /** Null for a request row: there is no home to walk into yet. */
    target: VisitTarget | null;
}

@Component({
    selector: 'app-home-visit-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, 
        PmdDialogFrameComponent,
        PmdTabStripComponent,
        PmdCursorListDirective,
        PmdCursorRowDirective,
        PmdCursorRailComponent,
        RankBadgeComponent,
        PlayerBadgesComponent,
        AutoScrollOverflowDirective,
        FriendActionComponent,
    ],
    template: `
        <app-pmd-dialog-frame [label]="t(titleKey)" scroll="none">
            <h2 class="title" pmdDialogHeader>{{ t(titleKey) }}</h2>

            <!-- The Friends face is the Friends tab alone: no strip, and the
                 panel is a plain region named by the dialog's own title. -->
            @if (!friendsFace) {
            <app-pmd-tab-strip
                class="tabs"
                pmdDialogHeader
                [tabs]="tabs()"
                [selected]="tab()"
                (selectedChange)="switchTab($event)"
                [ariaLabel]="t('story.home.visit.title')" />
            }

            <div
                class="tab-panel"
                [attr.role]="tabStrip() ? 'tabpanel' : null"
                [attr.id]="tabStrip()?.panelId(tab()) ?? null"
                [attr.aria-labelledby]="tabStrip()?.tabId(tab()) ?? null">
                @if (tab() === 'directory') {
                <h3 class="section-title">{{ t('story.home.visit.directory.title') }}</h3>
                @if (quiet()) {
                <p class="quiet" role="note">{{ t('story.home.visit.quiet') }}</p>
                }
                } @else if (tab() === 'model') {
                <p class="quiet" role="note">{{ t('story.home.visit.model.intro') }}</p>
                } @else if (tab() === 'friends' && listView() === 'ready' && listFailure()) {
                <!-- A refresh failed after a good load: the lists shown are
                     the last verified ones, and saying so beats hiding them. -->
                <p class="quiet" role="note">{{ t(blockedShown() ? 'story.friends.blocked.stale' : 'story.home.visit.friends.stale') }}</p>
                }

                <!-- ONE list for every tab. A card is one button, so this is
                     a cursor list and not a grid (doc 29 §7a). -->
                <div class="pane">
                    <ul
                        class="rows"
                        [appPmdCursorList]="rows()"
                        pageSize="auto"
                        #list="appPmdCursorList"
                        [ariaLabel]="listLabel()">
                        @for (slot of list.window(); track slot.item.key) { @let row = slot.item;
                        <li class="row" [appPmdCursorRow]="slot">
                            <button
                                type="button"
                                libGameBtn variant="secondary" class="card"
                                [attr.aria-current]="slot.active ? 'true' : null"
                                [attr.aria-disabled]="row.kind === 'outgoing' ? 'true' : null"
                                [attr.tabindex]="slot.active ? 0 : -1"
                                (pointerenter)="hoverRow($event, list, slot.index)"
                                (focus)="list.pointTo(slot.index)"
                                [class.has-portrait]="row.portraitSpecies !== undefined"
                                (click)="activate(row)">
                                <!-- Friends rows only: the leader's face, decorative
                                     (the detail line names the species). The slot
                                     keeps its size empty, so every row is one stride. -->
                                @if (row.portraitSpecies !== undefined) {
                                <span class="card-portrait" aria-hidden="true">
                                    @if (portraitUrl(row.portraitSpecies); as url) {
                                    <img [src]="url" alt="" />
                                    }
                                </span>
                                }
                                <span class="card-name" appAutoScrollLine>
                                    <app-rank-badge [rank]="row.badge" />
                                    {{ row.teamName }}
                                    <!-- Words inside the card's one button; what
                                         each means is in the actions below. -->
                                    <app-player-badges inline [badges]="row.badges" />
                                </span>
                                <span class="card-detail" appAutoScrollLine>@if (row.online) {<span class="online">{{ t('story.friends.online') }}</span> · }{{ row.detail }}</span>
                                <!-- Rendered whenever the TAB has blurbs, even
                                     if this entry's is empty: one short row
                                     among tall ones is a window that no longer
                                     matches the stride it measured. -->
                                @if (row.blurb !== null) {
                                <span class="card-blurb" appAutoScrollLine>{{ row.blurb }}</span>
                                }
                            </button>
                        </li>
                        } @empty {
                        <li class="row empty">{{ emptyMessage() }}</li>
                        }
                    </ul>
                    <app-pmd-cursor-rail [list]="list" />
                </div>

                <!-- The selected card's actions, OUTSIDE the list: a card is
                     one button, and this area takes focus of its own. -->
                <div class="under-list">
                @if (actionRow(); as row) {
                <div
                    class="row-actions"
                    role="group"
                    [attr.aria-label]="t('story.home.visit.friends.actions', { team: row.teamName })">
                    @if (row.kind === 'blocked') {
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action"
                        [attr.aria-label]="t('story.friends.block.unblock-name', { team: row.teamName })"
                        [attr.aria-disabled]="friends.isUnblockBusy(row.card.userId) ? 'true' : null"
                        (click)="unblock(row.card)">
                        {{ t('story.friends.block.unblock') }}
                    </button>
                    } @else if (row.kind === 'visit' && tab() === 'friends') {
                    @if (chat.canMessage(row.card.userId)) {
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action"
                        [attr.aria-label]="t('story.friends.message.name', { team: row.teamName })"
                        (click)="message(row.card)">
                        {{ t('story.friends.message.label') }}
                    </button>
                    }
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action"
                        [attr.aria-label]="t('story.home.visit.friends.remove.name', { team: row.teamName })"
                        [attr.aria-disabled]="parting() ? 'true' : null"
                        [attr.aria-describedby]="parting() ? 'pmd-visit-parting-reason' : null"
                        (click)="confirmRemove(row.card)">
                        {{ t('story.home.visit.friends.remove.label') }}
                    </button>
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action"
                        [attr.aria-label]="t('story.friends.block.name', { team: row.teamName })"
                        [attr.aria-disabled]="parting() ? 'true' : null"
                        [attr.aria-describedby]="parting() ? 'pmd-visit-parting-reason' : null"
                        (click)="confirmBlock(row.card)">
                        {{ t('story.friends.block.label') }}
                    </button>
                    @if (parting()) {
                    <span class="reason" id="pmd-visit-parting-reason">{{ t('story.friends.action.reason.busy') }}</span>
                    }
                    } @else {
                    <app-friend-action [card]="row.card" (outcome)="announce($event)" />
                    }
                    <app-player-badges class="row-badges" [badges]="row.badges" />
                </div>
                }
                <!-- On the actions' line, so it takes no height from the list. -->
                @if (tab() === 'friends' && signedIn()) {
                <button
                    type="button"
                    libGameBtn variant="secondary" class="action blocked-toggle"
                    [attr.aria-pressed]="blockedShown()"
                    (click)="toggleBlocked()">
                    {{ t('story.friends.blocked.title') }}
                </button>
                }
                </div>

                @if (tab() === 'friends') {
                @if (!signedIn()) {
                <!-- Friends need an account on both sides: say so, and offer
                     the way to get one, rather than a dead end. -->
                <button
                    type="button"
                    libGameBtn class="action sign-in-action"
                    (click)="signIn()">
                    {{ t('story.friends.menu.sign-in') }}
                </button>
                }
                @if (friendsRetry()) {
                <button
                    type="button"
                    libGameBtn variant="secondary" class="action retry"
                    [attr.aria-disabled]="listLoading() ? 'true' : null"
                    (click)="retryFriends()">
                    {{ t('story.home.visit.friends.retry') }}
                </button>
                }
                @if (signedIn() && !blockedShown()) {
                <!-- My deeds (doc 22 §6.4): the exits work without visiting,
                     so a host going private never traps a deed. -->
                <section class="deeds" data-slot="my-deeds" aria-labelledby="pmd-visit-deeds-title">
                    <h3 class="section-title" id="pmd-visit-deeds-title">{{ t('story.home.plots.deeds.title') }}</h3>
                    @if (plots.deeds(); as deeds) {
                    @if (plots.deedsFailure()) {
                    <p class="quiet" role="note">{{ t('story.home.plots.deeds.stale') }}</p>
                    }
                    <ul class="deed-list">
                        @for (deed of deeds; track deedKey(deed)) {
                        <li class="deed">
                            <span class="deed-name">{{ deedName(deed) }}</span>
                            <span class="deed-detail">{{ t(deed.mayDecorate ? 'story.home.plots.deeds.decorate-on' : 'story.home.plots.deeds.decorate-off') }}</span>
                            <div class="deed-actions" role="group" [attr.aria-label]="deedName(deed)">
                                <button
                                    type="button"
                                    libGameBtn variant="secondary" class="action"
                                    [attr.aria-label]="t('story.home.plots.visit.name', deedParams(deed))"
                                    (click)="visitDeed(deed)">
                                    {{ t('story.home.plots.visit.label') }}
                                </button>
                                <button
                                    type="button"
                                    libGameBtn variant="secondary" class="action"
                                    [attr.aria-label]="t('story.home.plots.pack-up.name', deedParams(deed))"
                                    [attr.aria-disabled]="deedBusy(deed) ? 'true' : null"
                                    (click)="packUpDeed(deed)">
                                    {{ t('story.home.plots.pack-up.label') }}
                                </button>
                                <button
                                    type="button"
                                    libGameBtn variant="secondary" class="action"
                                    [attr.aria-label]="t('story.home.plots.give-up.name', deedParams(deed))"
                                    [attr.aria-disabled]="deedBusy(deed) ? 'true' : null"
                                    (click)="giveUpDeed(deed)">
                                    {{ t('story.home.plots.give-up.label') }}
                                </button>
                            </div>
                        </li>
                        } @empty {
                        <li class="quiet">{{ t('story.home.plots.deeds.none') }}</li>
                        }
                    </ul>
                    } @else {
                    <p class="quiet">{{ t(plots.deedsLoading() ? 'story.home.plots.deeds.loading' : plots.deedsFailure()?.key ?? 'story.home.plots.deeds.unknown') }}</p>
                    @if (!plots.deedsLoading()) {
                    <button type="button" libGameBtn variant="secondary" class="action deeds-retry" (click)="retryDeeds()">
                        {{ t('story.home.visit.friends.retry') }}
                    </button>
                    }
                    }
                </section>
                }
                }

                @if (tab() === 'directory' && !signedIn()) {
                <p class="sign-in" role="note">{{ t('story.home.visit.sign-in') }}</p>
                }
            </div>

            <div class="footer" pmdDialogFooter>
                @if (!friendsFace) {
                <!-- Who may walk through MY house. A local save field, so it
                     works offline; only publishing needs the network. -->
                <fieldset class="visibility">
                    <legend>{{ t('story.home.visit.visibility.legend') }}</legend>
                    @for (option of visibilityOptions; track option) {
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="chip"
                        [attr.aria-pressed]="visibility() === option"
                        [class.active]="visibility() === option"
                        (click)="setVisibility(option)">
                        {{ visibilityLabel(option) }}
                    </button>
                    }
                </fieldset>

                @if (visitedOwner(); as owner) {
                <!-- The owner of the house I am standing in, by their card. -->
                <div class="visited">
                    <span class="visited-name">{{ t('story.home.visit.friends.visiting', { team: ownerName(owner) }) }}</span>
                    <app-friend-action [card]="owner" (outcome)="announce($event)" />
                    <app-player-badges class="row-badges" [badges]="visitedBadges()" />
                </div>
                }
                }

                <p class="notice" role="status">{{ notice() }}</p>

                @if (visiting() && !friendsFace) {
                <div class="actions">
                    <button type="button" libGameBtn variant="secondary" class="action" (click)="goHome()">
                        {{ t('story.home.visit.go-home') }}
                    </button>
                </div>
                }
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 440px;
                max-height: calc(min(85dvh, var(--pmd-dialog-room-h, 85dvh)) * var(--ui-dialog-zoom-inv, 0.3333));
            }

            .title {
                margin: 0 0 6px;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .tabs {
                display: block;
                margin-bottom: 6px;
            }

            .tab-panel {
                display: flex;
                flex-direction: column;
                flex: 1;
                min-height: 0;
            }

            /* The list's box, stated here rather than on the panel. A
               measured window must not be derived from the rows it measures
               (doc 29 §3.6) — that is circular and settles on one row — but
               *definite* is the whole requirement, and a definite pane keeps
               this sign the size of the question it asks. */
            .pane {
                display: flex;
                flex-direction: column;
                height: calc(260px * var(--ui-font-scale, 1));
                max-height: calc(48dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            .section-title {
                margin: 6px 0 3px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                color: var(--pmd-gold-bright);
            }

            .rows {
                list-style: none;
                margin: 0;
                padding: 0;
            }

            .row {
                margin-bottom: 3px;
            }

            /* The cursor's row, so the window's position reads without
               waiting for the focus ring on the card inside it. */
            .row.pmd-cursor-active .card {
                border-color: var(--pmd-gold);
                background: rgba(128, 216, 255, 0.18);
            }

            .row.empty {
                color: rgba(255, 255, 255, 0.75);
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                padding: 3px 8px;
            }

            /* Uniform by arithmetic, never by a clip (doc 29 §6.1):

                 two-line card  12 + 10 + 1 gap + 12 padding + 2 border = 37
                 three-line     + 10 + 1 gap                            = 48

               Uniform WITHIN a tab is all the measurement needs, and that is
               what a blurb of "string or null" buys: every row on a tab has
               the third line or none of them does. A Friends row is the
               three-line card with its portrait beside the lines, and the
               portrait (32) is shorter than the lines (34), so it adds
               nothing to the stride. */
            .card {
                display: flex;
                flex-direction: column;
                align-items: flex-start;
                gap: 1px;
                width: 100%;
                box-sizing: border-box;
                min-height: calc(37px * var(--ui-font-scale, 1));
                text-align: left;
                padding: 6px 8px;
            }

            /* A Friends row: the portrait in the first column, spanning the
               three lines in the second. minmax(0, 1fr) lets a long line
               overflow for appAutoScrollLine to pan instead of widening the
               card. */
            .card.has-portrait {
                display: grid;
                grid-template-columns: 32px minmax(0, 1fr);
                align-items: center;
                column-gap: 6px;
                row-gap: 1px;
            }

            .card.has-portrait .card-name {
                grid-area: 1 / 2;
            }

            .card.has-portrait .card-detail {
                grid-area: 2 / 2;
            }

            .card.has-portrait .card-blurb {
                grid-area: 3 / 2;
            }

            /* Real px: this is a CDK pane, zoomed as a whole. 32px stays under
               the three lines beside it (34px), so the row is no taller. */
            .card-portrait {
                grid-column: 1;
                grid-row: 1 / span 3;
                display: flex;
                align-items: center;
                justify-content: center;
                box-sizing: border-box;
                width: 32px;
                height: 32px;
                line-height: 1;
                border: 1px solid rgba(255, 255, 255, 0.25);
                border-radius: 4px;
                background: rgba(0, 0, 0, 0.25);
                overflow: hidden;
            }

            .card-portrait img {
                width: 100%;
                height: 100%;
                image-rendering: pixelated;
            }

            /* One line each: a wrapped line is a taller row, and one taller
               row desynchronises the measured window. Each states its box —
               a team name can carry any glyph at all, and 'normal' is
               re-resolved and re-rounded at every used size in a zoomed pane
               (ui-scale.config.ts). NOT ellipsed: a visitor's blurb is the
               whole point of the row, so appAutoScrollLine pans each line
               (and owns its overflow) rather than cutting it. */
            .card-name,
            .card-detail,
            .card-blurb {
                display: block;
                width: 100%;
                white-space: nowrap;
                line-height: 1;
            }

            /* NOT a flex row, though the badge sits inline in it: the rule
               above makes this a nowrap block that appAutoScrollLine pans
               when a team name outgrows the card, and flex items SHRINK
               instead of overflowing — which would squash the badge and the
               name to fit and give the directive nothing to scroll. The
               badge's own host is inline-flex, so it rides the text's
               baseline here with the template's own whitespace for a gap. */
            .card-name {
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .card-detail {
                color: rgba(255, 255, 255, 0.72);
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                /* A stated MIN box, so a row whose detail is momentarily
                   empty is still the height its neighbours are. */
                min-height: calc(10px * var(--ui-font-scale, 1));
            }

            .card-blurb {
                color: rgba(255, 255, 255, 0.6);
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                min-height: calc(10px * var(--ui-font-scale, 1));
                font-style: italic;
            }

            .quiet,
            .sign-in {
                margin: 4px 0;
                color: rgba(255, 255, 255, 0.8);
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
            }

            .footer {
                display: flex;
                flex-direction: column;
                gap: 4px;
            }

            .visibility {
                display: flex;
                align-items: center;
                gap: 4px;
                border: 0;
                margin: 0;
                padding: 0;
            }

            .visibility legend {
                float: left;
                margin-right: 6px;
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                color: rgba(255, 255, 255, 0.72);
            }

            .chip {
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                padding: 6px 8px;
            }

            .chip.active {
                border-color: var(--pmd-gold);
                color: var(--pmd-gold-bright);
            }

            .notice {
                margin: 0;
                min-height: calc(13px * var(--ui-font-scale, 1));
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                color: var(--pmd-info);
            }

            .actions {
                display: flex;
                justify-content: flex-end;
                gap: 6px;
            }

            .row-actions,
            .visited {
                display: flex;
                align-items: center;
                flex-wrap: wrap;
                gap: 6px;
                margin-top: 4px;
            }

            /* The selected account's badges, each with its info button (#6137). */
            .row-badges {
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
            }

            .visited-name,
            .reason {
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.2;
                color: rgba(255, 255, 255, 0.78);
            }

            .online {
                color: var(--pmd-ok);
            }

            .under-list {
                display: flex;
                flex: none;
                flex-wrap: wrap;
                align-items: center;
                gap: 0 6px;
            }

            .blocked-toggle {
                margin: 4px 0 0 auto;
            }

            .retry,
            .deeds-retry {
                align-self: flex-start;
                margin-top: 4px;
            }

            .retry[aria-disabled='true'],
            .action[aria-disabled='true'] {
                opacity: 0.6;
                cursor: default;
            }

            /* At most three deeds (FRIEND_PLOT_CONFIG), so the section is
               bounded by data and never scrolls: a windowed-list dialog
               owns no scroller (doc 29 §7b). */
            .deed-list {
                list-style: none;
                margin: 0;
                padding: 0;
            }

            .deed {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 2px 6px;
                margin-bottom: 4px;
            }

            .deed-name {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.2;
            }

            .deed-detail {
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.2;
                color: rgba(255, 255, 255, 0.72);
            }

            .deed-actions {
                display: flex;
                gap: 4px;
                width: 100%;
            }

            .action {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                padding: 6px 12px;
            }
        `,
    ],
})
export class HomeVisitDialogComponent {
    /** The Escape menu's Friends list (`provideFriendsDialog`). */
    static readonly dialogKey = FRIENDS_DIALOG;
    /**
     * Online only (friends and the home directory are api-time's): in the community build `DialogService.open`
     * shows the "not available in this build" notice instead
     * (`OnlineOnlyDialog`).
     */
    static readonly onlineOnly = { titleKey: 'story.home.visit.title' } as const;

    protected readonly dialogRef = inject<DialogRef<HomeVisitResult | undefined>>(DialogRef);
    private readonly homes = inject(HomeService);
    private readonly visits = inject(HomeVisitStore);
    private readonly session = inject(PartySessionService);
    private readonly auth = inject(PmdAuthService);
    private readonly trans = inject(TranslationService);
    private readonly dialogs = inject(DialogService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly injector = inject(Injector);
    protected readonly friends = inject(FriendsService);
    private readonly friendMessages = inject(FriendMessagesService);
    protected readonly chat = inject(ChatService);
    protected readonly plots = inject(FriendPlotsService);
    private readonly authFlow = inject(AuthFlowHostService);
    private readonly crashReports = inject(CrashReportService);
    private readonly visitRequests = inject(HomeVisitRequestService);
    /** The Friends rows' leader portraits, one lookup per species. */
    private readonly art = new SpeciesArtCache(inject(PortraitLoaderService));

    /** The menu's Friends list rather than the road sign (`HomeVisitFace`). */
    protected readonly friendsFace = (inject(HOME_VISIT_FACE, { optional: true }) ?? 'sign') === 'friends';
    protected readonly titleKey = this.friendsFace ? 'story.friends.menu.title' : 'story.home.visit.title';

    protected readonly tab = signal<VisitTab>(this.friendsFace ? 'friends' : 'directory');
    protected readonly notice = signal('');
    protected readonly visibility = signal<HomeVisibility>('private');
    protected readonly signedIn = this.auth.isSignedIn;
    protected readonly visibilityOptions = HOME_VISIBILITIES;

    private readonly page = signal(this.homes.lastDirectory());

    /** The road sign's tabs; none on the Friends face. */
    protected readonly tabStrip = viewChild<PmdTabStripComponent<VisitTab>>(PmdTabStripComponent);

    /** The one cursor list; the tabs take turns filling it. */
    private readonly list = viewChild(PmdCursorListDirective);

    protected readonly visiting = computed(() => this.visits.visit() !== null);

    /**
     * Bumped by every friends-tab action that can schedule work for later
     * (a confirm, a DELETE, a focus move). A callback that finds the epoch
     * moved belongs to an action the player has since replaced.
     */
    private actionEpoch = 0;
    private destroyed = false;

    /** The friend whose removal or block is in progress, under the account that asked. */
    private readonly pendingParting = signal<{ version: number; owner: number | null } | null>(null);
    /** Read against the CURRENT account: an old account's pending one never locks a new one out. */
    protected readonly parting = computed(() => {
        const pending = this.pendingParting();
        return !!pending && pending.version === this.auth.accountVersion && pending.owner === (this.auth.user()?.id ?? null);
    });

    /** Labels resolved here: the strip prints strings, not keys. */
    protected readonly tabs = computed(() =>
        [
            { key: 'directory' as const, label: this.t('story.home.visit.tab.directory') },
            ...(this.homes.friendsAvailable
                ? [{ key: 'friends' as const, label: this.t('story.home.visit.tab.friends') }]
                : []),
            { key: 'model' as const, label: this.t('story.home.visit.tab.model') },
        ],
    );

    /**
     * Teammates standing on the road. Only peers on the PLOT are offered:
     * a live visit needs the owner's client to answer, and a teammate deep
     * in a dungeon is not going to.
     */
    protected readonly livePeers = computed(() =>
        this.session
            .peers()
            .filter(peer => peer.location === 'plot' && peer.peerId !== this.session.selfId)
            .map(peer => ({
                key: peer.peerId,
                teamName: peer.name,
                leaderSpecies: peer.species,
                badge: rankBadgeView(peer.rankTier ?? 0, peer.badge),
                target: {
                    kind: 'live' as const,
                    peerId: peer.peerId,
                    teamName: peer.name,
                },
            })),
    );

    protected readonly accountEntries = computed(() =>
        (this.page()?.entries ?? []).filter(entry => entry.kind === 'account'),
    );

    /** The model rows always come from the constant, never from the page. */
    protected readonly modelEntries = computed(() =>
        (this.page()?.entries ?? []).filter(entry => entry.kind === 'model'),
    );

    /**
     * Which face the Friends tab shows. Four of them are "no list", and each
     * says something different: not signed in, still asking, could not ask,
     * and the asking has not started. `ready` is a list — possibly empty, and
     * possibly the last good one under a failed refresh.
     */
    protected readonly friendsView = computed<'signed-out' | 'loading' | 'failed' | 'unknown' | 'ready'>(() => {
        if (!this.signedIn()) return 'signed-out';
        if (!this.friends.unknown()) return 'ready';
        if (this.friends.loading()) return 'loading';
        return this.friends.failure() ? 'failed' : 'unknown';
    });

    /** The Friends tab's Blocked players button is pressed. */
    private readonly blockedPressed = signal(false);
    /** The Friends tab shows the players I have blocked instead of my friends. */
    protected readonly blockedShown = computed(() => this.tab() === 'friends' && this.signedIn() && this.blockedPressed());

    /** `friendsView` of whichever list the Friends tab shows. */
    protected readonly listView = computed(() => {
        if (!this.blockedShown()) return this.friendsView();
        if (this.friends.blocks() !== null) return 'ready';
        if (this.friends.blocksLoading()) return 'loading';
        return this.friends.blocksFailure() ? 'failed' : 'unknown';
    });
    protected readonly listFailure = computed(() => (this.blockedShown() ? this.friends.blocksFailure() : this.friends.failure()));
    protected readonly listLoading = computed(() => (this.blockedShown() ? this.friends.blocksLoading() : this.friends.loading()));

    /** A Retry whenever the lists are not known-good — never a dead end. */
    protected readonly friendsRetry = computed(() => {
        const view = this.listView();
        return view === 'failed' || view === 'unknown' || (view === 'ready' && this.listFailure() !== null);
    });

    /**
     * Requests waiting on me first (they need an answer), then friends,
     * then requests waiting on them. One list, one row height: every friends
     * row is three lines beside a portrait, and its detail line says which
     * of the three it is.
     */
    private readonly friendRows = computed<VisitRow[]>(() => {
        if (this.friendsView() !== 'ready') return [];
        const online = new Set(this.friendMessages.onlineFriendIds());
        return [
            ...(this.friends.incoming() ?? []).map(request => this.requestRow(request, 'incoming')),
            ...(this.friends.friends() ?? []).map(friend => this.friendRow(friend, online.has(friend.userId))),
            ...(this.friends.outgoing() ?? []).map(request => this.requestRow(request, 'outgoing')),
        ];
    });

    private readonly blockedRows = computed<VisitRow[]>(() => (this.friends.blocks() ?? []).map(player => this.blockedRow(player)));

    /**
     * "The road is quiet today." — shown when the server did not answer, or
     * answered with nobody. Never an error, never a spinner (doc 22 §6.3).
     */
    /**
     * Every tab in one row shape. The live peers are PINNED FIRST rather
     * than living in their own list: a teammate on the road beats a row in a
     * directory, and their detail line still says "live".
     */
    protected readonly rows = computed<VisitRow[]>(() => {
        if (this.blockedShown()) return this.blockedRows();
        if (this.tab() === 'friends') return this.friendRows();
        if (this.tab() === 'model') {
            return this.modelEntries().map(entry => ({
                key: entry.key,
                kind: 'visit' as const,
                card: null,
                badge: rankBadgeView(entry.rankTier, entry.badge),
                badges: [],
                teamName: this.entryTeamName(entry),
                detail: `${this.speciesLabel(entry.leaderSpecies)} · ${this.tierName(entry.tier)}`,
                // Never undefined on this tab: a model entry with no blurb
                // still renders the line, or it would be one short row among
                // tall ones and the measured stride would stop matching.
                blurb: entry.blurbKey ? this.t(entry.blurbKey) : '',
                target: this.targetFor(entry),
            }));
        }
        return [
            ...this.livePeers().map(peer => ({
                key: peer.key,
                kind: 'visit' as const,
                // A live peer is a party presence, not an account: no card.
                card: null,
                badge: peer.badge,
                badges: [],
                teamName: peer.teamName,
                detail: `${this.speciesLabel(peer.leaderSpecies)} · ${this.t('story.home.visit.live')}`,
                blurb: null,
                target: peer.target as VisitTarget,
            })),
            ...this.accountEntries().map(entry => ({
                key: entry.key,
                kind: 'visit' as const,
                card: entry.owner ?? null,
                badge: rankBadgeView(entry.rankTier, entry.badge),
                badges: this.badgesOf(entry.owner),
                teamName: entry.teamName,
                detail: `${this.speciesLabel(entry.leaderSpecies)} · ${this.tierName(entry.tier)}`,
                blurb: null,
                target: this.targetFor(entry),
            })),
        ];
    });

    /**
     * The selected card, when it has actions: a canonical account card that
     * is not mine, with the friends feature on. Everything else — a model
     * home, a live peer, my own row — has an empty action area, not a guess.
     */
    protected readonly actionRow = computed(() => {
        if (!this.homes.friendsAvailable) return null;
        const list = this.list();
        const row = list ? this.rows()[list.cursor()] : undefined;
        if (!row?.card || row.card.userId === this.auth.user()?.id) return null;
        return row as VisitRow & { card: Readonly<PlayerCard> };
    });

    /** The owner of the house I am standing in — only an async account visit has one. */
    protected readonly visitedOwner = computed(() => {
        if (!this.homes.friendsAvailable) return null;
        const visit = this.visits.visit();
        const owner = visit?.kind === 'async' ? visit.owner : undefined;
        return owner && owner.userId !== this.auth.user()?.id ? owner : null;
    });

    /** That owner's badges, held in a computed so the binding is one array a visit. */
    protected readonly visitedBadges = computed(() => this.badgesOf(this.visitedOwner()));

    protected readonly listLabel = computed(() =>
        this.t(
            this.tab() === 'model'
                ? 'story.home.visit.tab.model'
                : this.blockedShown()
                  ? 'story.friends.blocked.title'
                : this.tab() === 'friends'
                  ? 'story.home.visit.tab.friends'
                  : 'story.home.visit.directory.title',
        ),
    );

    protected readonly emptyMessage = computed(() => {
        if (this.tab() !== 'friends') return this.t('story.home.visit.directory.none');
        const blocked = this.blockedShown();
        switch (this.listView()) {
            case 'signed-out':
                return this.t(this.friendsFace ? 'story.friends.menu.signed-out' : 'story.home.visit.friends.signed-out');
            case 'loading':
                return this.t(blocked ? 'story.friends.blocked.loading' : 'story.home.visit.friends.loading');
            case 'failed':
                return this.t(this.listFailure()?.key ?? 'story.friends.outcome.unavailable');
            case 'unknown':
                return this.t(blocked ? 'story.friends.blocked.unknown' : 'story.home.visit.friends.unknown');
            case 'ready':
                return this.t(blocked ? 'story.friends.blocked.none' : 'story.home.visit.friends.none');
        }
    });

    /**
     * Tabs share one list, so the cursor comes home with them: left where it
     * was, a stale OFFSET survives into a shorter tab and the window shows
     * page two's rows under a counter reading "Page 1" (doc 29 §3.1).
     */
    protected switchTab(tab: VisitTab): void {
        if (this.tab() === tab) return;
        this.tab.set(tab);
        this.blockedPressed.set(false);
        this.list()?.toEdge(-1);
    }

    /** Swap the friends for the players I have blocked, read afresh each time, or back. */
    protected toggleBlocked(): void {
        const shown = !this.blockedPressed();
        this.blockedPressed.set(shown);
        this.list()?.toEdge(-1);
        if (shown) void this.friends.refreshBlocks();
    }

    /**
     * Mouse hover moves the cursor; a TAP does not (doc 29 §3.4) — a phantom
     * cursor move before the tap's own activation is the double-fire that
     * gate exists to stop.
     */
    protected hoverRow(
        event: PointerEvent,
        list: { pointTo(index: number): void },
        index: number,
    ): void {
        if (event.pointerType !== 'mouse') return;
        list.pointTo(index);
    }

    protected readonly quiet = computed(
        () => this.page()?.source === 'local' || this.accountEntries().length === 0,
    );

    constructor() {
        inject(DestroyRef).onDestroy(() => (this.destroyed = true));
        void this.refresh();
        // The lists also decide every directory card's Add friend, so they
        // load with the sign, not with the tab — and again for whichever
        // account signs in while it is open, whose lists start unknown.
        effect(() => {
            if (!this.homes.friendsAvailable) return;
            this.captureOwner();
            untracked(() => void this.loadFriends(false));
            if (this.signedIn()) untracked(() => void this.plots.refreshDeeds());
        });
        // The Friends rows' leader portraits. The effect dies with the
        // dialog, so nothing asks after it is closed; `load` never throws (a
        // failed lookup is no portrait) and asks each species once. A friend
        // card names its leader's species and nothing else (no coat travels
        // with it from api-time), so this is the species' own face.
        effect(() => {
            const species = [...new Set([...this.friendRows(), ...this.blockedRows()].flatMap(row => (row.portraitSpecies ? [row.portraitSpecies] : [])))];
            if (species.length > 0) untracked(() => void this.art.load(species.map(speciesPortrait)));
        });
    }

    /** A Friends row's portrait, or null for no leader and while (or when) there is no art. */
    protected portraitUrl(species: string | null | undefined): string | null {
        return species ? this.art.url(speciesPortrait(species)) : null;
    }

    private async refresh(): Promise<void> {
        // `directory()` never throws and always includes the model homes, so
        // there is no failure branch to write here — that is the point.
        const [page, visibility] = await Promise.all([
            this.homes.directory(),
            this.homes.visibility(),
        ]);
        this.page.set(page);
        this.visibility.set(visibility);
    }

    /**
     * Ask for the friend lists. A failure is announced only when the player
     * asked (Retry): the tab already shows it, and an unprompted error line
     * on opening the sign would talk over the sign's own title.
     */
    private async loadFriends(announce: boolean): Promise<void> {
        if (!this.signedIn()) return;
        const owner = this.captureOwner();
        await this.friends.refresh();
        if (!announce || !this.owns(owner)) return;
        this.announceLoad(this.friends.failure(), 'story.home.visit.friends.loaded');
    }

    private async retryBlocks(): Promise<void> {
        const owner = this.captureOwner();
        await this.friends.refreshBlocks();
        if (this.owns(owner)) this.announceLoad(this.friends.blocksFailure(), 'story.friends.blocked.loaded');
    }

    private announceLoad(failure: FriendsOutcome | null, loadedKey: string): void {
        this.notice.set(this.t(failure ? failure.key : loadedKey));
    }

    protected retryDeeds(): void {
        if (this.plots.deedsLoading()) return;
        void this.plots.refreshDeeds();
    }

    protected deedKey(deed: MyDeed): string {
        return `${deed.host.userId}:${deed.slot}`;
    }

    protected deedName(deed: MyDeed): string {
        return this.t('story.home.plots.deeds.row', this.deedParams(deed));
    }

    protected deedParams(deed: MyDeed): Record<string, string> {
        return { team: friendCardName(deed.host), slot: String(deed.slot + 1) };
    }

    protected deedBusy(deed: MyDeed): boolean {
        return this.plots.busy().includes(FriendPlotsService.target(deed.host.userId, deed.slot));
    }

    /** Walk into the host's home, arriving at my own sign. */
    protected visitDeed(deed: MyDeed): void {
        this.pick({
            kind: 'async',
            userId: String(deed.host.userId),
            teamName: friendCardName(deed.host),
            plotSlot: deed.slot,
        });
    }

    /**
     * Pack up: every piece comes back, the deed stays. Nothing on the plot
     * is said rather than sent — an empty write is a version bump for
     * nothing.
     */
    protected async packUpDeed(deed: MyDeed): Promise<void> {
        if (this.deedBusy(deed)) return;
        const params = this.deedParams(deed);
        if (deed.placed.length === 0) {
            this.notice.set(this.t('story.home.plots.pack-up.empty', params));
            return;
        }
        const owner = this.captureOwner(++this.actionEpoch);
        const confirmed = await this.dialogs.confirm({
            title: this.t('story.home.plots.pack-up.title'),
            body: this.t('story.home.plots.pack-up.body', params),
            confirmLabel: this.t('story.home.plots.pack-up.confirm'),
            cancelLabel: this.t('story.home.plots.pack-up.cancel'),
            defaultTo: 'cancel',
        });
        if (!confirmed || !this.owns(owner)) return;
        const result = await this.plots.packUp(deed.host.userId, deed.slot, deed.version);
        if (result.code === 'stale' || !this.owns(owner)) return;
        this.notice.set(this.t(result.code === 'success' ? 'story.home.plots.done.packed' : result.key));
    }

    /** Give up the deed — never refunded, and the confirm says so. */
    protected async giveUpDeed(deed: MyDeed): Promise<void> {
        if (this.deedBusy(deed)) return;
        const params = this.deedParams(deed);
        const owner = this.captureOwner(++this.actionEpoch);
        const confirmed = await this.dialogs.confirm({
            title: this.t('story.home.plots.give-up.title'),
            body: this.t('story.home.plots.give-up.body', { ...params, price: String(FRIEND_PLOT_CONFIG.deedPrice) }),
            confirmLabel: this.t('story.home.plots.give-up.confirm'),
            cancelLabel: this.t('story.home.plots.give-up.cancel'),
            defaultTo: 'cancel',
        });
        if (!confirmed || !this.owns(owner)) return;
        const result = await this.plots.giveUp(deed.host.userId, deed.slot);
        if (result.code === 'stale' || !this.owns(owner)) return;
        this.notice.set(this.t(result.code === 'success' ? 'story.home.plots.done.given-up' : result.key));
        if (result.code === 'success') this.refocusList(owner);
    }

    protected retryFriends(): void {
        if (this.listLoading()) return;
        void (this.blockedShown() ? this.retryBlocks() : this.loadFriends(true));
    }

    /** Directory key -> visit target; the key's prefix says which kind. */
    private targetFor(entry: HomeDirectoryEntry): VisitTarget {
        const [prefix, ...rest] = entry.key.split(':');
        const id = rest.join(':');
        return prefix === 'model'
            ? { kind: 'model', id, teamName: this.entryTeamName(entry) }
            : { kind: 'async', userId: id, teamName: entry.teamName };
    }

    /** A model home's team in the reader's language (`teamNameKey`); any other entry's name is the player's own. */
    private entryTeamName(entry: HomeDirectoryEntry): string {
        const [prefix, ...rest] = entry.key.split(':');
        const model = prefix === 'model' ? getModelHome(rest.join(':')) : undefined;
        return model ? this.t(model.teamNameKey) : entry.teamName;
    }

    /** A friend's card is a visit to their home, by account id — never by name. */
    private friendRow(friend: Friend, online: boolean): VisitRow {
        const teamName = friendCardName(friend);
        return {
            key: `friend:${friend.userId}`,
            kind: 'visit',
            card: friend,
            badge: rankBadgeView(friend.rankTier),
            badges: this.badgesOf(friend),
            teamName,
            online,
            detail: `${this.leaderName(friend)} · ${this.t('story.home.visit.friends.friend')}`,
            blurb: this.aliasLine(friend),
            portraitSpecies: friend.leaderSpecies,
            target: { kind: 'async', userId: String(friend.userId), teamName },
        };
    }

    private requestRow(request: FriendRequest, kind: 'incoming' | 'outgoing'): VisitRow {
        const card = kind === 'incoming' ? request.from : request.to;
        return {
            key: `${kind}:${request.id}`,
            kind,
            card,
            badge: rankBadgeView(card.rankTier),
            badges: this.badgesOf(card),
            teamName: friendCardName(card),
            detail: `${this.leaderName(card)} · ${this.t(
                kind === 'incoming' ? 'story.home.visit.friends.incoming' : 'story.home.visit.friends.outgoing',
            )}`,
            blurb: this.aliasLine(card),
            portraitSpecies: card.leaderSpecies,
            target: null,
        };
    }

    private blockedRow(player: BlockedPlayer): VisitRow {
        return {
            key: `blocked:${player.userId}`,
            kind: 'blocked',
            card: player,
            badge: rankBadgeView(player.rankTier),
            badges: this.badgesOf(player),
            teamName: friendCardName(player),
            detail: `${this.leaderName(player)} · ${this.t('story.friends.blocked.row')}`,
            blurb: this.aliasLine(player),
            portraitSpecies: player.leaderSpecies,
            target: null,
        };
    }

    /**
     * A Friends row's third line: the pseudonym, which tells two teams with
     * the same leader apart. Empty when the name line already IS the alias
     * (no team name, `friendCardName`), rather than saying it twice.
     */
    private aliasLine(card: Pick<PlayerCard, 'teamName' | 'alias'>): string {
        return card.teamName ? card.alias : '';
    }

    /** A save with no party leader still names something — never "null". */
    /** A leader's species; the placeholder 'Unknown' (no leader known) is words. */
    private speciesLabel(species: string): string {
        return species === 'Unknown' ? this.t('story.home.visit.unknown-leader') : species;
    }

    private leaderName(card: Pick<PlayerCard, 'leaderSpecies'>): string {
        return card.leaderSpecies ?? this.t('story.home.visit.friends.no-leader');
    }

    /** An account's badges (#6137): the ids this build knows, off its card. */
    protected badgesOf(card: Readonly<PlayerCard> | null | undefined): readonly PlayerBadgeView[] {
        return playerBadgesOf(cardBadges(card));
    }

    protected ownerName(card: Readonly<PlayerCard>): string {
        return friendCardName(card);
    }

    /**
     * A card's activation. A home walks in; a request has no home yet, so
     * an incoming one hands focus to its Accept / Decline (as a blocked
     * player's does to Unblock), and an outgoing
     * one (aria-disabled — it is waiting on someone else) does nothing.
     */
    protected activate(row: VisitRow): void {
        if (row.target) {
            this.pick(row.target);
            return;
        }
        if (row.kind !== 'incoming' && row.kind !== 'blocked') return;
        this.host.nativeElement.querySelector<HTMLElement>('.row-actions button')?.focus();
    }

    /**
     * The road sign hands the house back to the camp that opened it. The
     * Friends face was opened from the menu, anywhere in town, so it closes
     * first and asks for the visit itself: in place on the camp, or by
     * walking home first (`HomeVisitRequestService`).
     */
    protected pick(target: VisitTarget): void {
        if (!this.friendsFace) {
            this.dialogRef.close(target);
            return;
        }
        this.dialogRef.close();
        this.visitRequests.request(target).catch(this.crashReports.reportRejection('HomeVisitDialog.pick'));
    }

    /** The sign-in dialog (`AuthFlowHostService.openSignIn`), over this one. */
    protected signIn(): void {
        this.authFlow.openSignIn().catch(this.crashReports.reportRejection('HomeVisitDialog.signIn'));
    }

    protected goHome(): void {
        this.dialogRef.close({ kind: 'home' });
    }

    /** The one live region speaks every friend outcome, in the player's language. */
    protected announce(outcome: FriendsOutcome): void {
        if (this.destroyed) return;
        this.notice.set(this.t(outcome.key));
    }

    /** Message a friend: this dialog goes first, since the chat never opens under one. */
    protected message(card: Readonly<PlayerCard>): void {
        this.dialogRef.close();
        this.chat.openFriendChat(card.userId);
    }

    protected confirmRemove(card: Readonly<PlayerCard>): Promise<void> {
        return this.part(card, {
            title: 'story.home.visit.friends.remove.title',
            body: 'story.home.visit.friends.remove.body',
            confirm: 'story.home.visit.friends.remove.confirm',
            cancel: 'story.home.visit.friends.remove.cancel',
            send: () => this.friends.remove(card.userId),
            done: null,
        });
    }

    /** Block a friend, after saying what that ends; the mute is what stops their invites (class doc). */
    protected confirmBlock(card: Readonly<PlayerCard>): Promise<void> {
        return this.part(card, {
            title: 'story.friends.block.title',
            body: 'story.friends.block.body',
            confirm: 'story.friends.block.confirm',
            cancel: 'story.friends.block.cancel',
            send: async () => {
                const result = await this.friends.block(card.userId);
                if (result.code === 'success') this.chat.mute(card.alias);
                return result;
            },
            done: 'story.friends.block.done',
        });
    }

    /** Lift a block. Nothing it ended comes back, their mute included, which the notice says. */
    protected async unblock(card: Readonly<PlayerCard>): Promise<void> {
        if (this.friends.isUnblockBusy(card.userId)) return;
        const owner = this.captureOwner(++this.actionEpoch);
        const result = await this.friends.unblock(card.userId);
        if (result.code === 'stale' || !this.owns(owner)) return;
        if (result.code !== 'success') {
            this.announce(result);
            return;
        }
        const key = this.chat.isMuted(card.alias) ? 'story.friends.block.undone-muted' : 'story.friends.block.undone';
        this.notice.set(this.t(key, { team: friendCardName(card) }));
        this.refocusList(owner);
    }

    /**
     * End a friendship (Remove, Block), after asking. Cancel is the focused answer: this
     * cannot be undone from here, and a press that reaches the prompt unread
     * must cost nothing.
     *
     * Everything that resumes after an await re-checks what it captured.
     * An account switch while the prompt is up sends no DELETE; one while
     * the DELETE is in flight announces nothing (the service answers
     * `stale`); and the focus move is decided when it RUNS, not when it was
     * scheduled.
     */
    private async part(card: Readonly<PlayerCard>, ask: PartingAsk): Promise<void> {
        if (this.parting()) return;
        const owner = this.captureOwner(++this.actionEpoch);
        const pending = { version: owner.version, owner: owner.userId };
        this.pendingParting.set(pending);
        try {
            const team = friendCardName(card);
            const confirmed = await this.dialogs.confirm({
                title: this.t(ask.title, { team }),
                body: this.t(ask.body, { team }),
                confirmLabel: this.t(ask.confirm),
                cancelLabel: this.t(ask.cancel),
                defaultTo: 'cancel',
            });
            if (!confirmed || !this.owns(owner)) return;
            // Still a friend under this account? A refresh in between may
            // have taken them off already; there is nothing to delete then.
            // A block still has its point.
            if (ask.done === null && !this.friends.friends()?.some(friend => friend.userId === card.userId)) return;
            const result = await ask.send();
            if (result.code === 'stale' || !this.owns(owner)) return;
            if (result.code === 'success' && ask.done) this.notice.set(this.t(ask.done, { team }));
            else this.announce(result);
            if (result.code === 'success') this.refocusList(owner);
        } finally {
            if (this.pendingParting() === pending) this.pendingParting.set(null);
        }
    }

    /**
     * The row that was acted on (and its buttons with it) is gone, so
     * focus goes back to the list's cursor — after the render that removed
     * it, and only if nothing newer owns the screen by then: another action,
     * another account, or another dialog that focus has since moved into.
     */
    private refocusList(owner: ActionOwner): void {
        afterNextRender({
            read: () => {
                if (!this.owns(owner)) return;
                const container = this.host.nativeElement.closest('cdk-dialog-container') ?? this.host.nativeElement;
                const active = this.host.nativeElement.ownerDocument.activeElement;
                const ours = !active || active === this.host.nativeElement.ownerDocument.body || container.contains(active);
                if (!ours) return;
                const list = this.list();
                if (list && list.total() > 0) list.focusCursor();
                else this.host.nativeElement.querySelector<HTMLElement>('[role="tab"][aria-selected="true"], .blocked-toggle')?.focus();
            },
        }, { injector: this.injector });
    }

    private captureOwner(epoch = this.actionEpoch): ActionOwner {
        return { version: this.auth.accountVersion, userId: this.auth.user()?.id ?? null, epoch };
    }

    private owns(owner: ActionOwner): boolean {
        return !this.destroyed && owner.epoch === this.actionEpoch &&
            owner.version === this.auth.accountVersion && owner.userId === (this.auth.user()?.id ?? null);
    }

    protected visibilityLabel(option: HomeVisibility): string {
        return this.t(`story.home.visit.visibility.${option}`);
    }

    /**
     * Announced in the footer's live region, not merely applied (WCAG
     * 4.1.3). Going private also takes the server copy down.
     */
    protected async setVisibility(next: HomeVisibility): Promise<void> {
        this.visibility.set(next);
        this.notice.set(this.t(`story.home.visit.visibility.set.${next}`));
        await this.homes.setVisibility(next);
    }

    protected tierName(tier: number): string {
        const def = HOME_TIERS[clampHomeTier(tier)];
        return this.t(def.nameKey);
    }

    /** Missing keys render AS the key (doc 14 §3) rather than as blank UI. */
    protected t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}

/**
 * `FRIENDS_DIALOG` is this component on its Friends face. Provided once, in
 * `app.config.ts`; the road sign at the camp opens the component directly.
 */
export function provideFriendsDialog(): Provider {
    return provideDialog(HomeVisitDialogComponent, {
        providers: [{ provide: HOME_VISIT_FACE, useValue: 'friends' satisfies HomeVisitFace }],
    });
}
