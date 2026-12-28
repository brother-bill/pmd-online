import { LiveAnnouncer } from '@angular/cdk/a11y';
import {
    ChangeDetectionStrategy,
    Component,
    DOCUMENT,
    DestroyRef,
    Injector,
    afterNextRender,
    computed,
    effect,
    inject,
    signal,
    untracked,
} from '@angular/core';
import {
    LIB_GAME_CHOICE,
    LibGameButtonDirective,
    LibGamePopoverComponent,
    LibGamepadButton,
    LibIconComponent,
    type LibGamePopoverRect,
} from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import type { AccessoryFit, PlayerCard, PlayerReportReason } from '@singularity/pmd-contracts';
import { GUILD_ROLL_DIALOG } from '../../../../core/dialogs/guild-roll.dialog';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { PlayerAliasService } from '../../../../core/services/alias/player-alias.service';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { TouchDeviceService } from '../../../../core/services/touch-device/touch-device.service';
import { PlayerBadgesComponent } from '../../../../shared/components/player-badges/player-badges.component';
import { RankBadgeComponent } from '../../../../shared/components/rank-badge/rank-badge.component';
import { RegisterOriginBadgeComponent } from '../../../../shared/components/register-origin-badge/register-origin-badge.component';
import { SpeciesArtNoteComponent } from '../../../../shared/components/species-art-note/species-art-note.component';
import { rankBadgeView } from '../../../../shared/config/rank.config';
import { wornAccessoryFit } from '../../../../shared/config/accessories.config';
import { openWardrobe } from '../../../../shared/components/dialog/wardrobe-dialog/wardrobe-dialog.component';
import { pokemonName } from '../../../../shared/lib/team/pokemon-nickname';
import { PmdBandSheetDirective } from '../../../../shared/directives/band-sheet.directive';
import { PortraitLoaderService } from '../../../../shared/lib/portraits/portrait-loader.service';
import { registerOriginBadge } from '../../../../shared/lib/roster/register-origin-badge';
import { loadSpeciesArt, portraitOf, type SpeciesArt } from '../../../../shared/lib/portraits/species-portrait';
import type { PlayerCardPresence } from '../../services/player-card/player-card-target';
import { cardBadges, playerBadgesOf } from '../../../../shared/lib/player-badges/player-badges';
import {
    FriendActionComponent,
    type WorldFriendTarget,
} from '../../../multiplayer/ui/dialog/friend-action/friend-action.component';
import { FriendsService, type FriendsOutcome } from '../../../multiplayer/services/friends.service';
import { ChatService } from '../../../multiplayer/services/chat.service';
import {
    PARTY_INVITE_OUTCOME_KEYS,
    PartyInviteService,
    type PartyInviteOutcome,
} from '../../../multiplayer/services/party-invite.service';
import {
    PlayerProfileService,
    type WorldPeerProfileResult,
} from '../../../multiplayer/services/player-profile.service';
import type { AccessorySlot } from '../../../../shared/lib/sprites/accessory-pose';
import { GuildMarkService } from '../../services/guild-roll/guild-mark.service';
import { GUILD_OUTCOME_KEYS } from '../../services/guild-roll/guild-roll.model';
import { GuildRollService } from '../../services/guild-roll/guild-roll.service';
import { GuildEmblemComponent } from '../guild-emblem/guild-emblem.component';
import { emblemLabel, guildLabel } from '../guild-emblem/guild-emblem-text';
import { GuildmateHomeService } from '../../services/player-card/guildmate-home.service';
import { OwnLookService } from '../../services/player-card/own-look.service';
import { PlayerCardService } from '../../services/player-card/player-card.service';
import { PlayerReportService } from '../../services/player-card/player-report.service';
import {
    loadedCard,
    ownLookSlots,
    PLAYER_CARD_FIGURE_STAGE_EM,
    playerCardFigureScale,
    playerCardFriendId,
    playerCardGuild,
    playerCardLevel,
    playerCardOrigin,
    playerCardStatRows,
    playerCardTeamLine,
    playerCardWorldActions,
    REPORT_OUTCOME_KEYS,
    REPORT_REASON_OPTIONS,
    wearInSlot,
} from './player-card.model';

/**
 * B backs out of the card, as it backs out of every other surface: out of
 * Edit look first, then the card. The press reaches the card through its
 * `DialogService.claimInput`, which also walks the d-pad and clicks A.
 */
export const PLAYER_CARD_PAD_CLOSE = LibGamepadButton.B;

