import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    Injector,
    afterNextRender,
    computed,
    effect,
    inject,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import type { ElementRef } from '@angular/core';
import { DIALOG_DATA } from '@angular/cdk/dialog';
import { DOCUMENT } from '@angular/common';
import { LibGameButtonDirective, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import {
    GUILD_LIMITS,
    type FoundGuildRequest,
    type GuildCard,
    type GuildEmblem,
    type GuildMember,
    type GuildRequest,
    type GuildRole,
    type GuildRollPage,
    type GuildSummary,
} from '@singularity/pmd-contracts';
import { AuthFlowHostService } from '../../../../../core/services/auth/auth-flow-host.service';
import { PmdAuthService } from '../../../../../core/services/auth/pmd-auth.service';
import { ServerClock } from '../../../../../core/services/clock/server-clock.service';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import type { PmdCursorRailHost } from '../../../../../shared/components/cursor-list/pmd-cursor-list.directive';
import { PmdCursorRailComponent } from '../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdPagerDirective } from '../../../../../shared/components/cursor-list/pmd-pager.directive';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { UI_SFX_VOLUME } from '../../../../../shared/config/ui-sfx.config';
import { PLAYER_BADGE_VIEWS, type PlayerBadgeView } from '../../../../../shared/lib/player-badges/player-badges';
import { rankForRp } from '../../../../../shared/lib/rank/rank-engine';
import { FriendsService } from '../../../../multiplayer/services/friends.service';
import { StoryStateService } from '../../../../story/services/story-state.service';
import { GuildNewsService } from '../../../services/guild-roll/guild-news.service';
import { GUILD_LAST_ONLINE } from '../../../lib/guild-last-online/guild-last-online.contract';
import { agoText, lastOnlineByMember, type LastOnline } from '../../../lib/guild-last-online/guild-last-online';
import { GuildRollService } from '../../../services/guild-roll/guild-roll.service';
import type { GuildRollCard } from '../../../services/guild-roll/guild-settings.route';
import {
    FOUND_BLOCK_KEYS,
    GUILD_OUTCOME_KEYS,
    GUILD_REPORT_OUTCOME_KEYS,
    GUILD_ROLE_KEYS,
    LAMPKEEPERS_EMBLEM,
    LAMPKEEPERS_EMBLEM_LABEL_KEY,
    canDemote,
    canEdit,
    canManage,
    canPromote,
    canRemove,
    foundBlock,
    guildFormRefusalField,
    guildSettingsChange,
    type GuildFormRefusal,
    type GuildFormRequest,
    type GuildOutcome,
} from '../../../services/guild-roll/guild-roll.model';
import { GuildEmblemComponent } from '../../guild-emblem/guild-emblem.component';
import { emblemLabel, guildLabel } from '../../guild-emblem/guild-emblem-text';
import { GuildFormComponent } from './guild-form.component';
import { GuildHomesComponent } from './guild-homes.component';
import { GuildLampsComponent } from './guild-lamps.component';
import { rollTileStep } from './roll-tile-step';

/** The beat that says the Lampkeepers' Guild's Charter is recovered: founding waits for it. */
export const GUILD_FOUND_CHARTER_BEAT = 'square.charter';

/** Which page of the dialog is up. */
export type GuildRollView =
    | { readonly kind: 'roll' }
    | { readonly kind: 'guild'; readonly id: number }
    | { readonly kind: 'found' }
    | { readonly kind: 'invite' }
    | { readonly kind: 'rename' }
    | { readonly kind: 'edit' };

/** What the dialog opens on: a guild's card, or with none the roll. */
export interface GuildRollDialogData {
    readonly guildId?: number;
}

type LoadState = 'loading' | 'ready' | 'error';

/**
 * The Guild Roll (doc 87 §6): the right-hand board on the back wall of the
 * Lampkeepers' hall, where every player guild is registered (owner,
 * 2026-12-09: there is no separate guild hall).
 *
 * Six pages in one dialog, each a section with its own heading, which takes
 * focus when the page changes:
 *
 *  - **The roll.** The caller's own guild, their invites (join, decline,
 *    decline for good) and pending applications, Found a Guild (or the line
 *    that says what founding still needs: the Charter and Silver rank), and
 *    the roll itself a page at a time, the guilds open to new players first
 *    for a young account (api-time's order): a grid of tiles, as many columns
 *    as fit.
 *  - **A guild's card.** Its emblem, name and tag, its server facts (members
 *    by badge, confirmed rescues, raid claims), its pennants and its roster.
 *    Apply (Join, in a guild anyone may join without asking), or Report its
 *    name, tag or emblem; in the caller's own guild, the week's lamps
 *    (`GuildLampsComponent`), the home of the week and its open homes
 *    (`GuildHomesComponent`), when each member was last online, Leave, for
 *    its leader Rename and Edit, and
 *    for its leader and officers the applications to answer, Invite a
 *    friend, and Promote, Demote and Remove on each member their role may
 *    act on.
 *  - **Found a Guild**, the form (`GuildFormComponent`); **Rename** (once a
 *    week) and **Edit** (tag, emblem, Open to new players, joining without asking) are the same form
 *    with only their own fields.
 *  - **Invite a friend**: the caller's mutual friends (`FriendsService`).
 *
 * The hall's banner opens it on the caller's own guild's card
 * (`GuildRollDialogData`), the board on the roll.
 *
 * Signed-in only, because every `/pmd/guilds/*` route is: a guest is told
 * what the roll is and offered Sign in, and nothing is asked for.
 *
 * Controls: every action is a `libGameBtn`, so Enter, Space, a click, a tap
 * and the pad's A press it. On a page other than the roll, Back returns to
 * the roll, and so does B (an input claim on the page); on the roll B
 * closes the dialog. The arrows and the d-pad follow the tiles' rows and
 * columns, and Back from a guild opened off its tile returns to that tile.
 * Every outcome is said in a polite live region.
 *
 * Screen space (a CDK pane): real px, an explicit line-height on body text.
 */
@Component({
    selector: 'app-guild-roll-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent, PmdCursorRailComponent, PmdPagerDirective, GuildEmblemComponent, GuildFormComponent, GuildHomesComponent, GuildLampsComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('story.guild_roll.title')" [quietFooter]="!paging()">
            <!-- The board hangs in the Lampkeepers' hall, so its heading carries
                 their mark, named as the guild, not as its parts. -->
            <h2 class="title roll-title" pmdDialogHeader>
                <app-guild-emblem class="hall-emblem" [emblem]="hallEmblem" [label]="t(hallEmblemLabelKey)" />
                {{ t('story.guild_roll.title') }}
            </h2>
            <p class="notice" role="status">{{ notice() }}</p>
            @if (!signedIn()) {
            <section class="view">
                <p class="intro">{{ t('story.guild_roll.intro') }}</p>
                <p class="sign-in-line">{{ t('story.guild_roll.sign-in') }}</p>
                <div class="actions">
                    <button type="button" libGameBtn class="sign-in" (click)="signIn()">{{ t('story.guild_roll.sign-in-button') }}</button>
                </div>
            </section>
            } @else {
            @switch (view().kind) {
            @case ('roll') {
            <section class="view roll-view" [attr.aria-labelledby]="ids.heading">
                <h3 #viewHeading class="view-title" tabindex="-1" data-lib-focus-target [id]="ids.heading">{{ t('story.guild_roll.roll.heading') }}</h3>
                <p class="intro">{{ t('story.guild_roll.intro') }}</p>

                @if (mine(); as standing) {
                @if (standing.membership; as membership) {
                <div class="yours">
                    <app-guild-emblem class="row-emblem" [emblem]="membership.guild.emblem" />
                    <p class="yours-text">{{ t('story.guild_roll.yours', { guild: label(membership.guild), role: t(roleKey(membership.role)) }) }}</p>
                    <button type="button" libGameBtn variant="secondary" class="open-yours" (click)="openGuild(membership.guild.id)">
                        {{ t('story.guild_roll.open-yours') }}
                    </button>
                </div>
                }
                @if (standing.invites.length > 0) {
                <h4 class="sub-title">{{ t('story.guild_roll.invites.heading') }}</h4>
                <ul class="requests">
                    @for (invite of standing.invites; track invite.id) {
                    <li class="request invite">
                        <app-guild-emblem class="row-emblem" [emblem]="invite.guild.emblem" />
                        <p class="request-text">{{ t('story.guild_roll.invites.from', { guild: label(invite.guild) }) }}</p>
                        <div class="row-actions">
                            <button type="button" libGameBtn class="small join" [attr.aria-busy]="busyOn('request:' + invite.id) || null" (click)="accept(invite)">
                                {{ t('story.guild_roll.invites.join') }}
                            </button>
                            <button type="button" libGameBtn variant="secondary" class="small" (click)="openGuild(invite.guild.id)">
                                {{ t('story.guild_roll.view') }}
                            </button>
                            <button type="button" libGameBtn variant="secondary" class="small" (click)="decline(invite, false)">
                                {{ t('story.guild_roll.decline') }}
                            </button>
                            <button type="button" libGameBtn variant="secondary" class="small" (click)="decline(invite, true)">
                                {{ t('story.guild_roll.decline-for-good') }}
                            </button>
                        </div>
                    </li>
                    }
                </ul>
                }
                @if (standing.applications.length > 0) {
                <h4 class="sub-title">{{ t('story.guild_roll.applied.heading') }}</h4>
                <ul class="requests">
                    @for (application of standing.applications; track application.id) {
                    <li class="request">
                        <app-guild-emblem class="row-emblem" [emblem]="application.guild.emblem" />
                        <p class="request-text">{{ t('story.guild_roll.applied.waiting', { guild: label(application.guild) }) }}</p>
                    </li>
                    }
                </ul>
                }
                }

                <div class="found-row">
                    @if (foundBlockKey(); as why) {
                    <p class="note found-blocked">{{ t(why) }}</p>
                    } @else if (canOfferFound()) {
                    <button type="button" libGameBtn class="found" (click)="go({ kind: 'found' })">{{ t('story.guild_roll.found.open-form') }}</button>
                    }
                </div>

                <h4 class="sub-title" [id]="ids.rollList">{{ t('story.guild_roll.roll.list') }}</h4>
                @switch (rollState()) {
                @case ('loading') {
                <p class="note">{{ t('story.guild_roll.roll.loading') }}</p>
                }
                @case ('error') {
                <p class="note">{{ rollError() }}</p>
                <div class="actions">
                    <button type="button" libGameBtn variant="secondary" (click)="loadPage()">{{ t('story.guild_roll.retry') }}</button>
                </div>
                }
                @case ('ready') {
                @if (rollPage()?.items?.length) {
                <!-- The tiles own the arrows (the d-pad arrives as arrows too): see onTileKey. -->
                <ul #rollList class="roll" data-pmd-arrow-owner [attr.aria-labelledby]="ids.rollList"
                    [attr.aria-describedby]="pager.describedBy() || null">
                    @for (guild of rollPage()!.items; track guild.id) {
                    <li>
                        <button type="button" libGameBtn variant="card" class="roll-row" [attr.data-guild-id]="guild.id"
                            (click)="openTile(guild.id)" (keydown)="onTileKey($event, $index)">
                            <app-guild-emblem class="tile-emblem" [emblem]="guild.emblem" />
                            <span class="roll-name">{{ label(guild) }}</span>
                            <span class="roll-meta">{{ t('story.guild_roll.members', { count: guild.memberCount, max: limits.maxMembers }) }}</span>
                            @if (guild.openToNewPlayers) {
                            <span class="roll-open">{{ t('story.guild_roll.open-to-new') }}</span>
                            }
                        </button>
                    </li>
                    }
                </ul>
                } @else {
                <p class="note">{{ t(pageIndex() === 0 ? 'story.guild_roll.roll.empty' : 'story.guild_roll.roll.end') }}</p>
                }
                }
                }
            </section>
            }

            @case ('guild') {
            <section #subview class="view guild-view" [attr.aria-labelledby]="ids.heading">
                <div class="actions start">
                    <button type="button" libGameBtn variant="secondary" class="small back" (click)="back()">{{ t('story.guild_roll.back') }}</button>
                </div>
                @if (guildCard(); as guild) {
                <div class="card-head">
                    <app-guild-emblem class="card-emblem" [emblem]="guild.emblem" [label]="emblemText(guild.emblem)" />
                    <div class="card-names">
                        <h3 #viewHeading class="view-title" tabindex="-1" data-lib-focus-target [id]="ids.heading">{{ label(guild) }}</h3>
                        <p class="card-line">{{ t('story.guild_roll.members', { count: guild.memberCount, max: limits.maxMembers }) }}</p>
                        <p class="card-line">{{ t('story.guild_roll.card.founded', { date: monthYear(guild.foundedAt) }) }}</p>
                        @if (guild.openToNewPlayers) {
                        <p class="card-line roll-open">{{ t('story.guild_roll.open-to-new') }}</p>
                        }
                        @if (guild.joinWithoutAsking && !isOwnGuild(guild)) {
                        <p class="card-line roll-open join-freely">{{ t('story.guild_roll.card.join-freely') }}</p>
                        }
                    </div>
                </div>

                @if (isOwnGuild(guild) && leads()) {
                @if (renameWait(); as date) {
                <p class="note rename-wait">{{ t('story.guild_roll.rename.wait', { date }) }}</p>
                }
                <div class="actions start">
                    @if (!renameWait()) {
                    <button type="button" libGameBtn variant="secondary" class="small rename" (click)="go({ kind: 'rename' })">{{ t('story.guild_roll.rename.open') }}</button>
                    }
                    <button type="button" libGameBtn variant="secondary" class="small edit" (click)="go({ kind: 'edit' })">{{ t('story.guild_roll.edit.open') }}</button>
                </div>
                }

                <app-guild-lamps [guild]="guild" [lamps]="isOwnGuild(guild) ? mine()?.membership?.lamps : undefined" />

                @if (isOwnGuild(guild)) {
                <app-guild-homes [emblem]="guild.emblem" />
                }

                <h4 class="sub-title">{{ t('story.guild_roll.card.facts') }}</h4>
                <dl class="facts">
                    <div class="fact"><dt>{{ t('story.guild_roll.card.rescues') }}</dt><dd>{{ guild.stats.confirmedRescues }}</dd></div>
                    <div class="fact"><dt>{{ t('story.guild_roll.card.raids') }}</dt><dd>{{ guild.stats.raidClaims }}</dd></div>
                    @for (row of badgeRows(guild); track row.key) {
                    <div class="fact"><dt>{{ t(row.key) }}</dt><dd>{{ row.count }}</dd></div>
                    }
                </dl>
                <p class="note rescues-note">{{ t('story.guild_roll.card.rescues-note') }}</p>

                <h4 class="sub-title">{{ t('story.guild_roll.card.roster') }}</h4>
                <ul class="roster">
                    @for (member of guild.members; track member.player.userId) {
                    <li class="member">
                        <p class="member-text">
                            <span class="member-name">{{ member.player.alias }}</span>
                            <span class="member-role">{{ t(roleKey(member.role)) }}</span>
                            <span class="member-place">
                                @if (member.player.teamName) {
                                <span class="member-team">{{ t('story.guild_roll.card.team', { team: member.player.teamName }) }}</span>
                                }
                                @if (isOwnGuild(guild) && lastOnline().get(member.player.userId); as seen) {
                                <span class="member-seen" [class.now]="seen.kind === 'now'">{{ seenText(seen) }}</span>
                                }
                            </span>
                        </p>
                        @if (isOwnGuild(guild)) {
                        <div class="row-actions">
                            @if (mayPromote(member)) {
                            <button type="button" libGameBtn variant="secondary" class="small promote" (click)="promote(member)">
                                {{ t(member.role === 'officer' ? 'story.guild_roll.card.make-leader' : 'story.guild_roll.card.make-officer') }}
                            </button>
                            }
                            @if (mayDemote(member)) {
                            <button type="button" libGameBtn variant="secondary" class="small demote" (click)="demote(member)">
                                {{ t('story.guild_roll.card.make-member') }}
                            </button>
                            }
                            @if (mayRemove(member)) {
                            <button type="button" libGameBtn variant="secondary" class="small remove" (click)="remove(member)">
                                {{ t('story.guild_roll.card.remove') }}
                            </button>
                            }
                        </div>
                        }
                    </li>
                    }
                </ul>

                @if (isOwnGuild(guild) && manages()) {
                <h4 class="sub-title">{{ t('story.guild_roll.applications.heading') }}</h4>
                @if (applications().length > 0) {
                <ul class="requests">
                    @for (application of applications(); track application.id) {
                    <li class="request application">
                        <p class="request-text">{{ t('story.guild_roll.applications.from', { player: application.player.alias }) }}</p>
                        <div class="row-actions">
                            <button type="button" libGameBtn class="small" (click)="accept(application)">{{ t('story.guild_roll.applications.accept') }}</button>
                            <button type="button" libGameBtn variant="secondary" class="small" (click)="decline(application, false)">{{ t('story.guild_roll.decline') }}</button>
                            <button type="button" libGameBtn variant="secondary" class="small" (click)="decline(application, true)">{{ t('story.guild_roll.decline-for-good') }}</button>
                        </div>
                    </li>
                    }
                </ul>
                } @else {
                <p class="note">{{ t('story.guild_roll.applications.none') }}</p>
                }
                <div class="actions start">
                    <button type="button" libGameBtn variant="secondary" class="invite" (click)="go({ kind: 'invite' })">{{ t('story.guild_roll.invite.open') }}</button>
                </div>
                }

                <div class="actions">
                    @if (isOwnGuild(guild)) {
                    <button type="button" libGameBtn variant="secondary" class="leave" (click)="leave(guild)">{{ t('story.guild_roll.card.leave') }}</button>
                    } @else {
                    @if (hasApplied(guild)) {
                    <p class="note applied">{{ t('story.guild_roll.card.applied') }}</p>
                    }
                    @if (mayApply(guild)) {
                    <button type="button" libGameBtn class="apply" [attr.aria-busy]="busyOn('apply') || null" (click)="apply(guild)">{{ t(guild.joinWithoutAsking ? 'story.guild_roll.card.join' : 'story.guild_roll.card.apply') }}</button>
                    }
                    <button type="button" libGameBtn variant="secondary" class="report" (click)="report(guild)">{{ t('story.guild_roll.report.open') }}</button>
                    }
                </div>
                } @else if (cardState() === 'loading') {
                <h3 #viewHeading class="view-title" tabindex="-1" data-lib-focus-target [id]="ids.heading">{{ t('story.guild_roll.card.loading') }}</h3>
                } @else {
                <h3 #viewHeading class="view-title" tabindex="-1" data-lib-focus-target [id]="ids.heading">{{ cardError() }}</h3>
                <div class="actions start">
                    <button type="button" libGameBtn variant="secondary" (click)="reloadGuild()">{{ t('story.guild_roll.retry') }}</button>
                </div>
                }
            </section>
            }

            @case ('found') {
            <section #subview class="view found-view" [attr.aria-labelledby]="ids.heading">
                <h3 #viewHeading class="view-title" tabindex="-1" data-lib-focus-target [id]="ids.heading">{{ t('story.guild_roll.found.heading') }}</h3>
                <p class="intro">{{ t('story.guild_roll.found.intro') }}</p>
                <app-guild-form [busy]="busyOn('found')" [refusal]="formRefusal()" (submitted)="found($event)" (cancelled)="go({ kind: 'roll' })" />
            </section>
            }

            @case ('rename') {
            <section #subview class="view rename-view" [attr.aria-labelledby]="ids.heading">
                <h3 #viewHeading class="view-title" tabindex="-1" data-lib-focus-target [id]="ids.heading">{{ t('story.guild_roll.rename.heading') }}</h3>
                <p class="intro">{{ t('story.guild_roll.rename.intro') }}</p>
                <app-guild-form mode="rename" [guild]="guildCard()" [busy]="busyOn('rename')" [refusal]="formRefusal()" (submitted)="rename($event)" (cancelled)="backToOwnGuild()" />
            </section>
            }

            @case ('edit') {
            <section #subview class="view edit-view" [attr.aria-labelledby]="ids.heading">
                <h3 #viewHeading class="view-title" tabindex="-1" data-lib-focus-target [id]="ids.heading">{{ t('story.guild_roll.edit.heading') }}</h3>
                <p class="intro">{{ t('story.guild_roll.edit.intro') }}</p>
                <app-guild-form mode="edit" [guild]="guildCard()" [busy]="busyOn('edit')" [refusal]="formRefusal()" (submitted)="edit($event)" (cancelled)="backToOwnGuild()" />
            </section>
            }

            @case ('invite') {
            <section #subview class="view invite-view" [attr.aria-labelledby]="ids.heading">
                <div class="actions start">
                    <button type="button" libGameBtn variant="secondary" class="small back" (click)="backToOwnGuild()">{{ t('story.guild_roll.back') }}</button>
                </div>
                <h3 #viewHeading class="view-title" tabindex="-1" data-lib-focus-target [id]="ids.heading">{{ t('story.guild_roll.invite.heading') }}</h3>
                <p class="intro">{{ t('story.guild_roll.invite.intro') }}</p>
                @if (invitable(); as friends) {
                @if (friends.length > 0) {
                <ul class="requests">
                    @for (friend of friends; track friend.userId) {
                    <li class="request friend">
                        <p class="request-text">{{ friend.alias }}</p>
                        <div class="row-actions">
                            <button type="button" libGameBtn class="small" [attr.aria-busy]="busyOn('invite:' + friend.userId) || null" (click)="invite(friend.userId, friend.alias)">
                                {{ t('story.guild_roll.invite.send') }}
                            </button>
                        </div>
                    </li>
                    }
                </ul>
                } @else {
                <p class="note">{{ t('story.guild_roll.invite.none') }}</p>
                }
                } @else {
                <p class="note">{{ t('story.guild_roll.invite.loading') }}</p>
                }
            </section>
            }
            }
            }
            <!-- The page rail, in the footer: in reach however long the list,
                 and at the foot of a phone's screen under a short one. A
                 page owner, so LT/RT and PgUp/PgDn turn the page. -->
            <div pmdDialogFooter>
                @if (paging()) {
                <div #pagerBox appPmdPager data-pmd-arrow-owner (pmdPageTurn)="turnPage($event)">
                    <app-pmd-cursor-rail [list]="pager" (keydown)="onPagerKey($event)" />
                </div>
                }
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 560px;
            }

            .notice:empty {
                display: none;
            }

            .notice,
            .intro,
            .note,
            .sign-in-line,
            .yours-text,
            .request-text,
            .member-text,
            .card-line {
                margin: 0;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.45;
            }

            .notice {
                margin-bottom: 8px;
                color: var(--pmd-info);
            }

            .view {
                display: flex;
                flex-direction: column;
                gap: 8px;
            }

            .view-title {
                margin: 0;
                font-size: calc(16px * var(--ui-font-scale, 1));
                line-height: 1.3;
                overflow-wrap: anywhere;
            }

            .sub-title {
                margin: 6px 0 0;
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1.3;
            }

            .roll-title {
                display: flex;
                align-items: center;
                gap: 0.4em;
            }

            .hall-emblem {
                font-size: calc(32px * var(--ui-font-scale, 1));
            }

            .row-emblem {
                font-size: calc(32px * var(--ui-font-scale, 1));
            }

            .card-emblem {
                font-size: calc(72px * var(--ui-font-scale, 1));
            }

            .yours,
            .request,
            .member,
            .card-head {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 8px;
            }

            .requests,
            .roster {
                display: flex;
                flex-direction: column;
                gap: 6px;
                margin: 0;
                padding: 0;
                list-style: none;
            }

            .request-text,
            .member-text,
            .yours-text {
                flex: 1 1 12em;
                overflow-wrap: anywhere;
            }

            .member-text {
                display: flex;
                flex-wrap: wrap;
                gap: 2px 10px;
            }

            .member-name {
                font-weight: bold;
            }

            /* The team name, and at the row's right end when they were last
               online: under the team name when the row has no room for both. */
            .member-place {
                display: flex;
                flex: 1 1 auto;
                flex-wrap: wrap;
                justify-content: space-between;
                gap: 2px 10px;
            }

            .member-seen:only-child {
                margin-inline-start: auto;
            }

            /* No buttons on this row: its last words reach the row's end. */
            .member > .row-actions:empty {
                display: none;
            }

            .member-seen.now {
                color: var(--pmd-ok);
            }

            .member-role,
            .member-team,
            .member-seen,
            .roll-meta,
            .roll-open {
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.35;
            }

            .roll-open {
                color: var(--pmd-ok);
            }

            /* auto-fill, not auto-fit: one or two guilds keep a tile's width
               and leave the other columns empty, instead of stretching. */
            .roll {
                display: grid;
                grid-template-columns: repeat(auto-fill, minmax(min(100%, 112px), 1fr));
                grid-auto-rows: 1fr;
                gap: 6px;
                margin: 0;
                padding: 0;
                list-style: none;
            }

            .roll > li {
                display: flex;
                min-width: 0;
            }

            /* The card button is a COLUMN. A flex-basis on a child of it is a
               height: the name's old 10em was the blank half of every row. */
            .roll-row {
                align-items: center;
                gap: 2px;
                min-width: 0;
                min-height: 44px;
                padding: 6px;
                text-align: center;
            }

            .tile-emblem {
                font-size: calc(48px * var(--ui-font-scale, 1));
            }

            /* Every line sits at one height across the grid: the name keeps
               two lines whether it fills them or not, and the last line,
               the open mark, is the only one a tile may lack (owner,
               2026-12-22). */
            /* Two lines hold an ordinary 24-letter name with its tag. A wider
               one (all W, or 24 kana) ends in an ellipsis; it is whole in the
               button's accessible name and in the heading of its card. */
            .roll-name {
                display: -webkit-box;
                -webkit-box-orient: vertical;
                -webkit-line-clamp: 2;
                overflow: hidden;
                max-width: 100%;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.2;
                min-height: 2.4em;
                overflow-wrap: anywhere;
            }

            .card-names {
                display: flex;
                flex-direction: column;
                gap: 2px;
                flex: 1 1 14em;
            }

            .facts {
                display: grid;
                grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
                gap: 6px;
                margin: 0;
            }

            .fact {
                display: flex;
                justify-content: space-between;
                gap: 8px;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.4;
            }

            .fact dt,
            .fact dd {
                margin: 0;
            }

            .row-actions,
            .actions {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 6px;
            }

            .actions {
                justify-content: flex-end;
            }

            .actions.start {
                justify-content: flex-start;
            }

            .lib-game-btn.small {
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                padding: 6px 10px;
                min-height: 44px;
            }
        `,
    ],
})
export class GuildRollDialogComponent {
    private readonly trans = inject(TranslationService);
    private readonly guilds = inject(GuildRollService);
    private readonly news = inject(GuildNewsService);
    private readonly auth = inject(PmdAuthService);
    private readonly clock = inject(ServerClock);
    private readonly authFlow = inject(AuthFlowHostService);
    private readonly dialogs = inject(DialogService);
    private readonly friends = inject(FriendsService);
    private readonly save = inject(SaveService);
    private readonly story = inject(StoryStateService);
    private readonly crashReports = inject(CrashReportService);
    private readonly soundFx = inject(LibSoundFxService);
    private readonly injector = inject(Injector);
    private readonly document = inject(DOCUMENT);
    private readonly data = inject<GuildRollDialogData | null>(DIALOG_DATA, { optional: true });

    private static nextId = 0;
    private readonly instance = GuildRollDialogComponent.nextId++;
    protected readonly ids = {
        heading: `pmd-guild-roll-heading-${this.instance}`,
        rollList: `pmd-guild-roll-list-${this.instance}`,
    };
    protected readonly limits = GUILD_LIMITS;

    protected readonly signedIn = this.auth.isSignedIn;
    protected readonly view = signal<GuildRollView>({ kind: 'roll' });
    protected readonly notice = signal('');
    /** The action in flight, by key; one at a time. */
    private readonly busy = signal<string | null>(null);

    // ── the roll ──
    /** The cursor of each page read so far: `[null]` is the first page. */
    private readonly cursors = signal<readonly (string | null)[]>([null]);
    protected readonly pageIndex = signal(0);
    protected readonly rollPage = signal<GuildRollPage | null>(null);
    protected readonly rollState = signal<LoadState>('loading');
    protected readonly rollError = signal('');
    /** The page being read when it is not the one on screen; Try again reads it again. */
    private wantedPage = 0;

    /** What the shared page rail reads and turns. The roll says only whether there is a next page. */
    protected readonly pager: PmdCursorRailHost = {
        total: computed(() => this.pageIndex() * BALANCE.guildRoll.pageSize + (this.rollPage()?.items.length ?? 0)),
        pageIndex: this.pageIndex,
        pageCount: computed(() => this.pageIndex() + (this.rollPage()?.hasMore ? 2 : 1)),
        atStart: computed(() => this.pageIndex() === 0),
        atEnd: computed(() => !this.rollPage()?.hasMore),
        openEnded: computed(() => this.rollPage()?.hasMore ?? false),
        describedBy: signal(''),
        pageBy: direction => this.turnPage(direction),
    };
    /** The roll is up and has a page to turn to. */
    protected readonly paging = computed(
        () => this.signedIn() && this.view().kind === 'roll' && this.rollPage() !== null && this.pager.pageCount() > 1,
    );

    // ── a guild's card ──
    protected readonly guildCard = signal<GuildRollCard | null>(null);
    protected readonly cardState = signal<LoadState>('loading');
    protected readonly cardError = signal('');

    // ── founding ──
    /** api-time's last refusal of what the form sent, shown by the form itself (in-game report, 2026-12-19). */
    protected readonly formRefusal = signal<GuildFormRefusal | null>(null);
    private readonly charter = signal<boolean | null>(null);
    private readonly rankTier = signal<number | null>(null);

    protected readonly mine = this.guilds.mine;
    /** When each member of the caller's own guild was last online, as of the read that said so. */
    protected readonly lastOnline = computed(() => lastOnlineByMember(this.mine()?.membership?.guild.members ?? [], this.clock.now().getTime()));
    private readonly myRole = computed<GuildRole | null>(() => this.mine()?.membership?.role ?? null);
    protected readonly manages = computed(() => canManage(this.myRole()));
    protected readonly leads = computed(() => canEdit(this.myRole()));
    /** The day the caller's guild may next be renamed, in words; null when it may be now. */
    protected readonly renameWait = computed(() => {
        const at = this.mine()?.membership?.renameAvailableAt ?? null;
        return at !== null && Date.parse(at) > Date.now() ? this.dateText(at, { month: 'long', day: 'numeric' }) : null;
    });
    protected readonly applications = computed<readonly GuildRequest[]>(() => this.mine()?.membership?.applications ?? []);

    /** Why the founding form is not offered, as its line's key; null when it is (or not known yet). */
    protected readonly foundBlockKey = computed(() => {
        const mine = this.mine();
        const charter = this.charter();
        const rankTier = this.rankTier();
        if (mine === null || charter === null || rankTier === null) return null;
        const block = foundBlock({
            charter,
            rankTier,
            inGuild: mine.membership !== null,
            rejoinAvailableAt: mine.rejoinAvailableAt,
            now: Date.now(),
        });
        // A member's own guild row already says where they stand.
        if (block === 'in-guild') return null;
        return block === null ? null : FOUND_BLOCK_KEYS[block];
    });
    protected readonly canOfferFound = computed(() => {
        const mine = this.mine();
        return mine !== null && mine.membership === null && this.charter() !== null && this.rankTier() !== null;
    });

    /** Friends who could be invited: everyone not already in the caller's guild. Null while unknown. */
    protected readonly invitable = computed(() => {
        const friends = this.friends.friends();
        if (friends === null) return null;
        const members = new Set(this.mine()?.membership?.guild.members.map(member => member.player.userId) ?? []);
        return friends.filter(friend => !members.has(friend.userId));
    });

    private readonly heading = viewChild<ElementRef<HTMLElement>>('viewHeading');
    private readonly subview = viewChild<ElementRef<HTMLElement>>('subview');
    private readonly rollList = viewChild<ElementRef<HTMLElement>>('rollList');
    private readonly pagerBox = viewChild<ElementRef<HTMLElement>>('pagerBox');
    /** The guild whose tile opened the card on screen; null when something else did. */
    private openedTile: number | null = null;
    /** The tile that takes focus once the roll has been read again. */
    private returnToTile: number | null = null;
    private releaseClaim: (() => void) | null = null;
    private claimedOn: HTMLElement | null = null;
    private started = false;

    constructor() {
        // On any page but the roll, B goes back to the roll rather than closing the dialog.
        effect(() => {
            const element = this.subview()?.nativeElement ?? null;
            if (element === this.claimedOn) return;
            this.releasePageClaim();
            if (element) {
                this.claimedOn = element;
                this.releaseClaim = this.dialogs.claimInput({ element, cancel: () => this.back() });
            }
        });
        inject(DestroyRef).onDestroy(() => this.releasePageClaim());
        // What the board shows, the square does not say again. The own guild's
        // card lists who asks to join, the roll the caller's invites.
        effect(() => {
            const mine = this.mine();
            const view = this.view();
            if (!mine) return;
            const invites = view.kind === 'roll';
            const requests = view.kind === 'guild' && view.id === mine.membership?.guild.id && this.cardState() === 'ready';
            untracked(() => this.news.seen(mine, { invites, requests })).catch(this.crashReports.reportRejection('GuildRollDialog.news'));
        });
        // Read once there is an account: at once, or when the player signs in over the dialog.
        effect(() => {
            if (this.signedIn() && !this.started) {
                this.started = true;
                this.start();
            }
        });
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    protected label(guild: { name: string; tag: string }): string {
        return guildLabel(this.trans, guild);
    }

    /** The Lampkeepers' mark in the heading, and its name. */
    protected readonly hallEmblem = LAMPKEEPERS_EMBLEM;
    protected readonly hallEmblemLabelKey = LAMPKEEPERS_EMBLEM_LABEL_KEY;

    protected emblemText(emblem: GuildEmblem): string {
        return emblemLabel(this.trans, emblem);
    }

    protected roleKey(role: GuildRole): string {
        return GUILD_ROLE_KEYS[role];
    }

    protected busyOn(key: string): boolean {
        return this.busy() === key;
    }

    protected badgeRows(guild: GuildCard): { key: string; count: number }[] {
        // A badge this build does not know (added after it) is left out, as a player card leaves it out.
        const views: Readonly<Record<string, PlayerBadgeView | undefined>> = PLAYER_BADGE_VIEWS;
        return guild.stats.membersByBadge.flatMap(row => {
            const view = views[row.badge];
            return view ? [{ key: view.nameKey, count: row.count }] : [];
        });
    }

    protected monthYear(iso: string): string {
        return this.dateText(iso, { year: 'numeric', month: 'long' });
    }

    private dateText(iso: string, format: Intl.DateTimeFormatOptions): string {
        const date = new Date(iso);
        if (Number.isNaN(date.getTime())) return '';
        const lang = this.trans.getCurrentLang() || 'en';
        try {
            return new Intl.DateTimeFormat(lang, format).format(date);
        } catch {
            return new Intl.DateTimeFormat('en', format).format(date);
        }
    }

    protected seenText(seen: LastOnline): string {
        switch (seen.kind) {
            case 'now':
                return this.t('story.guild_roll.card.online-now');
            case 'ago':
                return this.t('story.guild_roll.card.last-online', { when: agoText(seen.value, seen.unit, this.trans.getCurrentLang() || 'en') });
            case 'over-kept':
                return this.t('story.guild_roll.card.last-online-over', { days: GUILD_LAST_ONLINE.keptDays });
            case 'while':
                return this.t('story.guild_roll.card.last-online-while');
        }
    }

    protected isOwnGuild(guild: GuildSummary): boolean {
        return this.mine()?.membership?.guild.id === guild.id;
    }

    protected hasApplied(guild: GuildSummary): boolean {
        return this.mine()?.applications.some(application => application.guild.id === guild.id) ?? false;
    }

    /**
     * Apply is offered to a player in no guild, and again to one already
     * waiting when the guild now lets them join without asking (doc 87 §6.5);
     * the server says the rest (`rejoin-wait`, `guild-full`).
     */
    protected mayApply(guild: GuildRollCard): boolean {
        const mine = this.mine();
        return mine !== null && mine.membership === null && (guild.joinWithoutAsking === true || !this.hasApplied(guild));
    }

    private isSelf(member: GuildMember): boolean {
        return member.player.userId === this.auth.user()?.id;
    }

    protected mayPromote(member: GuildMember): boolean {
        return canPromote(this.myRole(), member.role, this.isSelf(member));
    }

    protected mayDemote(member: GuildMember): boolean {
        return canDemote(this.myRole(), member.role, this.isSelf(member));
    }

    protected mayRemove(member: GuildMember): boolean {
        return canRemove(this.myRole(), member.role, this.isSelf(member));
    }

    // ── navigation ──

    /** Show page `view`, loading what it reads, and put focus on its heading. */
    go(view: GuildRollView): void {
        this.view.set(view);
        this.returnToTile = null;
        this.notice.set('');
        this.formRefusal.set(null);
        if (view.kind === 'guild') void this.loadGuild(view.id);
        if (view.kind === 'invite') void this.friends.refresh();
        if (view.kind === 'roll') void this.loadPage();
        this.focusHeading();
    }

    protected openGuild(id: number): void {
        this.openedTile = null;
        this.go({ kind: 'guild', id });
    }

    /** Open a guild from its tile on the roll, which is where Back returns to. */
    protected openTile(id: number): void {
        this.openGuild(id);
        this.openedTile = id;
    }

    /** B or Back on a page: the invite list, Rename and Edit go back to the guild's card, anything else to the roll. */
    back(): void {
        const from = this.view().kind;
        if (from === 'invite' || from === 'rename' || from === 'edit') return this.backToOwnGuild();
        this.go({ kind: 'roll' });
        if (from === 'guild') this.returnToTile = this.openedTile;
    }

    /** The arrows on a tile (`rollTileStep`); past the grid's edge, the dialog's own walk goes on. */
    protected onTileKey(event: KeyboardEvent, index: number): void {
        const tiles = this.rollTiles();
        const step = rollTileStep(tiles.map(tile => tile.getBoundingClientRect()), index, event.key);
        if (!step) return;
        event.preventDefault();
        event.stopPropagation();
        if ('to' in step) {
            this.soundFx.play('menuSelect', { volume: UI_SFX_VOLUME.menuNav });
            tiles[step.to]?.focus();
            return;
        }
        // Down from the last row is the pager, past the body's scroll bar, which would keep Up and Down.
        const arrow = step.leave === 1 ? this.pagerArrows()[0] : undefined;
        if (arrow) {
            this.soundFx.play('menuSelect', { volume: UI_SFX_VOLUME.menuNav });
            arrow.focus();
            return;
        }
        // The walk steps from the focused control in DOM order, so it leaves from the grid's end tile.
        tiles.at(step.leave === 1 ? -1 : 0)?.focus();
        this.dialogs.walkFocus(step.leave);
    }

    /** The arrows on the pager: across its own two, up to the last tile, and past it the dialog's walk. */
    protected onPagerKey(event: KeyboardEvent): void {
        const direction = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : 0;
        if (direction === 0) return;
        event.preventDefault();
        event.stopPropagation();
        const across = event.key === 'ArrowLeft' || event.key === 'ArrowRight';
        const arrows = this.pagerArrows();
        const beside = across ? arrows[arrows.indexOf(this.document.activeElement as HTMLButtonElement) + direction] : undefined;
        const target = beside ?? (direction === -1 ? this.rollTiles().at(-1) : undefined);
        if (!target) return this.dialogs.walkFocus(direction);
        this.soundFx.play('menuSelect', { volume: UI_SFX_VOLUME.menuNav });
        target.focus();
    }

    protected backToOwnGuild(): void {
        const own = this.mine()?.membership?.guild.id;
        this.go(own === undefined ? { kind: 'roll' } : { kind: 'guild', id: own });
    }

    protected signIn(): void {
        this.authFlow.openSignIn().catch(this.crashReports.reportRejection('GuildRollDialog.signIn'));
    }

    // ── reads ──

    private start(): void {
        void this.guilds.loadMine().then(read => {
            if (!read.ok) this.say(GUILD_OUTCOME_KEYS[read.outcome]);
        });
        const guildId = this.data?.guildId;
        if (guildId === undefined) void this.loadPage();
        else this.openGuild(guildId);
        void this.loadFoundFacts();
    }

    private async loadFoundFacts(): Promise<void> {
        try {
            const [charter, profile] = await Promise.all([this.story.hasBeat(GUILD_FOUND_CHARTER_BEAT), this.save.getProfile()]);
            this.charter.set(charter);
            this.rankTier.set(rankForRp(profile.rankPoints).tier);
        } catch (error) {
            this.crashReports.reportRejection('GuildRollDialog.foundFacts')(error);
        }
    }

    /**
     * Read page `index` (its cursor came with the page before it). A page
     * already up stays up until the new one is here, so the dialog does not
     * shrink and grow at every turn and the pressed arrow keeps its focus.
     */
    async loadPage(index = this.wantedPage): Promise<void> {
        this.wantedPage = index;
        if (this.rollPage() === null || this.rollState() === 'error') this.rollState.set('loading');
        const read = await this.guilds.loadRoll(this.cursors()[index] ?? null);
        if (this.wantedPage !== index) return;
        if (!read.ok) {
            this.rollError.set(this.t(GUILD_OUTCOME_KEYS[read.outcome]));
            this.rollState.set('error');
            this.returnToTile = null;
            return;
        }
        // LT/RT or PgUp/PgDn from a tile: the cursor keeps its place on the page that replaces it.
        const at = index === this.pageIndex() ? -1 : this.rollTiles().indexOf(this.document.activeElement as HTMLElement);
        if (at >= 0) {
            afterNextRender(
                () => {
                    const tiles = this.rollTiles();
                    tiles[Math.min(at, tiles.length - 1)]?.focus();
                },
                { injector: this.injector },
            );
        }
        this.pageIndex.set(index);
        this.rollPage.set(read.data);
        const next = read.data.hasMore ? read.data.nextCursor : null;
        this.cursors.update(cursors => [...cursors.slice(0, index + 1), ...(next === null ? [] : [next])]);
        this.rollState.set('ready');
        this.focusReturnTile();
    }

    /** One page on or back, from the page on screen; nothing past either end. */
    protected turnPage(direction: 1 | -1): void {
        const index = this.pageIndex() + direction;
        if (index < 0 || index >= this.cursors().length) return;
        void this.loadPage(index);
    }

    private async loadGuild(id: number): Promise<void> {
        this.guildCard.set(null);
        this.cardState.set('loading');
        const read = await this.guilds.loadGuild(id);
        const view = this.view();
        if (view.kind !== 'guild' || view.id !== id) return;
        if (read.ok) {
            this.guildCard.set(read.data);
            this.cardState.set('ready');
        } else {
            this.cardError.set(this.t(GUILD_OUTCOME_KEYS[read.outcome]));
            this.cardState.set('error');
        }
        this.focusHeading();
    }

    protected reloadGuild(): void {
        const view = this.view();
        if (view.kind === 'guild') void this.loadGuild(view.id);
    }

    // ── writes ──

    /**
     * One write at a time: run it, say how it went, and re-read the page it
     * changed. `refused`, when given, says a refusal instead of the notice;
     * `success` is read once the write is done, for one that ends two ways.
     */
    private async act(
        key: string,
        run: () => Promise<GuildOutcome>,
        success: string | (() => string),
        params?: Record<string, string | number>,
        refused?: (outcome: GuildOutcome) => void,
    ): Promise<boolean> {
        if (this.busy() !== null) return false;
        this.busy.set(key);
        try {
            const outcome = await run();
            if (outcome !== 'ok' && refused) refused(outcome);
            else if (outcome === 'ok') this.say(typeof success === 'string' ? success : success(), params);
            else this.say(GUILD_OUTCOME_KEYS[outcome], params);
            return outcome === 'ok';
        } finally {
            this.busy.set(null);
        }
    }

    /**
     * Found from the form. A refusal is said BY the form, under the field it
     * is about or beside Found: the notice sits at the top of the dialog, out
     * of sight of a button at the foot of a long form, and a player saw only
     * "Founding…" flick back to "Found the Guild" (in-game report, 2026-12-19).
     */
    async found(request: FoundGuildRequest): Promise<void> {
        this.formRefusal.set(null);
        const done = await this.act(
            'found', () => this.guilds.found(request), 'story.guild_roll.found.done', { guild: this.label(request) }, this.refuseForm,
        );
        if (!done) return;
        // Founded. If the standing read after it did not come back, the roll
        // still shows it; never leave the player on a form they already sent.
        const own = this.mine()?.membership?.guild.id;
        this.go(own === undefined ? { kind: 'roll' } : { kind: 'guild', id: own });
        this.say('story.guild_roll.found.done', { guild: this.label(request) });
    }

    /** A refused form says why itself (`found`). */
    private readonly refuseForm = (outcome: GuildOutcome): void =>
        this.formRefusal.set({ field: guildFormRefusalField(outcome), text: this.t(GUILD_OUTCOME_KEYS[outcome]) });

    /** Rename the caller's guild. The name it has already is not sent: that would spend the week's one rename. */
    protected async rename({ name }: FoundGuildRequest): Promise<void> {
        const guild = this.guildCard();
        if (!guild) return;
        const change = name === guild.name ? null : () => this.guilds.rename(name);
        await this.saveGuild('rename', change, 'story.guild_roll.rename.done', { guild: this.label({ name, tag: guild.tag }) });
    }

    /** Save the Edit page: only what was changed is sent. */
    protected async edit(request: GuildFormRequest): Promise<void> {
        const guild = this.guildCard();
        if (!guild) return;
        const change = guildSettingsChange(guild, request);
        await this.saveGuild('edit', change && (() => this.guilds.updateSettings(change)), 'story.guild_roll.edit.done');
    }

    /** Send one of the leader's forms and go back to the guild's card; a null `run` had nothing to send. */
    private async saveGuild(
        key: 'rename' | 'edit',
        run: (() => Promise<GuildOutcome>) | null,
        success: string,
        params?: Record<string, string | number>,
    ): Promise<void> {
        if (!run) {
            this.backToOwnGuild();
            this.say('story.guild_roll.unchanged');
            return;
        }
        this.formRefusal.set(null);
        if (!(await this.act(key, run, success, params, this.refuseForm))) return;
        this.backToOwnGuild();
        this.say(success, params);
    }

    protected async accept(request: GuildRequest): Promise<void> {
        const success = request.kind === 'invite' ? 'story.guild_roll.invites.joined' : 'story.guild_roll.applications.accepted';
        const params = { guild: this.label(request.guild), player: request.player.alias };
        const done = await this.act(`request:${request.id}`, () => this.guilds.accept(request.id), success, params);
        if (!done) return;
        if (request.kind === 'invite') {
            this.go({ kind: 'guild', id: request.guild.id });
            this.say(success, params);
        } else {
            this.reloadGuild();
        }
    }

    protected async decline(request: GuildRequest, forGood: boolean): Promise<void> {
        if (forGood) {
            const sure = await this.dialogs.confirm({
                title: this.t('story.guild_roll.never.title'),
                body: this.t(request.kind === 'invite' ? 'story.guild_roll.never.invite' : 'story.guild_roll.never.application', {
                    guild: this.label(request.guild),
                    player: request.player.alias,
                }),
                confirmLabel: this.t('story.guild_roll.decline-for-good'),
                cancelLabel: this.t('story.guild_roll.cancel'),
                defaultTo: 'cancel',
            });
            if (!sure) return;
        }
        await this.act(`request:${request.id}`, () => this.guilds.decline(request.id, forGood), 'story.guild_roll.declined', {
            guild: this.label(request.guild),
        });
    }

    /** Apply, then say which it was: a member at once, or an application that waits. Only the standing read after it knows. */
    protected async apply(guild: GuildCard): Promise<void> {
        await this.act(
            'apply',
            () => this.guilds.apply(guild.id),
            () => (this.isOwnGuild(guild) ? 'story.guild_roll.invites.joined' : 'story.guild_roll.card.applied-now'),
            { guild: this.label(guild) },
        );
        this.reloadGuild();
    }

    protected async invite(userId: number, alias: string): Promise<void> {
        await this.act(`invite:${userId}`, () => this.guilds.invite(userId), 'story.guild_roll.invite.sent', { player: alias });
    }

    protected async leave(guild: GuildCard): Promise<void> {
        const alone = guild.members.length === 1;
        const sure = await this.dialogs.confirm({
            title: this.t('story.guild_roll.card.leave'),
            body: this.t(alone ? 'story.guild_roll.leave.body-last' : 'story.guild_roll.leave.body', { guild: this.label(guild) }),
            confirmLabel: this.t('story.guild_roll.card.leave'),
            cancelLabel: this.t('story.guild_roll.cancel'),
            defaultTo: 'cancel',
        });
        if (!sure) return;
        const done = await this.act('leave', () => this.guilds.leave(), 'story.guild_roll.leave.done', { guild: this.label(guild) });
        if (done) {
            this.go({ kind: 'roll' });
            this.say('story.guild_roll.leave.done', { guild: this.label(guild) });
        }
    }

    protected async remove(member: GuildMember): Promise<void> {
        const sure = await this.dialogs.confirm({
            title: this.t('story.guild_roll.card.remove'),
            body: this.t('story.guild_roll.remove.body', { player: member.player.alias }),
            confirmLabel: this.t('story.guild_roll.card.remove'),
            cancelLabel: this.t('story.guild_roll.cancel'),
            defaultTo: 'cancel',
        });
        if (!sure) return;
        const done = await this.act(`member:${member.player.userId}`, () => this.guilds.remove(member.player.userId), 'story.guild_roll.remove.done', {
            player: member.player.alias,
        });
        if (done) this.reloadGuild();
    }

    protected async promote(member: GuildMember): Promise<void> {
        const toLeader = member.role === 'officer';
        if (toLeader) {
            const sure = await this.dialogs.confirm({
                title: this.t('story.guild_roll.card.make-leader'),
                body: this.t('story.guild_roll.promote.leader-body', { player: member.player.alias }),
                confirmLabel: this.t('story.guild_roll.card.make-leader'),
                cancelLabel: this.t('story.guild_roll.cancel'),
                defaultTo: 'cancel',
            });
            if (!sure) return;
        }
        const done = await this.act(
            `member:${member.player.userId}`,
            () => this.guilds.promote(member.player.userId),
            toLeader ? 'story.guild_roll.promote.leader-done' : 'story.guild_roll.promote.officer-done',
            { player: member.player.alias },
        );
        if (done) this.reloadGuild();
    }

    protected async demote(member: GuildMember): Promise<void> {
        const done = await this.act(`member:${member.player.userId}`, () => this.guilds.demote(member.player.userId), 'story.guild_roll.demote.done', {
            player: member.player.alias,
        });
        if (done) this.reloadGuild();
    }

    /** Report a guild's name, tag or emblem: asked first, then sent naming its leader. */
    protected async report(guild: GuildCard): Promise<void> {
        if (this.busy() !== null) return;
        const sure = await this.dialogs.confirm({
            title: this.t('story.guild_roll.report.title', { guild: this.label(guild) }),
            body: this.t('story.guild_roll.report.body'),
            confirmLabel: this.t('story.guild_roll.report.send'),
            cancelLabel: this.t('story.guild_roll.cancel'),
            defaultTo: 'cancel',
        });
        if (!sure) return;
        this.busy.set('report');
        try {
            const outcome = await this.guilds.report(guild);
            this.say(GUILD_REPORT_OUTCOME_KEYS[outcome], { guild: this.label(guild) });
        } finally {
            this.busy.set(null);
        }
    }

    // ── helpers ──

    private say(key: string, params?: Record<string, string | number>): void {
        this.notice.set(this.t(key, params));
    }

    private focusHeading(): void {
        afterNextRender(() => this.heading()?.nativeElement.focus(), { injector: this.injector });
    }

    /** The pager's arrows that have a page to turn to. */
    private pagerArrows(): HTMLButtonElement[] {
        return Array.from(this.pagerBox()?.nativeElement.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);
    }

    private rollTiles(): HTMLElement[] {
        return Array.from(this.rollList()?.nativeElement.querySelectorAll<HTMLElement>('.roll-row') ?? []);
    }

    /**
     * Focus the tile Back returns to, once the roll is drawn again. It waits on
     * the page's heading meanwhile, and stays wherever the player has moved it
     * since. A guild no longer on this page leaves it on the heading.
     */
    private focusReturnTile(): void {
        const id = this.returnToTile;
        this.returnToTile = null;
        if (id === null) return;
        afterNextRender(
            () => {
                const active = this.document.activeElement;
                if (active !== this.heading()?.nativeElement && active !== this.document.body) return;
                this.rollTiles().find(tile => tile.dataset['guildId'] === String(id))?.focus();
            },
            { injector: this.injector },
        );
    }

    private releasePageClaim(): void {
        this.releaseClaim?.();
        this.releaseClaim = null;
        this.claimedOn = null;
    }
}