/**
 * The player card (parent #4541): who another player on a town map is.
 * Their Pokémon in what it wears, the name over their ghost, their rescue
 * team, rank and level, the records the server has, Add friend, and for a
 * stranger in the world Invite and Mute & hide.
 *
 * ## Where it stands
 *
 * A canvas sibling (`phaser-game.component.html`), drawn from
 * `PlayerCardService`, which the town maps fill (a click, a tap, `[E]` or
 * the pad on a ghost). It is ngx-ui's `lib-game-popover` at the seam's live
 * anchor, the ghost's box in client px: the host is a fixed, full-viewport
 * layer that takes no pointer events, so client px ARE the popover's offset
 * parent's coordinates, and only the card takes clicks. A ghost walking off
 * camera publishes no anchor, and the card stays where the ghost was last
 * seen rather than jumping to a corner.
 *
 * On a portrait phone (`TouchDeviceService.isPortraitTouch`) the canvas is a
 * strip a card cannot stand beside, so the same popover renders through
 * `PmdBandSheetDirective` as a sheet, unanchored, with 44px rows and a Close
 * of its own (the deck's B is under the sheet). It stands on the screen's
 * bottom edge and fills the band under the canvas at the least. A card
 * taller than that band goes up over the canvas, so the whole card shows
 * with the deck up and with it hidden (a controller or a keyboard in use),
 * when there is no band.
 *
 * ## What it shows
 *
 *  - The figure the map drew (`snapshotFigure`); until then, or when it
 *    cannot be drawn, the species portrait (`loadSpeciesArt`); with no
 *    portrait either, the "No art yet" note. Never placeholder art.
 *  - The presence name (a pseudonym in Zosma, a team name in a party) as
 *    the heading, and the server card's team name under it when it differs.
 *  - The rank badge, in words, and the level (presence first, else the
 *    server's leader level).
 *  - Their badges (#6137: SOS Rescuer, Helper, Playtester), each a pill
 *    with its name in words and an info button saying what it means
 *    (`PlayerBadgesComponent`). A peer's come from the server's card, the
 *    player's own from `GET /pmd/players/me` (`PlayerAliasService`), and
 *    Helper merges presence `helper` and `MyPlayerCard.helper` with the
 *    list's `helper` id, so it shows once. The strip is the card's LAST
 *    row, under the actions: its info buttons are controls, and above the
 *    actions the first of them would take the opening's focus (the
 *    popover focuses its first control) and pop its bubble over the card.
 *  - "Caught in Cobblemon" (or "From Twitch") under the species, when the
 *    Pokémon came from another game (`playerCardOrigin`, owner
 *    2026-12-06): the own card reads its roster entry, a world peer's the
 *    register through the server's card, and a peer with no server card
 *    shows nothing. Words in the figure's caption, the icon decoration.
 *  - The server's records, a null one left out.
 *  - `app-friend-action` for the world target, only when a card came back:
 *    never for a guest (no account session) or a peer with no world between
 *    us (a pure-P2P party-mate). Its outcome is spoken in one polite live
 *    region, which is there from the card's first frame.
 *
 * ## The player's own card, and Edit look (#4561)
 *
 * A click or tap on your own walker, `[E]` with nothing in reach, or the
 * Tab menu's Friends → Your card opens this same card about yourself
 * (`PlayerCardTarget.own`): no friend action and no server records, and an
 * Edit look button. Edit look is a toggle (`aria-expanded`) that swaps the
 * records for one radio group a slot (`libGameChoice` + `libGameRadio`):
 * "none" and every piece the player may wear there (`ownLookSlots`; an
 * unowned piece is not listed). Choosing one redraws the figure at once
 * (`PlayerCardService.previewLook`, the map's `snapshotFigure`) and saves it
 * (`OwnLookService`, through `AppearanceService`), which dresses the walker
 * and tells the room. A save that fails puts the last saved look back on the
 * figure and says so in the live region. The toggle stays in the DOM through
 * both modes, so focus on it is never dropped; leaving Edit look from inside
 * it (Done, Escape, B) puts focus back on it first. An opening asked for
 * in Edit look (`PlayerCardService.opensInLook`: Smeargle's look studio in
 * the square) starts with it open, exactly as if the toggle had been
 * pressed, and leaves it the same way.
 *
 * Adjust, beside Done once the pieces are in, opens the Wardrobe dialog on
 * its Adjust tab for the same Pokémon (`openWardrobe`), over the card. It
 * waits for Edit look's own saves first (`OwnLookService.settled`), so the
 * dialog starts from the look on the card, and what the dialog saves becomes
 * the card's look and its last saved one: neither can write an older look
 * over the other's. The walker and the room hear the dialog's save as they
 * hear Edit look's. Focus comes back to Adjust.
 *
 * ## Report player (#5820)
 *
 * A peer's card whose server card came back (so: signed in, a world between
 * us) carries Report, beside Add friend. It follows the chat line's Report
 * (`ChatService.reportLine`): Report is a toggle (`aria-expanded`) that
 * swaps the records for a short reason picker, one radio a reason in the
 * contract's order (`PLAYER_REPORT_REASONS`), and Send report. The outcome
 * is spoken in the live region; once it is in, the picker shuts, focus goes
 * back to the toggle, and the toggle reads Reported (`aria-disabled`) for
 * the rest of the session (`PlayerReportService`). Escape and B shut the
 * picker first, as they shut Edit look. The report lands in the admin
 * player inspector; nothing about the reported player changes.
 *
 * ## Invite and Mute & hide (doc 50 §7a.2, §10.3, #6461)
 *
 * A stranger's card (a world between us, not our own party:
 * `playerCardWorldActions`) carries the world roster row's two actions,
 * with the roster's words, and neither waits on the server's card:
 *
 *  - Invite (`PartyInviteService.invite`, which creates a party first and
 *    asks the online-play gate for it). The answer (sent, joined, declined,
 *    busy, party full, no answer) is the roster's line, spoken in the live
 *    region as it changes on this opening; the button is `aria-disabled`
 *    while one is out, never `disabled`, so the pad keeps its focus.
 *  - Mute & hide (`ChatService.toggleMute`, the roster's mute list, keyed on
 *    the pseudonym the card is headed with). It hides their ghost, so the
 *    card closes with it, and the page's live region says who was muted and
 *    that Who's here is where they are unmuted. One press, no confirmation:
 *    a safety action that asks first is one a player stops using.
 *
 * A party-mate's card offers neither (§10.3: hiding never applies to your own
 * party), nor does the player's own. Both step aside while the reason picker
 * is open, as Add friend does.
 *
 * ## Message and Block (doc 84 §4.2, §4.3)
 *
 * A friend's card carries Message while a direct message would reach them
 * (`ChatService.canMessage`): the card goes, and the chat opens on them. The
 * server's card names no account, so the friend is found on the friends list
 * (`playerCardFriendId`); with no single match there is no Message.
 *
 * Block is offered wherever Report is: any peer whose server card came back.
 * It asks first (`DialogService.confirm`, Cancel focused), saying what it
 * ends. A friend is blocked by account id, anyone else by the relay's card
 * token, asked for again when the card's own is old (`PlayerProfileService`
 * keeps one only while it is live). Once it is in, the existing mute goes on
 * their pseudonym (their ghost and party invites go with it), the card
 * closes, and the page's live region says so.
 *
 * ## A guildmate's card (doc 102 §4 idea 1)
 *
 * Opened over the Pokémon standing in for them in the hall's Guild corner
 * (`PlayerCardTarget.guildmate`): their card off the Guild's roster, so
 * their team, rank, badges and Guild are there with no request. Add friend
 * goes by account, and Visit home (`GuildmateHomeService`) shows once the
 * server has said their home is open to this player. They are not on the
 * map, so nothing that acts on a peer is offered.
 *
 * ## Their Guild (doc 102 §4 idea 5)
 *
 * A peer's card names the Guild the server says they wear, on a button that
 * opens that Guild's own card on the Guild Roll, and says "Guildmate" when it
 * is this player's too. The player's own card has the switch that hides it
 * from everybody else (`GuildMarkService`). Both are there only while the
 * server sends them.
 *
 * ## Focus and closing
 *
 * Escape inside it (the popover's own), pad B while it holds focus, or its
 * Close; in Edit look, Escape and B leave Edit look first. While focus is
 * inside, the card claims the pad (`DialogService.claimInput`): the d-pad
 * walks its controls (Left/Right change a slot's piece, Up/Down move between
 * slots), A presses, B backs out, as in a dialog. An opening by key or
 * pad, a menu row, a click or a tap alike moves focus to the card's first
 * control, with the game ring on it. While the card is up it is modal for
 * the map (`PlayerCardService.capturesInput`, owner 2026-12-06): the walker
 * takes no key, stick or click walk, and a press on the canvas closes the
 * card instead of walking. On close, focus inside the card is released to
 * the page, which is where the game reads its keys (Phaser listens on
 * window, and the canvas itself is never focusable:
 * `scope-phaser-keyboard.ts`).
 *
 * ## How it looks (owner 2026-11-20)
 *
 * The navy HUD panel (`--dhud-panel-*`, `--dhud-frame-soft`), opaque, so
 * nothing on the map reads through it; the map also hides its walk-up
 * prompt while a card is up. The figure is the hero: drawn nearest-neighbor
 * at a whole-number scale, at least 3x (`playerCardFigureScale`), on a stage
 * with a pedestal, bobbing one sprite pixel times `--ui-motion-shift` (still
 * under Reduce motion). The records are icon tiles, and Add friend is the
 * primary button (`FriendActionComponent`'s `emphasis`).
 *
 * Screen space: one font size off `--ui-magnification` on the host (and on
 * the sheet, which leaves the host's DOM for the overlay container), `em`
 * for every other length, real px only for the 44px and 24px tap floors and
 * the safe-area inset. Explicit unitless line-heights.
 */
@Component({
    selector: 'app-player-card',
    standalone: true,
    imports: [
        LibGamePopoverComponent,
        LibGameButtonDirective,
        LibIconComponent,
        ...LIB_GAME_CHOICE,
        PmdBandSheetDirective,
        PlayerBadgesComponent,
        RankBadgeComponent,
        RegisterOriginBadgeComponent,
        SpeciesArtNoteComponent,
        FriendActionComponent,
        GuildEmblemComponent,
    ],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @for (card of cards(); track card.opening) {
        <ng-template [appPmdBandSheet]="sheet()">
        <lib-game-popover
            class="player-card lib-game-focus-strong"
            [class.sheet]="sheet()"
            [class.editing]="editing()"
            [anchor]="sheet() ? null : placed()"
            [ariaLabelledby]="headingId"
            focusOnOpen
            [restoreFocus]="false"
            (dismiss)="back()"
            (focusin)="onFocusIn($event)"
            (focusout)="onFocusOut($event)">
            <div class="head">
                <!-- The hero: the figure on a little stage, every sprite
                     pixel a whole square of screen pixels (figureScale). -->
                <figure class="figure">
                    <div class="stage" [style.--figure-px]="figurePx()">
                        <span class="pedestal" aria-hidden="true"></span>
                        @if (card.target.figure; as figure) {
                        <img class="art figure-art" [class.sized]="figureSize() !== null" [src]="figure" alt=""
                            [style.width.px]="figureSize()?.width" [style.height.px]="figureSize()?.height"
                            (load)="sizeFigure($event)" />
                        } @else if (art()?.url; as url) {
                        <img class="art portrait" [class.sized]="figureSize() !== null" [src]="url" alt=""
                            [style.width.px]="figureSize()?.width" [style.height.px]="figureSize()?.height"
                            (load)="sizeFigure($event)" />
                        } @else if (art()?.status; as status) {
                        <app-species-art-note class="art-note" [status]="status" />
                        }
                    </div>
                    <!-- The species, and under it where it came from when that is
                         another game (playerCardOrigin): words in the caption,
                         so the figure's accessible name carries them. -->
                    <figcaption class="species">
                        <span class="species-name">{{ card.target.presence.species }}</span>
                        @if (origin(); as from) {
                        <!-- A real space before it: the caption's text is the
                             figure's name, and without one it reads as one word. -->
                        &ngsp;<app-register-origin-badge class="origin" [origin]="from" />
                        }
                    </figcaption>
                </figure>
                <div class="names">
                    <h2 class="name" [id]="headingId">{{ card.target.presence.name }}</h2>
                    @if (teamLine(); as team) {
                    <p class="team">{{ t('story.player-card.team', { team: team }) }}</p>
                    }
                    @if (guild(); as guild) {
                    <!-- Their player Guild (doc 87 §6): its emblem, named in
                         words for a screen reader, then its name and tag. -->
                    @if (guild.opens) {
                    <!-- Another player's: their Guild's own card, where one asks to join. -->
                    <button type="button" libGameBtn variant="secondary" class="guild guild-open pmd-hud-btn"
                        aria-haspopup="dialog" (click)="openGuild(guild.id)">
                        <app-guild-emblem class="guild-emblem" [emblem]="guild.emblem" />
                        <span class="guild-name">{{ t('story.player-card.guild', { guild: guild.label }) }}</span>
                    </button>
                    } @else {
                    <p class="guild">
                        <app-guild-emblem class="guild-emblem" [emblem]="guild.emblem" [label]="guild.emblemLabel" />
                        <span class="guild-name">{{ t('story.player-card.guild', { guild: guild.label }) }}</span>
                    </p>
                    }
                    @if (guild.guildmate) {<p class="guildmate">{{ t('story.player-card.guildmate') }}</p>}
                    }
                    @if (rank() || level() !== null) {
                    <p class="rank">
                        @if (rank(); as view) {
                        <!-- Named in words beside it when we can name it; a
                             glyph we cannot name is silent (RankBadgeComponent). -->
                        <app-rank-badge [rank]="view" [decorative]="!!view.label" />
                        @if (view.label) {<span class="rank-name">{{ view.label }}</span>}
                        }
                        @if (level(); as lv) {
                        <span class="level">{{ t('story.player-card.level', { level: lv }) }}</span>
                        }
                    </p>
                    }
                </div>
            </div>
            @if (editing()) {
            <div class="look" [id]="lookId" role="group" [attr.aria-label]="t('story.player-card.look.title')">
                @if (lookSlots(); as slots) {
                @for (slot of slots; track slot.slot) {
                <fieldset class="look-slot">
                    <legend class="look-slot-name">{{ t(slot.key) }}</legend>
                    <div class="look-options">
                        @for (option of slot.options; track option.id) {
                        <label libGameChoice class="look-option">
                            <input type="radio" libGameRadio
                                [name]="lookGroup(slot.slot)"
                                [value]="option.id"
                                [checked]="option.id === slot.worn"
                                (change)="wear(slot.slot, option.id)" />
                            @if (option.preview; as preview) {
                            <svg class="swatch" aria-hidden="true" focusable="false"
                                [attr.viewBox]="'0 0 ' + preview.w + ' ' + preview.h">
                                @for (run of preview.runs; track $index) {
                                <rect [attr.x]="run.x" [attr.y]="run.y" [attr.width]="run.w" height="1" [attr.fill]="run.fill" />
                                }
                            </svg>
                            }
                            <span class="look-name">{{ t(option.key) }}</span>
                        </label>
                        }
                    </div>
                </fieldset>
                }
                } @else {
                <p class="look-loading">{{ t('story.player-card.look.loading') }}</p>
                }
            </div>
            } @else if (reporting()) {
            <div class="report" [id]="reportId">
                <fieldset class="report-reasons">
                    <legend class="report-title">{{ t('story.player-card.report.title', { name: card.target.presence.name }) }}</legend>
                    <p class="report-hint">{{ t('story.player-card.report.hint', { name: card.target.presence.name }) }}</p>
                    <div class="report-options">
                        @for (option of reportReasons; track option.reason) {
                        <label libGameChoice class="report-option">
                            <input type="radio" libGameRadio
                                [name]="reportGroup"
                                [value]="option.reason"
                                [checked]="option.reason === reportReason()"
                                (change)="chooseReason(option.reason)" />
                            <span class="report-reason-name">{{ t(option.key) }}</span>
                        </label>
                        }
                    </div>
                </fieldset>
                <button type="button" libGameBtn class="send-report pmd-hud-btn"
                    [attr.aria-disabled]="canSend() ? null : 'true'"
                    (click)="sendReport()">
                    {{ sending() ? t('story.player-card.report.sending') : t('story.player-card.report.send') }}
                </button>
            </div>
            } @else if (stats().length > 0) {
            <dl class="stats" [attr.aria-label]="t('story.player-card.stats')">
                @for (row of stats(); track row.key) {
                <div class="stat">
                    <dt><lib-icon class="stat-icon" [name]="row.icon" /><span class="stat-name">{{ t(row.key) }}</span></dt>
                    <dd>{{ row.value }}</dd>
                </div>
                }
            </dl>
            }
            <div class="actions">
                @if (!reporting() && friendTarget(); as world) {
                <app-friend-action class="friend" emphasis [world]="world" (outcome)="announce($event)" />
                }
                @if (card.target.guildmate; as guildmate) {
                <app-friend-action class="friend" emphasis [card]="guildmate" (outcome)="announce($event)" />
                @if (homeOpen()) {
                <button type="button" libGameBtn variant="secondary" class="visit-home pmd-hud-btn"
                    [attr.aria-label]="t('story.player-card.visit-home.name', { name: card.target.presence.name })"
                    (click)="visitHome()">
                    {{ t('story.player-card.visit-home.label') }}
                </button>
                }
                }
                @if (!reporting() && messageTo() !== null) {
                <button type="button" libGameBtn variant="secondary" class="message pmd-hud-btn"
                    [attr.aria-label]="t('story.friends.message.name', { team: card.target.presence.name })"
                    (click)="message()">
                    {{ t('story.friends.message.label') }}
                </button>
                }
                @if (!reporting() && worldActions().invite) {
                <!-- aria-disabled, not disabled, while an invite is out: a
                     disabled button would drop the pad's focus. The service
                     ignores the second press. -->
                <button type="button" libGameBtn variant="secondary" class="invite pmd-hud-btn"
                    [attr.aria-disabled]="inviteOutcome() === 'pending' ? 'true' : null"
                    [attr.aria-label]="t('story.zosma.invite.button-aria', { name: card.target.presence.name })"
                    (click)="invite()">
                    {{ t('story.zosma.invite.button') }}
                </button>
                }
                @if (!reporting() && worldActions().mute) {
                <button type="button" libGameBtn variant="secondary" class="mute pmd-hud-btn"
                    [attr.aria-label]="t('story.zosma.roster.mute-aria', { name: card.target.presence.name })"
                    (click)="muteAndHide()">
                    {{ t('story.zosma.roster.mute') }}
                </button>
                }
                @if (!reporting() && canReport()) {
                <button type="button" libGameBtn variant="secondary" class="block pmd-hud-btn"
                    [attr.aria-disabled]="blocking() ? 'true' : null"
                    [attr.aria-label]="t('story.friends.block.name', { team: card.target.presence.name })"
                    (click)="block()">
                    {{ t('story.friends.block.label') }}
                </button>
                }
                @if (editing() && lookSlots()) {
                <!-- Not before the pieces are in: until then the toggle is
                     the card's first control, and a wardrobe that cannot be
                     read shuts Edit look under whatever has focus. -->
                <button type="button" libGameBtn variant="secondary" class="adjust-look pmd-hud-btn"
                    [id]="adjustId"
                    aria-haspopup="dialog"
                    (click)="adjust()">
                    {{ t('story.wardrobe.tab.adjust') }}
                </button>
                }
                @if (card.target.own) {
                <button type="button" libGameBtn variant="secondary" class="edit-look pmd-hud-btn"
                    [id]="editLookId"
                    [attr.aria-expanded]="editing()"
                    [attr.aria-controls]="editing() ? lookId : null"
                    (click)="toggleLook()">
                    @if (padHints() && editing()) {<span class="glyph" aria-hidden="true">{{ closeGlyph() }}</span>}
                    {{ editing() ? t('story.player-card.look.done') : t('story.player-card.look.edit') }}
                </button>
                }
                @if (canReport()) {
                <button type="button" libGameBtn variant="secondary" class="report-toggle pmd-hud-btn"
                    [id]="reportToggleId"
                    [attr.aria-expanded]="reported() ? null : reporting()"
                    [attr.aria-controls]="reporting() ? reportId : null"
                    [attr.aria-disabled]="reported() ? 'true' : null"
                    [attr.aria-label]="reported() ? t('story.player-card.report.reported-label', { name: card.target.presence.name }) : null"
                    (click)="toggleReport()">
                    @if (padHints() && reporting()) {<span class="glyph" aria-hidden="true">{{ closeGlyph() }}</span>}
                    {{ reported() ? t('story.player-card.report.reported') : reporting() ? t('story.player-card.report.cancel') : t('story.player-card.report.open') }}
                </button>
                }
                <button type="button" libGameBtn variant="secondary" class="close pmd-hud-btn" (click)="close()">
                    @if (padHints() && !editing() && !reporting()) {<span class="glyph" aria-hidden="true">{{ closeGlyph() }}</span>}
                    {{ t('story.player-card.close') }}
                </button>
            </div>
            @if (markShown() !== null && !editing()) {
            <!-- After the actions, as the badges are: an opening's focus is Edit look's. -->
            <label libGameChoice class="mark-switch">
                <input type="checkbox" libGameCheckbox [checked]="markShown()" [attr.aria-disabled]="savingMark() ? 'true' : null"
                    (click)="holdMark($event)"
                    (change)="showMark($event)" />
                <span>{{ t('story.player-card.guild-mark') }}</span>
            </label>
            }
            <!-- Last, after the actions: see the class doc (focus on open). -->
            <app-player-badges class="badges" [badges]="badges()" />
            <p class="notice" role="status">{{ notice() }}</p>
        </lib-game-popover>
        </ng-template>
        }
    `,
    styles: [
        `
            :host {
                position: fixed;
                inset: 0;
                z-index: var(--pmd-z-wheel);
                /* The layer is only the card's coordinate box: the game
                   under it keeps every click but the card's own. */
                pointer-events: none;
                display: flex;
                align-items: center;
                justify-content: center;
                font-size: max(12px, calc(12px * var(--ui-magnification, 3)));
            }

            /* The game's navy panel, opaque, so a walk-up prompt or a name
               tag behind the card never reads through its text (owner
               2026-11-20). Its fill, text and frame are every popover's,
               declared once in styles.scss (R71); only the geometry is the
               card's own. */
            .player-card {
                --lib-game-popover-radius: 0.45em;
                --lib-game-popover-shadow: 0 0.2em 0.6em rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.08);
                --lib-game-popover-font-family: var(--ui-font-family, inherit);
                --lib-game-popover-max-width: 24em;
                /* The friend action sizes its text off this design-space
                   hook, which is an inert 1 out here: restated as this
                   surface's magnification, the band sheet's rule. */
                --ui-font-scale: max(1, var(--ui-magnification, 1));
                /* A tap target, not only a click one (WCAG 2.5.8); a coarse
                   pointer still gets the lib's 44px touch floor. */
                --lib-game-btn-min-height: 24px;
                /* The strong ring's two widths divide by --ui-scale, for a HUD
                   drawn inside the scaled box. Nothing scales the card, so
                   there its dark frame came out up to 13px thick and stood
                   behind the button's words as a black box (owner
                   2026-12-24): restated in real px, as every sheet does. */
                --lib-game-ring-strong-width: 3px;
                --lib-game-ring-strong-frame: 2px;
                pointer-events: auto;
                line-height: 1.2;
            }

            /* The band under a portrait phone's canvas (PmdBandSheetDirective).
               Out in the overlay container it inherits nothing from the host,
               so it carries its own magnified size, 14px at the least (hub UI
               audit 2026-11-06).

               Its box is the town menu's (.ground-menu.sheet in
               pmd-menu-panel.scss, which says why): on the screen's bottom
               edge, as tall as the card, the band under the deck's shoulder
               row its least height. That band was its whole box until
               2026-12-24, and with the deck hidden a town map's canvas takes
               the deck's place, so the card opened below the screen (its top
               at 856px of 844). Only a card taller than the screen scrolls. */
            .player-card.sheet {
                --lib-game-popover-max-width: 640px;
                --lib-game-popover-radius: 0;
                /* Rows of 44px or more in the band, whatever the pointer. */
                --lib-game-btn-min-height: 44px;
                position: fixed;
                top: auto;
                min-height: calc(100% - 100vw / var(--pmd-game-aspect, 1.78) - var(--pmd-touch-sheet-gap, var(--pmd-touch-shoulder-h, 64px)));
                max-height: calc(100% - env(safe-area-inset-top, 0px));
                right: 0;
                bottom: 0;
                left: 0;
                width: auto;
                margin: 0 auto;
                overflow-y: auto;
                overscroll-behavior: contain;
                padding-bottom: calc(0.75em + env(safe-area-inset-bottom, 0px));
                font-size: max(14px, calc(12px * var(--ui-magnification, 3)));
            }

            .head {
                display: flex;
                align-items: center;
                gap: 0.75em;
            }

            .figure {
                flex: none;
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 0.3em;
                margin: 0;
            }

            /* A little spotlit stage with a pedestal. It is at least the
               figure's box (PLAYER_CARD_FIGURE_STAGE_EM) and grows for a
               species drawn larger than it at the minimum scale. */
            .stage {
                position: relative;
                display: flex;
                align-items: flex-end;
                justify-content: center;
                box-sizing: border-box;
                min-width: 8em;
                min-height: 8em;
                padding: 0.5em 0.5em 0.85em;
                border-radius: 0.45em;
                background: radial-gradient(ellipse at 50% 38%, rgba(140, 176, 255, 0.28) 0%, rgba(140, 176, 255, 0) 70%),
                    var(--dhud-header-bg, rgba(255, 255, 255, 0.08));
                box-shadow: inset 0 0 0 1px var(--dhud-frame-soft, rgba(140, 176, 255, 0.45));
            }

            .pedestal {
                position: absolute;
                left: 50%;
                bottom: 0.45em;
                width: 5.5em;
                height: 1.3em;
                transform: translateX(-50%);
                border-radius: 50%;
                background: radial-gradient(ellipse at 50% 40%, #2c4f9e 0%, #142a5c 65%, rgba(11, 22, 51, 0) 100%);
                box-shadow: 0 0.1em 0 rgba(0, 0, 0, 0.35);
            }

            .art {
                position: relative;
                display: block;
                max-width: none;
                object-fit: contain;
                image-rendering: pixelated;
                /* A gentle idle bob of one sprite pixel, snapped, as a
                   standing Pokemon breathes in the dungeon. Its travel is
                   multiplied by the reduced-motion token, so Reduce motion
                   (the OS's or Settings') keeps it still. */
                animation: player-card-bob 1.4s steps(1, end) infinite;
            }

            /* Unsized it would show at 1x for a frame: hidden until measured. */
            .art:not(.sized) {
                visibility: hidden;
            }

            @keyframes player-card-bob {
                0%,
                100% {
                    transform: translateY(0);
                }
                50% {
                    transform: translateY(calc(var(--figure-px, 3px) * -1 * var(--ui-motion-shift, 1)));
                }
            }

            .art-note {
                position: relative;
                align-self: center;
                max-width: 7em;
                font-size: 0.85em;
                text-align: center;
            }

            .species {
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 0.25em;
                font-size: 0.85em;
                line-height: 1.2;
                text-align: center;
                color: var(--dhud-text-dim, #c6d0e8);
            }

            .origin {
                font-size: 0.9em;
            }

            .names {
                min-width: 0;
            }

            .name {
                margin: 0 0 0.3em;
                font-size: 1.35em;
                font-weight: normal;
                line-height: 1.2;
                color: var(--pmd-gold);
            }

            .team,
            .guild,
            .rank {
                margin: 0 0 0.25em;
            }

            .guild {
                display: flex;
                align-items: center;
                gap: 0.35em;
            }

            .guild-emblem {
                font-size: 1.5em;
            }

            .guild-name {
                overflow-wrap: anywhere;
            }

            .guild-open {
                max-width: 100%;
                padding: 0.25em 0.5em;
                font-size: 1em;
                line-height: 1.2;
                text-align: left;
                white-space: normal;
            }

            .guildmate {
                margin: 0 0 0.25em;
                color: var(--pmd-ok);
            }

            /* The same tap floors as a look piece (WCAG 2.5.8). */
            .mark-switch {
                --lib-game-choice-min-height: 24px;
                margin-top: 0.6em;
                gap: 0.4em;
                line-height: 1.2;
            }

            .player-card.sheet .mark-switch {
                --lib-game-choice-min-height: 44px;
            }

            @media (pointer: coarse) {
                .mark-switch {
                    --lib-game-choice-min-height: 44px;
                }
            }

            .rank {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 0.35em;
                color: var(--pmd-gold-bright);
            }

            .level {
                color: var(--dhud-level-text, var(--pmd-gold));
            }

            /* The badges strip, under the actions (#6137). */
            .badges {
                margin-top: 0.6em;
            }

            /* The records as tiles: icon and label over the value. */
            .stats {
                margin: 0.75em 0 0;
                display: grid;
                /* The three records in one row on the anchored card (6.5em
                   wrapped the third under the others at 1280x720); a narrow
                   card wraps them. */
                grid-template-columns: repeat(auto-fit, minmax(5em, 1fr));
                gap: 0.4em;
            }

            .stat {
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: space-between;
                gap: 0.25em;
                padding: 0.45em 0.35em;
                border-radius: 0.35em;
                background: var(--dhud-header-bg, rgba(255, 255, 255, 0.08));
                box-shadow: inset 0 0 0 1px var(--dhud-frame-soft, rgba(140, 176, 255, 0.45));
                text-align: center;
            }

            .stat dt {
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 0.2em;
                font-size: 0.85em;
                line-height: 1.2;
                color: var(--dhud-text-dim, #c6d0e8);
            }

            .stat-icon {
                font-size: 1.4em;
                color: var(--pmd-gold);
            }

            .stat dd {
                margin: 0;
                font-size: 1.1em;
                line-height: 1.2;
                color: var(--dhud-text, #fff);
            }

            .actions {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                justify-content: flex-end;
                gap: 0.5em;
                margin-top: 0.75em;
            }

            .friend {
                margin-right: auto;
                /* The ring's dark frame is measured from inside the button's
                   border. This one's is 2px, a whole frame: counted off, or
                   the frame is twice as thick on its inner side. */
                --lib-game-ring-frame: 0px;
            }

            .close {
                font-size: 1em;
            }

            .glyph {
                margin-right: 0.35em;
                color: var(--pmd-gold);
            }

            /* Edit look widens the card for two columns of pieces. */
            .player-card.editing {
                --lib-game-popover-max-width: 30em;
            }

            /* The pieces scroll inside the card, under the figure, so the
               preview stays in sight while a long slot is browsed. Focus
               walking into a piece scrolls it into view. */
            .look {
                margin-top: 0.6em;
                max-height: 16em;
                overflow-y: auto;
                overscroll-behavior: contain;
                /* Room for a row's focus ring at the scroller's edge. */
                padding: 0.2em;
            }

            .player-card.sheet .look {
                max-height: none;
                overflow: visible;
            }

            .look-slot {
                margin: 0 0 0.5em;
                padding: 0;
                border: 0;
                min-width: 0;
            }

            .look-slot-name {
                padding: 0;
                margin-bottom: 0.25em;
                color: var(--pmd-gold);
            }

            .look-options {
                display: grid;
                grid-template-columns: repeat(auto-fill, minmax(12em, 1fr));
                gap: 0.25em;
            }

            .look-option {
                /* A tap target, not only a click one (WCAG 2.5.8); the band
                   sheet raises it to 44px below. */
                --lib-game-choice-min-height: 24px;
                gap: 0.4em;
                line-height: 1.2;
            }

            .player-card.sheet .look-option {
                --lib-game-choice-min-height: 44px;
            }

            @media (pointer: coarse) {
                .look-option {
                    --lib-game-choice-min-height: 44px;
                }
            }

            .swatch {
                flex: none;
                width: 2em;
                height: 1.25em;
                image-rendering: pixelated;
                shape-rendering: crispEdges;
            }

            .look-loading {
                margin: 0;
            }

            /* Report player: the short reason picker, in the records' place. */
            .report {
                margin-top: 0.6em;
            }

            .report-reasons {
                margin: 0;
                padding: 0;
                border: 0;
                min-width: 0;
            }

            .report-title {
                padding: 0;
                margin-bottom: 0.25em;
                color: var(--pmd-gold);
            }

            .report-hint {
                margin: 0 0 0.4em;
                font-size: 0.9em;
                color: var(--dhud-text-dim, #c6d0e8);
            }

            .report-options {
                display: grid;
                gap: 0.25em;
            }

            .report-option {
                /* The same tap floors as a look piece (WCAG 2.5.8). */
                --lib-game-choice-min-height: 24px;
                gap: 0.4em;
                line-height: 1.2;
            }

            .player-card.sheet .report-option {
                --lib-game-choice-min-height: 44px;
            }

            @media (pointer: coarse) {
                .report-option {
                    --lib-game-choice-min-height: 44px;
                }
            }

            .send-report {
                margin-top: 0.5em;
                font-size: 1em;
            }

            .notice {
                margin: 0.4em 0 0;
                font-size: 0.9em;
            }

            .notice:empty {
                margin: 0;
            }
        `,
    ],
})
export class PlayerCardComponent {
    private static nextId = 0;

    private readonly cardService = inject(PlayerCardService);
    private readonly profiles = inject(PlayerProfileService);
    private readonly aliases = inject(PlayerAliasService);
    private readonly portraits = inject(PortraitLoaderService);
    private readonly looks = inject(OwnLookService);
    private readonly guildmateHomes = inject(GuildmateHomeService);
    private readonly guilds = inject(GuildRollService);
    private readonly guildMarks = inject(GuildMarkService);
    private readonly reports = inject(PlayerReportService);
    private readonly chat = inject(ChatService);
    private readonly invites = inject(PartyInviteService);
    private readonly friends = inject(FriendsService);
    private readonly auth = inject(PmdAuthService);
    private readonly crashReports = inject(CrashReportService);
    private readonly announcer = inject(LiveAnnouncer);
    private readonly trans = inject(TranslationService);
    private readonly dialogs = inject(DialogService);
    private readonly inputDevice = inject(InputDeviceService);
    private readonly document = inject(DOCUMENT);
    private readonly injector = inject(Injector);

    private readonly instance = PlayerCardComponent.nextId++;
    protected readonly headingId = `pmd-player-card-name-${this.instance}`;
    protected readonly lookId = `pmd-player-card-look-${this.instance}`;
    protected readonly editLookId = `pmd-player-card-edit-look-${this.instance}`;
    protected readonly adjustId = `pmd-player-card-adjust-${this.instance}`;
    protected readonly reportId = `pmd-player-card-report-${this.instance}`;
    protected readonly reportToggleId = `pmd-player-card-report-toggle-${this.instance}`;
    /** Report player's one radio group, unique to this card. */
    protected readonly reportGroup = `pmd-player-card-report-reason-${this.instance}`;
    protected readonly reportReasons = REPORT_REASON_OPTIONS;
    protected readonly sheet = inject(TouchDeviceService).isPortraitTouch;

    /**
     * The card up now, as a one-item list keyed on its opening: a new
     * opening is a new popover, so it takes focus afresh, and the last
     * one's live region and anchor go with it.
     */
    protected readonly cards = computed(() => {
        const target = this.cardService.target();
        if (!target) return [];
        return [{ opening: this.cardService.opening(), target }];
    });

    /** Where the card stands: the live anchor, else where its ghost was last drawn this opening. */
    private readonly lastAnchor = signal<{ opening: number; box: LibGamePopoverRect } | null>(null);
    protected readonly placed = computed<LibGamePopoverRect | null>(() => {
        const live = this.cardService.anchor();
        if (live) return live;
        const last = this.lastAnchor();
        return last && last.opening === this.cardService.opening() ? last.box : null;
    });

    /** The server's answer for this opening's world peer, once it is in. */
    private readonly profile = signal<{ opening: number; result: WorldPeerProfileResult } | null>(null);
    private readonly card = computed(() => {
        const profile = this.profile();
        return profile && profile.opening === this.cardService.opening() ? loadedCard(profile.result) : null;
    });

    /** The species portrait, for while there is no figure. */
    protected readonly art = signal<SpeciesArt | null>(null);

    /**
     * The picture on the stage (the figure, else the portrait) drawn at a
     * whole-number scale (`playerCardFigureScale`), measured when it loads.
     * Hidden until the opening's first measure, so it never shows a frame
     * at 1x. A redraw (Edit look) keeps the last size until its own load,
     * fitted without distortion, so the figure never blinks out.
     */
    protected readonly figureSize = signal<{ width: number; height: number; scale: number } | null>(null);
    /** One sprite pixel on screen, for the idle bob's travel. */
    protected readonly figurePx = computed(() => `${this.figureSize()?.scale ?? 3}px`);

    protected readonly teamLine = computed(() => {
        const target = this.cardService.target();
        return target ? playerCardTeamLine(target, (target.guildmate ?? this.card()?.card)?.teamName ?? null) : null;
    });

    /** Their Guild's emblem and name in words (`playerCardGuild`), or null when the card cannot say. */
    protected readonly guild = computed(() => {
        const target = this.cardService.target();
        const guild = target ? playerCardGuild(target, this.guilds.myGuild(), this.card()?.card.guild ?? null) : null;
        if (!target || !guild) return null;
        const peer = !target.own && !target.guildmate;
        return {
            id: guild.id,
            emblem: guild.emblem,
            label: guildLabel(this.trans, guild),
            emblemLabel: emblemLabel(this.trans, guild.emblem),
            opens: peer,
            guildmate: peer && this.guildMarks.isMine(guild.id),
        };
    });

    /** On my own card: whether others see my Guild; null while the server does not say, and then there is no switch. */
    protected readonly markShown = computed(() => (this.cardService.target()?.own ? this.guildMarks.shown() : null));
    protected readonly savingMark = signal(false);

    protected readonly rank = computed(() => {
        const target = this.cardService.target();
        if (!target) return null;
        return rankBadgeView(target.presence.rankTier ?? this.card()?.card.rankTier ?? 0, target.presence.badge);
    });

    protected readonly level = computed(() => {
        const target = this.cardService.target();
        return target ? playerCardLevel(target, this.card()?.stats ?? null) : null;
    });

    /**
     * The card's badges (#6137). A peer's are the server card's, so a guest,
     * or a peer with no world between us, sees only a Helper presence says;
     * my own are my card's (`PlayerAliasService.badges`, Helper merged).
     */
    protected readonly badges = computed(() => {
        const target = this.cardService.target();
        if (!target) return [];
        if (target.own) return this.ownBadges(target.presence.helper);
        return playerBadgesOf(cardBadges(target.guildmate ?? this.card()?.card), target.presence.helper);
    });

    protected readonly stats = computed(() => playerCardStatRows(this.card()?.stats ?? null, this.lang()));

    /** Where the Pokémon on the card came from, when the card can say (`playerCardOrigin`) and it is another game. */
    protected readonly origin = computed(() => {
        const target = this.cardService.target();
        const origin = target ? playerCardOrigin(target, this.card()?.walker) : null;
        return registerOriginBadge(origin) ? origin : null;
    });

    /** Add friend's target: only with a card, which a guest or a peer with no world never gets. */
    protected readonly friendTarget = computed<WorldFriendTarget | null>(() => {
        const card = this.card();
        const target = this.cardService.target();
        if (!card || !target) return null;
        return { token: card.token, relation: card.relation, requestId: card.requestId, name: target.presence.name };
    });

    /** The opening whose guildmate's home is open to this player. */
    private readonly homeOpening = signal<number | null>(null);
    protected readonly homeOpen = computed(() => this.homeOpening() === this.cardService.opening());

    // ─── Invite and Mute & hide (doc 50 §7a.2, §10.3, #6461) ───

    /** Which of the roster row's two actions this card offers (`playerCardWorldActions`). */
    protected readonly worldActions = computed(() => {
        const target = this.cardService.target();
        if (!target) return { invite: false, mute: false };
        return playerCardWorldActions(target, this.chat.isMuted(target.presence.name), this.card()?.relation ?? null);
    });

    /** The answer to the invite we sent this peer, as the roster reads it, or none. */
    protected readonly inviteOutcome = computed<PartyInviteOutcome | null>(() => {
        const peer = this.cardService.target()?.worldPeerId;
        return peer ? (this.invites.outcomes().get(peer) ?? null) : null;
    });

    /** What the live region last heard about this opening's invite: only a change is spoken. */
    private inviteHeard: { opening: number; outcome: PartyInviteOutcome | null } | null = null;

    // ─── Message and Block (doc 84 §4.2, §4.3) ───

    /** This friend's account id, when the friends list can say which friend this is. */
    private readonly friendId = computed(() => playerCardFriendId(this.card(), this.friends.friends()));
    /** Who Message writes to: this friend, while a direct message would reach them. */
    protected readonly messageTo = computed(() => {
        const friend = this.friendId();
        return friend !== null && this.chat.canMessage(friend) ? friend : null;
    });
    /** The opening whose Block is asking or being sent. */
    private readonly blockOpening = signal<number | null>(null);
    protected readonly blocking = computed(() => this.blockOpening() === this.cardService.opening());

    // ─── Report player (#5820) ───

    /**
     * Report player is offered on a peer's card only once the server's card
     * came back: that is a signed-in player, a world between us, and a
     * player api-time knows. Never on your own card (nor a world card
     * api-time says is yours, `relation: 'self'`), and never to a guest.
     */
    protected readonly canReport = computed(() => {
        const target = this.cardService.target();
        const card = this.card();
        return !!target && !target.own && target.worldPeerId !== null && card !== null && card.relation !== 'self';
    });
    /** This peer was reported from this account this session: the toggle reads Reported and does nothing. */
    protected readonly reported = computed(() => {
        const peer = this.cardService.target()?.worldPeerId;
        return !!peer && this.reports.isReported(peer);
    });
    /** The opening the reason picker is open on; a new opening starts with it shut. */
    private readonly reportOpening = signal<number | null>(null);
    /** The reason picker is open, on this opening's card. */
    protected readonly reporting = computed(() =>
        this.canReport() && !this.reported() && this.reportOpening() === this.cardService.opening());
    /** The reason chosen, or none yet. */
    protected readonly reportReason = signal<PlayerReportReason | null>(null);
    /** The opening a report is being sent from. */
    private readonly sendingOpening = signal<number | null>(null);
    protected readonly sending = computed(() => this.sendingOpening() === this.cardService.opening());
    /** Send report is live once a reason is chosen, and not while one is out. */
    protected readonly canSend = computed(() => this.reportReason() !== null && !this.sending());

    /** The one polite live region's text: the last friend, invite or report outcome, or a look that would not save, this opening. */
    protected readonly notice = signal('');

    protected readonly closeGlyph = computed(() => this.inputDevice.padGlyph(PLAYER_CARD_PAD_CLOSE));
    protected readonly padHints = computed(() => this.inputDevice.device() === 'gamepad');

    // ─── Edit look ───

    /** The opening Edit look is open on; a new opening starts with it shut. */
    private readonly lookOpening = signal<number | null>(null);
    /** Edit look is open, on the player's own card. */
    protected readonly editing = computed(() => {
        const target = this.cardService.target();
        return !!target?.own && this.lookOpening() === this.cardService.opening();
    });
    /** What the player owns, read when Edit look opened, for that opening. */
    private readonly owned = signal<{ opening: number; set: ReadonlySet<string> } | null>(null);
    /** Edit look's radio groups, once the owned set is in. */
    protected readonly lookSlots = computed(() => {
        const target = this.cardService.target();
        const owned = this.owned();
        if (!target?.own || !owned || owned.opening !== this.cardService.opening()) return null;
        return ownLookSlots(owned.set, target.presence.accessories);
    });
    /** The last look that saved (or the one worn when Edit look opened), to put back if a save fails. */
    private savedLook: { opening: number; ids: readonly string[]; fit: AccessoryFit } | null = null;
    /** Adjust was pressed and its wardrobe is not closed yet: a second press opens no second one. */
    private adjusting = false;

    /** The opening whose loads were started, so a new figure on the same opening starts none. */
    private loadedOpening = -1;
    /** Gives the pad back, while the card holds it (focus is inside). */
    private releaseClaim: (() => void) | null = null;

    constructor() {
        effect(() => {
            const target = this.cardService.target();
            const opening = this.cardService.opening();
            untracked(() => {
                if (!target) {
                    this.loadedOpening = -1;
                    this.releasePad();
                    return;
                }
                if (opening === this.loadedOpening) return;
                this.loadedOpening = opening;
                // A new opening is a new popover: the last one's claim went with it.
                this.releasePad();
                this.notice.set('');
                this.art.set(null);
                this.figureSize.set(null);
                this.loadProfile(opening, target.worldPeerId);
                // My own badges ride on my card: one fetch a session, best-effort.
                if (target.own) void this.aliases.loadOnce().catch(() => null);
                // …and so does my Guild, read once a session (the Guild Roll re-reads it on every change).
                if (target.own && this.guilds.signedIn() && this.guilds.mine() === null) void this.guilds.loadMine();
                if (target.guildmate) this.loadGuildmate(opening, target.guildmate);
                this.loadArt(opening, target.presence);
                // Smeargle's studio opens the own card straight into Edit look.
                if (target.own && this.cardService.opensInLook()) this.toggleLook();
            });
        });
        effect(() => {
            const anchor = this.cardService.anchor();
            const opening = this.cardService.opening();
            if (anchor) untracked(() => this.lastAnchor.set({ opening, box: anchor }));
        });
        effect(() => {
            const outcome = this.inviteOutcome();
            const opening = this.cardService.opening();
            const target = this.cardService.target();
            untracked(() => this.hearInvite(opening, outcome, target?.presence.name ?? ''));
        });
        inject(DestroyRef).onDestroy(() => this.releasePad());
    }

    /** Take the card down; focus inside it goes back to the game. */
    protected close(): void {
        const active = this.document.activeElement;
        if (active instanceof HTMLElement && active.closest('.player-card')) active.blur();
        this.releasePad();
        this.cardService.close();
    }

    /** Escape, and the pad's B: out of Edit look or the reason picker first, then the card. */
    protected back(): void {
        if (this.reporting()) this.leaveReport();
        else if (this.editing()) this.leaveLook();
        else this.close();
    }

    /** Report's toggle: open the reason picker (focus on its first reason), or Cancel. Reported does nothing. */
    protected toggleReport(): void {
        if (this.reported() || !this.canReport()) return;
        if (this.reporting()) {
            this.leaveReport();
            return;
        }
        const opening = this.cardService.opening();
        this.reportReason.set(null);
        this.notice.set('');
        this.reportOpening.set(opening);
        afterNextRender(
            () => {
                if (this.cardService.opening() !== opening || !this.reporting()) return;
                this.document.getElementById(this.reportId)?.querySelector<HTMLInputElement>('input[type=radio]')?.focus();
            },
            { injector: this.injector },
        );
    }

    protected chooseReason(reason: PlayerReportReason): void {
        if (this.reporting()) this.reportReason.set(reason);
    }

    /**
     * Send the report for the chosen reason. Its outcome is spoken in the
     * live region; once it is in (or the player had already reported them
     * today), the picker shuts, focus goes back to the toggle and the toggle
     * reads Reported. Any other outcome leaves the picker open to try again.
     */
    protected sendReport(): void {
        const target = this.cardService.target();
        const reason = this.reportReason();
        if (!this.reporting() || !this.canSend() || !target?.worldPeerId || reason === null) return;
        const opening = this.cardService.opening();
        const name = target.presence.name;
        this.notice.set('');
        this.sendingOpening.set(opening);
        void this.reports.report(target.worldPeerId, reason).then(outcome => {
            if (this.cardService.opening() !== opening) return;
            this.sendingOpening.set(null);
            if (outcome === 'sent' || outcome === 'already-reported') this.leaveReport();
            this.notice.set(this.t(REPORT_OUTCOME_KEYS[outcome], { name }));
        });
    }

    /** Invite this stranger to our party; the answer is spoken as it lands (`hearInvite`). */
    protected invite(): void {
        const peer = this.cardService.target()?.worldPeerId;
        if (!peer || !this.worldActions().invite || this.inviteOutcome() === 'pending') return;
        this.invites.invite(peer).catch(this.crashReports.reportRejection('PlayerCard.invite'));
    }

    /**
     * Mute & hide this stranger: their ghost goes, so the card goes with it,
     * and the page's live region (the card's own goes with the card) says so
     * and where to undo it.
     */
    protected muteAndHide(): void {
        const target = this.cardService.target();
        if (!target || !this.worldActions().mute) return;
        const name = target.presence.name;
        if (!this.chat.isMuted(name)) this.chat.toggleMute(name);
        void this.announcer.announce(this.t('story.player-card.muted', { name }), 'polite');
        this.close();
    }

    /** Their Guild's card on the Guild Roll, in this card's place. */
    protected openGuild(guildId: number): void {
        this.close();
        this.dialogs.openDialog(GUILD_ROLL_DIALOG, { data: { guildId } });
    }

    /** One save at a time: the box keeps focus and does not move while one is out. */
    protected holdMark(event: Event): void {
        if (this.savingMark()) event.preventDefault();
    }

    /** Show or hide my own mark. The box says what the server has: a save that fails puts it back, and says why. */
    protected showMark(event: Event): void {
        const box = event.target as HTMLInputElement;
        const opening = this.cardService.opening();
        this.notice.set('');
        this.savingMark.set(true);
        void this.guildMarks.show(box.checked).then(outcome => {
            this.savingMark.set(false);
            box.checked = this.markShown() ?? false;
            if (outcome !== 'ok' && this.cardService.opening() === opening) this.notice.set(this.t(GUILD_OUTCOME_KEYS[outcome]));
        });
    }

    /** Visit this guildmate: the card goes, and the player walks home and on to theirs. */
    protected visitHome(): void {
        const guildmate = this.cardService.target()?.guildmate;
        if (!guildmate || !this.homeOpen()) return;
        this.close();
        this.guildmateHomes.visit(guildmate).catch(this.crashReports.reportRejection('PlayerCard.visitHome'));
    }

    /** Message this friend: the card goes, and the chat opens on them. */
    protected message(): void {
        const friend = this.messageTo();
        if (friend === null) return;
        this.close();
        this.chat.openFriendChat(friend);
    }

    /**
     * Block this player, after saying what that ends. What was asked about is
     * captured first: the card may close under the question (they walked
     * off), and the answer is still about them, but never under another
     * account. A refusal with no card left to say it on goes to the page's
     * live region: a player must not think they blocked someone they did not.
     */
    protected async block(): Promise<void> {
        const target = this.cardService.target();
        const card = this.card();
        if (!target?.worldPeerId || !card || !this.canReport() || this.blocking()) return;
        const opening = this.cardService.opening();
        const { worldPeerId } = target;
        const { name } = target.presence;
        const friend = this.friendId();
        const account = this.auth.accountVersion;
        // A party-mate's heading is their team name, which the party's own mute goes by.
        const muted = target.partyMate ? card.card.alias : name;
        this.blockOpening.set(opening);
        try {
            const body = card.relation === 'friend' ? 'story.friends.block.body' : 'story.friends.block.body-stranger';
            const confirmed = await this.dialogs.confirm({
                title: this.t('story.friends.block.title', { team: name }),
                body: this.t(body, { team: name }),
                confirmLabel: this.t('story.friends.block.confirm'),
                cancelLabel: this.t('story.friends.block.cancel'),
                defaultTo: 'cancel',
            });
            if (!confirmed || this.auth.accountVersion !== account) return;
            const result = friend !== null
                ? await this.friends.block(friend)
                : await this.friends.blockWorldPeer(await this.liveToken(worldPeerId, card.token));
            if (result.code === 'stale') return;
            const up = this.cardService.opening() === opening && this.cardService.isOpen();
            if (result.code !== 'success') {
                if (up) this.notice.set(this.t(result.key));
                else void this.announcer.announce(this.t(result.key), 'polite');
                return;
            }
            this.profiles.forget(worldPeerId);
            this.chat.mute(muted);
            void this.announcer.announce(this.t('story.friends.block.done', { team: name }), 'polite');
            if (up) this.close();
        } finally {
            if (this.blockOpening() === opening) this.blockOpening.set(null);
        }
    }

    /** A card token that is still live: a card left open outlives the one it came with. */
    private async liveToken(worldPeerId: string, token: string): Promise<string> {
        const card = loadedCard(await this.profiles.load(worldPeerId));
        return card?.token ?? token;
    }

    protected onFocusIn(event: FocusEvent): void {
        const card = event.currentTarget;
        if (this.releaseClaim || !(card instanceof HTMLElement)) return;
        this.releaseClaim = this.dialogs.claimInput({ element: card, cancel: () => this.back() });
    }

    protected onFocusOut(event: FocusEvent): void {
        const next = event.relatedTarget;
        const card = event.currentTarget;
        if (next instanceof Node && card instanceof Node && card.contains(next)) return;
        this.releasePad();
    }

    /** A friend outcome, in the player's language; a success also drops the cached card (its relation moved). */
    protected announce(outcome: FriendsOutcome): void {
        this.notice.set(this.t(outcome.key));
        const worldPeerId = this.cardService.target()?.worldPeerId;
        if (outcome.code === 'success' && worldPeerId) this.profiles.forget(worldPeerId);
    }

    /** Edit look's toggle: open it (reading what the player owns), or Done. */
    protected toggleLook(): void {
        if (this.editing()) {
            this.leaveLook();
            return;
        }
        const target = this.cardService.target();
        if (!target?.own) return;
        const opening = this.cardService.opening();
        this.savedLook = { opening, ids: [...target.presence.accessories], fit: target.presence.fit };
        this.notice.set('');
        this.lookOpening.set(opening);
        void this.looks.owned().then(
            set => {
                if (this.cardService.opening() !== opening) return;
                this.owned.set({ opening, set });
                this.focusWornPiece(opening);
            },
            () => {
                if (this.cardService.opening() !== opening) return;
                this.lookOpening.set(null);
                this.notice.set(this.t('story.player-card.look.load-error'));
            },
        );
    }

    /** One radio group's name: one group a slot, unique to this card. */
    protected lookGroup(slot: AccessorySlot): string {
        return `${this.lookId}-${slot}`;
    }

    /**
     * Put `id` on in `slot` ('' takes the slot's piece off): the figure is
     * redrawn at once and the look saved. A failed save puts the last saved
     * look back, unless the player has chosen again since.
     */
    protected wear(slot: AccessorySlot, id: string): void {
        const target = this.cardService.target();
        if (!target?.own || !this.editing()) return;
        const worn = target.presence.accessories;
        const next = wearInSlot(worn, slot, id);
        if (sameLook(next, worn)) return;
        const opening = this.cardService.opening();
        this.notice.set('');
        this.cardService.previewLook(opening, next);
        void this.looks.wear(target.own.rosterId, next).then(saved => {
            if (this.cardService.opening() !== opening) return;
            if (saved) {
                // The nudges as the save kept them (`AppearanceService.set`):
                // the last saved look's, for the slots still worn.
                const before = this.savedLook?.opening === opening ? this.savedLook.fit : {};
                this.savedLook = { opening, ids: next, fit: wornAccessoryFit(next, before) };
                return;
            }
            const now = this.cardService.target()?.presence.accessories ?? [];
            if (!sameLook(now, next)) return;
            this.notice.set(this.t('story.player-card.look.save-error'));
            const last = this.savedLook;
            if (last && last.opening === opening) this.cardService.previewLook(opening, last.ids, last.fit);
        });
    }

    /**
     * Adjust: the Wardrobe dialog on its Adjust tab, for the Pokémon this
     * card edits. See the class doc for why it waits, and for what a save in
     * it does to the card.
     */
    protected adjust(): void {
        const opening = this.cardService.opening();
        if (this.adjusting || !this.editing()) return;
        this.adjusting = true;
        this.notice.set('');
        // Safari focuses no clicked button, and the dialog gives focus back to what had it.
        this.document.getElementById(this.adjustId)?.focus();
        void this.looks.settled().then(() => {
            const target = this.cardService.target();
            if (this.cardService.opening() !== opening || !target?.own || !this.editing()) {
                this.adjusting = false;
                return;
            }
            openWardrobe(this.dialogs, {
                rosterId: target.own.rosterId,
                species: pokemonName({ species: target.presence.species, nickname: target.own.nickname }),
                tab: 'adjust',
            }).closed.subscribe(look => {
                this.adjusting = false;
                if (!look || this.cardService.opening() !== opening) return;
                this.savedLook = { opening, ids: look.ids, fit: look.fit };
                this.cardService.previewLook(opening, look.ids, look.fit);
            });
        });
    }

    /** The stage's picture loaded: size it to the largest whole scale its stage fits. */
    protected sizeFigure(event: Event): void {
        const image = event.target;
        if (!(image instanceof HTMLImageElement) || !image.naturalWidth || !image.naturalHeight) return;
        const view = this.document.defaultView;
        const em = view ? Number.parseFloat(view.getComputedStyle(image).fontSize) : Number.NaN;
        const stagePx = (Number.isFinite(em) && em > 0 ? em : 16) * PLAYER_CARD_FIGURE_STAGE_EM;
        const scale = playerCardFigureScale(image.naturalWidth, image.naturalHeight, stagePx);
        this.figureSize.set({
            width: image.naturalWidth * scale,
            height: image.naturalHeight * scale,
            scale,
        });
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    /** Shut the reason picker; focus inside it moves to the Report toggle first, so it is never dropped. */
    private leaveReport(): void {
        const active = this.document.activeElement;
        if (active instanceof HTMLElement && active.closest('.report')) {
            this.document.getElementById(this.reportToggleId)?.focus();
        }
        this.reportOpening.set(null);
    }

    /** Shut Edit look; focus inside it moves to the toggle first, so it is never dropped with the pieces. */
    private leaveLook(): void {
        const active = this.document.activeElement;
        if (active instanceof HTMLElement && active.closest('.look, .adjust-look')) {
            this.document.getElementById(this.editLookId)?.focus();
        }
        this.lookOpening.set(null);
    }

    /**
     * Once the pieces are drawn, move focus to the one worn in the first
     * slot (its "none" when bare), the way Tab lands in a radio group: but
     * only when focus is still in the card.
     */
    private focusWornPiece(opening: number): void {
        afterNextRender(
            () => {
                if (this.cardService.opening() !== opening || !this.editing()) return;
                const active = this.document.activeElement;
                if (!(active instanceof HTMLElement) || !active.closest('.player-card')) return;
                const look = this.document.getElementById(this.lookId);
                const first = look?.querySelector<HTMLInputElement>('input[type=radio]:checked')
                    ?? look?.querySelector<HTMLInputElement>('input[type=radio]');
                first?.focus();
            },
            { injector: this.injector },
        );
    }

    /**
     * Speak an invite's answer in the live region when it changes on this
     * opening. An opening only notes the answer it found: the roster is
     * where a standing answer is read, and the region is for news.
     */
    private hearInvite(opening: number, outcome: PartyInviteOutcome | null, name: string): void {
        const heard = this.inviteHeard;
        this.inviteHeard = { opening, outcome };
        if (!heard || heard.opening !== opening || heard.outcome === outcome || outcome === null) return;
        this.notice.set(this.t(PARTY_INVITE_OUTCOME_KEYS[outcome], { name }));
    }

    private releasePad(): void {
        this.releaseClaim?.();
        this.releaseClaim = null;
    }

    private lang(): string {
        return this.trans.getCurrentLang() || 'en';
    }

    /** A world peer's card from the server; nobody else has one to ask for. */
    private loadProfile(opening: number, worldPeerId: string | null): void {
        if (worldPeerId === null) return;
        void this.profiles.load(worldPeerId).then(result => {
            if (this.cardService.opening() === opening) this.profile.set({ opening, result });
        });
    }

    /** What a guildmate's card asks for: where we stand as friends, and whether their home is open to me. */
    private loadGuildmate(opening: number, guildmate: Readonly<PlayerCard>): void {
        void this.friends.refreshIfStale();
        void this.guildmateHomes.isOpen(guildmate).then(open => {
            if (open && this.cardService.opening() === opening) this.homeOpening.set(opening);
        });
    }

    /** My own badges, with a Helper only presence carries added once. */
    private ownBadges(presenceHelper: boolean) {
        const mine = this.aliases.badges();
        return presenceHelper && !mine.some(badge => badge.id === 'helper')
            ? playerBadgesOf(mine.map(badge => badge.id), true)
            : mine;
    }

    private loadArt(opening: number, { species, shiny, looks }: PlayerCardPresence): void {
        void loadSpeciesArt(this.portraits, portraitOf({ ...looks, species, shiny })).then(
            art => {
                if (this.cardService.opening() === opening) this.art.set(art);
            },
            () => undefined,
        );
    }
}

function sameLook(a: readonly string[], b: readonly string[]): boolean {
    return a.length === b.length && a.every((id, index) => id === b[index]);
}
