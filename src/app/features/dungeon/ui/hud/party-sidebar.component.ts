import {
    ChangeDetectionStrategy,
    Component,
    computed,
    effect,
    inject,
    input,
    output,
    signal,
    type OnDestroy,
} from '@angular/core';
import { entityName } from '../../lib/turn-system/log-ref';
import { NgTemplateOutlet } from '@angular/common';
import { TranslationService } from '@singularity/ngx-utils';
import {
    PartySessionService,
    type PeerConnectionView,
    type PeerPresence,
} from '../../../multiplayer/services/party-session.service';
import { FloorSyncService } from '../../../multiplayer/services/floor-sync.service';
import { ChatService } from '../../../multiplayer/services/chat.service';
import { DungeonTurnStore } from '../../lib/turn-system';
import { DungeonRunService } from '../../services/dungeon-run.service';
import { DANGER_RANGE_TILES } from '../../../multiplayer/lib/floor-state';
import { TurnClockAnnouncer, visibleTurnClocks } from '../../../multiplayer/lib/turn-clock';
import { teamLetter, teamShape } from '../../../multiplayer/lib/dojo-ruleset';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { openStatusPanel } from '../dialog/status-panel-dialog/status-panel-dialog.component';
import { floorBagItems } from '../../lib/status/floor-bag-items';
import {
    CONNECTION_CHIP_KEY,
    CONNECTION_TEXT,
    openPartyStatus,
} from '../../../multiplayer/ui/dialog/party-status-dialog/party-status-dialog.component';
import { RegisteredSealComponent } from '../../../../shared/components/registered-seal/registered-seal.component';
import { RankBadgeComponent } from '../../../../shared/components/rank-badge/rank-badge.component';
import { rankBadgeView } from '../../../../shared/config/rank.config';
import { REGISTERED_LABEL_KEY, UNREGISTERED_LABEL_KEY } from '../../../../shared/config/registry.config';
import { locationLabelFor } from '../../../multiplayer/lib/location-label';
import { parsePresenceStatuses, presenceBattleForme, presenceMegaForme, presenceMegaName } from '../../../multiplayer/lib/party-status';
import { statusNameKey } from '../../lib/status/status-name';
import type { StatusType } from '../../lib/turn-system';
import { clamp } from '../../../../shared/lib/util/clamp';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { PhoneLayoutService } from '../../services/phone-layout/phone-layout.service';
import { xpToNextLevel } from '../../lib/progression';
import type { XpToNextLevel } from '../../../../shared/lib/xp-engine/xp-engine';
import type { DungeonEntitySnapshot } from '../../lib/turn-system/entity-types';
import { DungeonHudExpRingComponent, expRingLabel } from './leader-panel/hud-exp-ring.component';
import { DungeonHudNameRowComponent } from './leader-panel/hud-name-row.component';
import { DungeonHudPortraitComponent } from './leader-panel/hud-portrait.component';
import { BufferedActionIndicatorComponent } from './buffered-action-indicator.component';
import { DungeonHudMeterComponent, hudMeterTone } from './leader-panel/hud-meter.component';
import { BALANCE } from '../../../../shared/config/balance.config';
import { LibGameButtonDirective, LibRovingToolbarItemDirective, LibToolTipDirective } from '@singularity/ngx-ui';
import { HudIconComponent, type HudIconName } from '../../../../shared/components/hud-icon/hud-icon.component';
import { AssetService } from '../../../../core/services/asset.service';
import { STATUS_META, type WeatherType } from '../../lib/turn-system';
import { peerMemberId } from './party-member-id';
import { weatherIcon, weatherNameKey } from './leader-panel/weather-name';
import { PARTY_FITS, type PartyFit } from './party-fit';
import { PmdScrollShellComponent } from '../../../../shared/components/scrollbar/pmd-scroll-shell.component';
import { PmdDialogScrollDirective } from '../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';

/**
 * Party presence sidebar (doc 10 §2): teammates' name, rank badge, species,
 * floor, and HP while a multiplayer session is active — plus the round
 * lockstep HUD (doc 10 §3): round number, whether we can still act, and
 * each player's committed action this round — plus, once we have nothing
 * left to do, a line naming exactly who the round is gated on and how many
 * seconds the AFK backstop has left. Players who LEFT the round (downed, or
 * parked on the stairs) are never on that line: the shared reducer takes
 * them out of `engaged`, which is the same answer both screens read.
 *
 * Solo runs get the combat/exploring banner too (2026-07-15): the same
 * ⚔/🚶 read, computed from the local engine snapshot (enemy within
 * DANGER_RANGE_TILES) since there's no shared floor state to derive from.
 *
 * SPARRING (doc 25 §6): on an arena floor the same rail becomes the match
 * HUD — round and game number, team marks beside every name, opponent HP
 * bars, and who is out. Sides read as a SHAPE plus a LETTER (and a dashed
 * card edge for opponents): three non-colour cues, because a match where
 * you cannot tell friend from foe in greyscale is a match a colour-blind
 * player cannot play.
 *
 * Every string here is keyed (`story.party.*`, plus `story.dojo.match.*`
 * for the arena half) — the accessible names most of all: they were the
 * last inline English in the rail, so a screen reader in es/ja announced
 * English labels for the only controls that describe the party.
 */
@Component({
    selector: 'app-party-sidebar',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '[class.compact]': 'cardsCollapsed()',
        '[class.head-short]': "fit().head !== 'full'",
        '[class.head-line]': "fit().head === 'line'",
    },
    imports: [LibToolTipDirective,
        LibGameButtonDirective,
        LibRovingToolbarItemDirective,
        NgTemplateOutlet,
        RegisteredSealComponent,
        RankBadgeComponent,
        BufferedActionIndicatorComponent,
        DungeonHudMeterComponent,
        DungeonHudNameRowComponent,
        DungeonHudExpRingComponent,
        DungeonHudPortraitComponent,
        HudIconComponent,
        PmdScrollShellComponent,
        PmdDialogScrollDirective,
    ],
    template: `
        @if (part() === 'team') {
        <!-- The team, above the bottom bar (owner 2026-11-03: "move the
             partner pokemon (or players online), into a small collapsible
             section connected to, and right above the bottom right UI
             container"). -->
        <ng-container [ngTemplateOutlet]="teamCards" />
        } @else if ((!session.isActive() || session.peers().length === 0) && store.dungeonActive()) {
        <!-- Solo (or party-of-one): ONE panel, top-left (owner 2026-11-03:
             "combine them into a UI that is helpful and nice to look at"):
             what is going on (exploring / in combat, from the local
             engine), the floor's weather and your conditions, a queued
             action, and the Status panel's button. -->
        <aside class="sidebar status-panel" [attr.aria-label]="t('story.party.sidebar.solo')">
            <div class="state-row">
                <ng-container [ngTemplateOutlet]="localState" />
                @if (headWhole()) {
                <ng-container [ngTemplateOutlet]="statusEntry" />
                }
            </div>
            @if (headWhole()) {
            <ng-container [ngTemplateOutlet]="conditions" />
            <!-- A menu pick waiting for the next prompt (co-op ticket
                 2026-10-06): solo buffers too, while a turn plays out -->
            <app-buffered-action />
            }
        </aside>
        } @else if (session.isActive() && session.peers().length > 0) {
        <aside
            class="sidebar status-panel mp"
            [attr.aria-label]="
                t(sparring() ? 'story.party.sidebar.match' : 'story.party.sidebar.members')
            ">
            @if (floorSync.isSyncing()) {
            <!-- Nothing in the panel may move when the turn changes hands
                 (owner report 2026-10-05: "lots of shifting UI"). In a
                 fight the banner is two lines that never wrap — the round,
                 then whose move — with a long name list cut short (the
                 whole of it is still in the DOM for a screen reader), and
                 it is never shorter than those two lines while exploring.
                 Only the "down" sentence may run longer: it is the way
                 back, so it is never cut. -->
            <div class="state-row">
            <div class="turn-banner" role="status" [class.mine]="floorSync.myTurn()" [class.roam]="!anyEngaged()" [class.down]="selfDown()">
                @if (sparring() || (!selfDown() && anyEngaged())) {
                <span class="banner-line">
                    <app-hud-icon class="state-icon" name="combat" />
                    <span class="round-no">{{
                        sparring()
                            ? matchLabel()
                            : t('story.party.round', { round: floorSync.round() + 1 })
                    }}</span>
                    @if (selfInDanger()) {
                    <span
                        class="danger-chip"
                        role="img"
                        [attr.aria-label]="t('story.party.enemy-near-label')"
                        >{{ t('dungeon.hud.state.enemy_near') }}</span
                    >
                    }
                </span>
                <span class="banner-line turn-words">{{ turnStatus() }}</span>
                } @else {
                <span class="banner-text">
                    <app-hud-icon class="state-icon" [name]="selfDown() ? 'down' : 'explore'" />
                    <span class="state-word">{{ selfDown() ? t('dungeon.hud.state.down') : t('dungeon.hud.state.exploring') }}</span>
                    @if (selfInDanger()) {
                    <span
                        class="danger-chip"
                        role="img"
                        [attr.aria-label]="t('story.party.enemy-near-label')"
                        >{{ t('dungeon.hud.state.enemy_near') }}</span
                    >
                    }
                </span>
                }
                <!-- Our actions are not acknowledged yet (doc 39 §2.12). It
                     sits ON the banner's top edge, so it never truncates
                     the round line or moves the panel; it reports and never
                     gates the turn or a control. -->
                @if (syncChip(); as chip) {
                <span
                    class="sync-chip"
                    [class.reconnecting]="chip === 'reconnecting'"
                    role="status"
                    aria-live="polite"
                    [attr.aria-label]="t('story.party.syncing-label')"
                    ><app-hud-icon [name]="chip === 'reconnecting' ? 'warn' : 'sync'" />
                    {{ t(chip === 'reconnecting' ? 'story.party.reconnecting' : 'story.party.syncing') }}</span
                >
                }
            </div>
            </div>
            <!-- The turn clock's slot (doc 10 §3). Who the round is gated on
                 once WE have acted, or our own seconds left — either way
                 only after the clock's grace, like the sprite's bubble. The
                 box is always here while the floor syncs and is only made
                 invisible when empty, at a fixed one-line height, so the
                 clock appearing, ticking or going never moves a thing below
                 it. A peer parked on the stairs is never on it: they left
                 the round, so nothing is waiting for them.

                 It is aria-hidden because it changes every second; the
                 region after it is what a screen reader hears, and that
                 speaks twice per clock (TurnClockAnnouncer). -->
            <div class="wait-line" aria-hidden="true" [class.idle]="!clockLine()">
                @if (clockLine(); as clock) {
                <span class="wait-label">{{
                    clock.kind === 'wait'
                        ? t('story.party.clock.waiting', { names: clock.names })
                        : t('story.party.clock.yours')
                }}</span>
                <span class="wait-secs">{{
                    t('story.party.clock.seconds', { seconds: clock.seconds })
                }}</span>
                }
            </div>
            <div class="sr-only" role="status" aria-live="polite">
                @if (clockCue(); as cue) {
                {{
                    cue.kind === 'wait'
                        ? t('story.party.waiting-on', { names: cue.names, seconds: cue.seconds })
                        : t('story.party.your-clock', { seconds: cue.seconds })
                }}
                }
            </div>
            <!-- Beside the clock it is waiting on: what is queued for our
                 next prompt, and the one-press way to take it back -->
            @if (headWhole()) {
            <app-buffered-action />
            }
            } @else if (store.dungeonActive()) {
            <!-- A party whose teammates are on other floors or in town: no
                 floor sync, so no round, but the panel still says what is
                 going on here, from the local engine as solo does
                 (integration pass 2026-11-06: it said nothing at all). -->
            <div class="state-row">
                <ng-container [ngTemplateOutlet]="localState" />
            </div>
            @if (headWhole()) {
            <app-buffered-action />
            }
            }
            @if (headWhole()) {
            <ng-container [ngTemplateOutlet]="hostLine" />
            <ng-container [ngTemplateOutlet]="conditions" />
            <!-- Readouts first, then the panel's buttons -->
            <ng-container [ngTemplateOutlet]="railActions" />
            }
        </aside>
        }

        <!-- Who referees the floor, and the party's buttons: in the head, or
             after the last teammate when the head is short (party-fit.ts). -->
        <ng-template #hostLine>
            @if (inParty() && floorSync.hostId() === session.selfId) {
            <!-- The panel lists no teammates, so when WE referee the floor
                 this is the one place it can say so -->
            <div class="host-self">
                <app-hud-icon name="crown" /> {{ t('story.party.you-host') }}
            </div>
            }
        </ng-template>

        <ng-template #railActions>
            <div class="rail-actions">
                <ng-container [ngTemplateOutlet]="statusEntry" />
                @if (inParty()) {
                <!-- Everyone's HP, conditions and measured ping in one place.
                     The ground menu's Team page ends on the same entry,
                     Connection, for keyboard and pad. -->
                <button type="button" libGameBtn variant="secondary" class="status-btn coop-btn" libRovingToolbarItem (click)="openPartyStatus()">
                    <app-hud-icon name="coop" />
                    <span>{{ t('dungeon.hud.menu.coop') }}</span>
                </button>
                }
                @if (canForfeit()) {
                <!-- Bowing out is never blocked (doc 25 §6) and it is the one
                     way to end a match nobody has to wait for -->
                <button type="button" libGameBtn variant="secondary" class="forfeit" libRovingToolbarItem (click)="forfeit()">
                    {{ t('story.dojo.match.forfeit') }}
                </button>
                }
            </div>
        </ng-template>

        <!-- Exploring / In combat / Down from the local engine (enemy within
             DANGER_RANGE_TILES): solo, and a party not sharing this floor. -->
        <ng-template #localState>
            <div class="turn-banner local" role="status" [class.roam]="!soloInCombat()" [class.down]="selfDown()">
                <span class="banner-text">
                    <app-hud-icon class="state-icon" [name]="selfDown() ? 'down' : soloInCombat() ? 'combat' : 'explore'" />
                    <span class="state-word">{{ t(selfDown() ? 'dungeon.hud.state.down' : soloInCombat() ? 'dungeon.hud.state.combat' : 'dungeon.hud.state.exploring') }}</span>
                </span>
            </div>
        </ng-template>

        <!--
            The floor's weather and the leader's conditions (moved here from
            the bottom bar's leader block, owner 2026-11-03): each a chip
            with its word, the status icon frame beside it as decoration.
        -->
        <ng-template #conditions>
            @if (store.dungeonActive() && (weather() || leaderStatuses().length > 0)) {
            <ul class="conditions" [attr.aria-label]="t('dungeon.hud.conditions')">
                @if (weather(); as sky) {
                <li class="chip weather-chip"><app-hud-icon [name]="weatherIconFor(sky)" />{{ t(weatherKey(sky)) }}</li>
                } @for (status of leaderStatuses(); track status.type) {
                <li class="chip status-chip">
                    <span class="status-icon"><img [src]="statusIconUrl(status.type)" alt="" /></span
                    ><span class="chip-label">{{ statusLabel(status.type) }}</span>
                </li>
                }
            </ul>
            }
        </ng-template>

        <!--
            The team cards (doc 69 §3 [A], ticket H5): one card per teammate
            other than the leader, the AI allies first, then the multiplayer
            peers, each a group named by the teammate, with their face. The
            chevron under them folds the group to a row of faces with a thin
            HP bar each (P, or the chevron; DungeonHudPrefs.partyCards);
            folded, each face still carries its name and HP for a screen
            reader. Rendered at the top of both rails, so solo and party
            read the same.
            A partner's face wears the leader's EXP ring, folded or not
            (owner 2026-12-24), named by the leader's line; the number is
            printed on the leader's row alone. Nobody's EXP is guessed: a
            peer's presence does not carry it, and an escort or a story
            guest keeps none, so their faces have no ring.
            Every card, folded or not, is also a button (its .member-hit,
            owner 2026-12-06): it opens that member's page of the ground
            menu, through openMember and the overlay.
        -->
        <ng-template #teamCards>
            @if (hasCards()) {
            <section class="team" [class.collapsed]="cardsCollapsed()" [attr.aria-label]="t('dungeon.hud.team.aria')">
                <!-- No fold of its own since 2026-11-04: the party panel's
                     collapse control (the overlay's, on the panel's right
                     edge, and P) folds the whole panel, these rows with it. -->
                <!-- Each card's button and a peer's mute toggle are items
                     of the party panel's ONE roving toolbar (the overlay's
                     .side-wrap, doc 86 §6 row 1), which walks on from the
                     leader's card above to the collapse tab below. A
                     toolbar of their own inside it would answer the same
                     arrow twice. -->
                <!-- The one part of the panel that scrolls (owner 2026-12-24),
                     by the wheel, a finger, the drawn bar, or focus: every
                     card's button brings its card into view, so the bar is
                     no stop of its own. -->
                <app-pmd-scroll-shell thin fill [barStop]="false">
                <div class="team-scroll" appPmdDialogScroll aria-labelledby="dhud-team-name">
                <span class="sr-only" id="dhud-team-name">{{ t('dungeon.hud.team.aria') }}</span>
                @if (!headWhole()) {
                <app-buffered-action />
                }
                <div
                    id="dhud-team-cards"
                    class="cards"
                    role="group"
                    [attr.aria-label]="t('dungeon.hud.team.aria')">
                    @if (cardsCollapsed()) {
                    @for (ally of store.allyEntities(); track ally.id) {
                    <div class="mini" role="group" [attr.aria-labelledby]="'dhud-card-' + ally.id">
                        <button
                            type="button"
                            libGameBtn
                            variant="ghost"
                            class="member-hit"
                            libRovingToolbarItem
                            [attr.data-member-id]="ally.id"
                            [attr.aria-label]="t('dungeon.hud.party.open_menu', { name: nameOf(ally) })"
                            [attr.aria-describedby]="ringed(ally) ? 'dhud-exp-' + ally.id : null"
                            (mousedown)="$event.preventDefault()"
                            (click)="openMember.emit(ally.id)"></button>
                        <div class="face-box" [class.ringed]="ringed(ally)">
                            <app-dungeon-hud-portrait
                                class="mini-portrait"
                                [species]="ally.speciesName"
                                [forme]="ally.formeSpecies"
                                [mega]="ally.megaForme"
                                [shiny]="!!ally.isShiny"
                                [looks]="ally.looks"
                                [down]="ally.stats.hp <= 0" />
                            @if (ringed(ally)) {
                            <app-dungeon-hud-exp-ring [id]="'dhud-exp-' + ally.id" [exp]="expOf(ally)" [label]="expLabel(ally)" />
                            }
                        </div>
                        <span class="sr-only" [id]="'dhud-card-' + ally.id">{{ nameOf(ally) }}</span>
                        <span
                            class="mini-track"
                            role="img"
                            [attr.aria-label]="miniLabel(nameOf(ally), ally.stats.hp, ally.stats.maxHp, ally.stats.hp <= 0)"
                            ><span
                                class="mini-fill"
                                [attr.data-tone]="hpTone(ally.stats.hp, ally.stats.maxHp)"
                                [style.width.%]="hpPercent(ally.stats.hp, ally.stats.maxHp)"></span
                        ></span>
                    </div>
                    } @for (peer of session.peers(); track peer.peerId) {
                    <div class="mini" role="group" [attr.aria-labelledby]="'dhud-card-' + peer.peerId">
                        <button
                            type="button"
                            libGameBtn
                            variant="ghost"
                            class="member-hit"
                            libRovingToolbarItem
                            [attr.data-member-id]="peerMenuId(peer.peerId)"
                            [attr.aria-label]="t('dungeon.hud.party.open_menu', { name: peer.name })"
                            (mousedown)="$event.preventDefault()"
                            (click)="openMember.emit(peerMenuId(peer.peerId))"></button>
                        <app-dungeon-hud-portrait
                            class="mini-portrait"
                            [species]="peer.species"
                            [forme]="peerForme(peer)"
                            [mega]="peerMega(peer)"
                            [shiny]="peer.shiny === 1"
                            [looks]="peer"
                            [down]="isDown(peer.peerId)" />
                        <span class="sr-only" [id]="'dhud-card-' + peer.peerId">{{ peer.name }}</span>
                        <span
                            class="mini-track"
                            role="img"
                            [attr.aria-label]="miniLabel(peer.name, peer.hp, peer.maxHp, isDown(peer.peerId))"
                            ><span
                                class="mini-fill"
                                [attr.data-tone]="hpTone(peer.hp, peer.maxHp)"
                                [style.width.%]="hpPercent(peer.hp, peer.maxHp)"></span
                        ></span>
                    </div>
                    }
                    } @else {
                    @for (ally of store.allyEntities(); track ally.id) {
                    <div class="ally card" role="group" [class.small]="small()" [attr.aria-labelledby]="'dhud-card-' + ally.id">
                        <!-- The card's own button, over all of it: this
                             ally's page of the ground menu (Status,
                             Tactics, Moves, the leader switch, Take) -->
                        <button
                            type="button"
                            libGameBtn
                            variant="ghost"
                            class="member-hit"
                            libRovingToolbarItem
                            [attr.data-member-id]="ally.id"
                            [attr.aria-label]="t('dungeon.hud.party.open_menu', { name: nameOf(ally) })"
                            [attr.aria-describedby]="ringed(ally) ? 'dhud-exp-' + ally.id : null"
                            (mousedown)="$event.preventDefault()"
                            (click)="openMember.emit(ally.id)"></button>
                        <div class="face-box" [class.ringed]="ringed(ally)">
                            <app-dungeon-hud-portrait
                                class="portrait"
                                [species]="ally.speciesName"
                                [forme]="ally.formeSpecies"
                                [mega]="ally.megaForme"
                                [shiny]="!!ally.isShiny"
                                [looks]="ally.looks"
                                [down]="ally.stats.hp <= 0" />
                            @if (ringed(ally)) {
                            <app-dungeon-hud-exp-ring [id]="'dhud-exp-' + ally.id" [exp]="expOf(ally)" [label]="expLabel(ally)" />
                            }
                        </div>
                        <div class="card-body">
                            @if (small()) {
                            <ng-container
                                [ngTemplateOutlet]="smallCard"
                                [ngTemplateOutletContext]="{
                                    $implicit: {
                                        id: ally.id,
                                        name: nameOf(ally),
                                        hp: ally.stats.hp,
                                        max: ally.stats.maxHp,
                                        down: ally.stats.hp <= 0,
                                        statuses: allyStatuses(ally.statuses),
                                    },
                                }" />
                            } @else {
                            <app-dungeon-hud-name-row
                                class="ally-name"
                                [attr.id]="'dhud-card-' + ally.id"
                                [name]="nameOf(ally)"
                                [level]="ally.stats.level"
                                [shiny]="!!ally.isShiny"
                                [mega]="ally.megaForme"
                                [capped]="ally.stats.levelCap !== undefined" />
                            <app-dungeon-hud-meter
                                layout="inline"
                                [key]="hpKey()"
                                [value]="ally.stats.hp"
                                [max]="ally.stats.maxHp"
                                [label]="
                                    t('dungeon.hud.ally_hp_aria', {
                                        name: nameOf(ally),
                                        hp: ally.stats.hp,
                                        max: ally.stats.maxHp,
                                    })
                                " />
                            @if (ally.stats.hp <= 0 || (ally.statuses ?? []).length > 0) {
                            <ul class="card-chips" [attr.aria-label]="t('dungeon.hud.conditions')">
                                @if (ally.stats.hp <= 0) {
                                <li class="chip down">{{ t('dungeon.hud.team.down') }}</li>
                                } @for (status of ally.statuses ?? []; track status.type) {
                                <li class="chip">{{ statusLabel(status.type) }}</li>
                                }
                            </ul>
                            }
                            }
                        </div>
                    </div>
                    }
            @for (peer of session.peers(); track peer.peerId) {
            <div
                class="peer card"
                role="group"
                [class.small]="small()"
                [attr.aria-labelledby]="'dhud-card-' + peer.peerId"
                [class.opponent]="isOpponent(peer.peerId)">
                <!-- The card's own button, under its mute toggle: the
                     teammate's page of the ground menu (Status) -->
                <button
                    type="button"
                    libGameBtn
                    variant="ghost"
                    class="member-hit"
                            libRovingToolbarItem
                    [attr.data-member-id]="peerMenuId(peer.peerId)"
                    [attr.aria-label]="t('dungeon.hud.party.open_menu', { name: peer.name })"
                    (mousedown)="$event.preventDefault()"
                    (click)="openMember.emit(peerMenuId(peer.peerId))"></button>
                <app-dungeon-hud-portrait
                    class="portrait"
                    [species]="peer.species"
                    [forme]="peerForme(peer)"
                    [mega]="peerMega(peer)"
                    [shiny]="peer.shiny === 1"
                    [looks]="peer"
                    [down]="isDown(peer.peerId)" />
                <div class="card-body">
                @if (small()) {
                <ng-container
                    [ngTemplateOutlet]="smallCard"
                    [ngTemplateOutletContext]="{
                        $implicit: {
                            id: peer.peerId,
                            name: peer.name,
                            hp: peer.hp,
                            max: peer.maxHp,
                            down: isDown(peer.peerId) || (!sparring() && peer.hp <= 0),
                            statuses: peerStatuses(peer),
                            mark: teamMarkFor(peer.peerId),
                            place: smallPlace(peer),
                            round: roundChipFor(peer.peerId),
                        },
                    }" />
                } @else {
                <!-- One line, always: the name gives way (ellipsis) to the
                     chips on the right, so a round chip changing from "…"
                     to "✓ Attack 1/2" never wraps the card taller -->
                <div class="peer-name">
                    @if (teamMarkFor(peer.peerId); as mark) {
                    <!-- Sides read as SHAPE + LETTER; colour carries nothing -->
                    <span class="team-mark" aria-hidden="true">{{ mark.shape }}</span>
                    <span class="sr-only">{{ mark.label }}. </span>
                    }
                    <app-rank-badge [rank]="rankBadge(peer)" />
                    <!-- Guild seal (doc 28 §2): the rosette's SHAPE on the
                         name row (filled for registered, a dashed ring for
                         not), its word for a screen reader here and printed
                         in the Co-op status screen. Its own row of the card
                         cost the third teammate's HP at 1920x1080
                         (integration pass 2026-11-06). -->
                    <app-registered-seal class="seal" [registered]="peer.vf === 1" [glyphOnly]="true" [libTooltip]="sealLabel(peer)" libTooltipPassEscape />
                    <span class="peer-label" [id]="'dhud-card-' + peer.peerId">{{ peer.name }}</span>
                    <span class="sr-only">, {{ sealLabel(peer) }}</span>
                    @if (peer.level) {
                    <span class="level-pill">{{ t('dungeon.hud.level', { level: peer.level }) }}</span>
                    }
                    @if (peer.peerId === floorSync.hostId()) {
                    <!-- The floor host (doc 51 §5): a crown for the eye, the
                         word for a screen reader. Never in town — hostId is
                         null off a floor, and the town has no host. -->
                    <span
                        class="host-chip"
                        role="img"
                        [attr.aria-label]="t('story.party.floor-host-label')"
                        ><app-hud-icon name="crown" /></span
                    >
                    }
                    @if (teamMarkFor(peer.peerId); as mark) {
                    <span class="team-text" aria-hidden="true">{{ mark.label }}</span>
                    }
                    @if (chat.chatEnabled()) {
                    <!-- One-tap chat mute (doc 23 §6) — stored by team-name
                         hash, so it survives the peer's next page load. A
                         toggle: muted is aria-pressed, which ngx-ui draws as
                         its selected state (a fill AND a border), so the
                         glyph is not the only sign of it. -->
                    <button
                        type="button"
                        libGameBtn
                        variant="ghost"
                        class="mute-btn"
                        libRovingToolbarItem
                        (click)="chat.toggleMute(peer.name)"
                        [attr.aria-pressed]="chat.isMuted(peer.name)"
                        [attr.aria-label]="t('story.party.mute', { name: peer.name })">
                        <app-hud-icon [name]="chat.isMuted(peer.name) ? 'muted' : 'speaker'" />
                    </button>
                    }
                    <span class="peer-chips">
                    @if (isDown(peer.peerId)) {
                    <!-- Doc 10 §5: a body on the floor, said in the rail as
                         well as in the log — glyph AND word, like every other
                         chip here, and the aria-label carries the way out. In
                         a spar the seat line below already says "is out", so
                         this is the co-op read only. -->
                    <span
                        class="down-chip"
                        role="img"
                        [attr.aria-label]="t('story.party.peer-down-label')"
                        >{{ t('story.party.peer-down') }}</span
                    >
                    } @else if (inDanger(peer.peerId)) {
                    <span
                        class="danger-chip"
                        role="img"
                        [attr.aria-label]="t('story.party.enemy-near-label')"
                        ><app-hud-icon name="combat" /></span
                    >
                    }
                    @if (roundChipFor(peer.peerId); as chip) {
                    <span class="round-chip" [class.done]="chip.done">{{ chip.label }}</span>
                    }
                    </span>
                </div>
                <div class="peer-detail">
                    @if (sparring()) {
                    <span class="peer-where">{{ peerSpecies(peer) }} · {{ seatStateFor(peer.peerId) }}</span>
                    } @else {
                    <span class="peer-where">
                        {{ peerSpecies(peer) }}@if (peerElsewhere(peer)) { · {{ locationLabel(peer) }} }
                        @if (peer.inCutscene) { · {{ t('story.party.in-scene') }} }
                    </span>
                    }
                    <!-- Measured round trip, compact. The short form is for
                         the eye; a screen reader gets the whole sentence,
                         so "measuring" can never be heard as 0 ms. -->
                    @let link = session.connectionFor(peer.peerId);
                    <span class="ping-chip" [attr.data-state]="link.state">
                        <span aria-hidden="true">{{ connectionGlyph(link.state) }} {{ pingChip(link) }}</span>
                        <span class="sr-only">{{ pingSentence(link) }}</span>
                    </span>
                </div>
                <!-- The meter an AI ally's pill and the top vitals use
                     (#3114): the number beside the bar, never on its fill,
                     and a low bar cut into segments as well as turned red -->
                <app-dungeon-hud-meter
                    class="peer-hp"
                    layout="inline"
                    [key]="hpKey()"
                    [value]="peer.hp"
                    [max]="peer.maxHp"
                    [label]="t('story.party.hp', { hp: peer.hp, max: peer.maxHp })" />
                @if (peerStatuses(peer).length > 0) {
                <ul class="card-chips" [attr.aria-label]="t('dungeon.hud.conditions')">
                    @for (status of peerStatuses(peer); track status) {
                    <li class="chip">{{ statusLabel(status) }}</li>
                    }
                </ul>
                }
                }
                </div>
            </div>
            }
                    }
                </div>
                @if (!headWhole()) {
                <ng-container [ngTemplateOutlet]="hostLine" />
                <ng-container [ngTemplateOutlet]="conditions" />
                <ng-container [ngTemplateOutlet]="railActions" />
                }
                </div>
                </app-pmd-scroll-shell>
            </section>
            }
        </ng-template>

        <!--
            A small card's two lines (party-fit.ts): the name, where they are
            when that is not here, whether they have moved this round, the conditions as the badge icons their
            sprite wears (each named for a screen reader), the HP and its
            bar. The rest of a full card (level, rank, seal, ping, mute) is
            on the member's own page, the Connection screen and the chat.
        -->
        <ng-template #smallCard let-member>
            <div class="small-line">
                @if (member.mark; as mark) {
                <span class="team-mark" aria-hidden="true">{{ mark.shape }}</span>
                <span class="sr-only">{{ mark.label }}. </span>
                }
                <span class="small-who">
                    <span class="peer-label" [id]="'dhud-card-' + member.id">{{ member.name }}</span>
                    @if (member.place; as place) {
                    <span class="small-place">{{ place }}</span>
                    }
                </span>
                @if (member.round; as round) {
                <span class="round-chip" [class.done]="round.done">{{ round.done ? '✓' : '…' }}</span>
                }
                @if (member.statuses.length > 0) {
                <ul class="card-icons" [attr.aria-label]="t('dungeon.hud.conditions')">
                    @for (status of member.statuses; track status; let at = $index) {
                    <li>
                        @if (at < smallIcons) {
                        <span class="status-icon"><img [src]="statusIconUrl(status)" alt="" /></span>
                        }
                        <span class="sr-only">{{ statusLabel(status) }}</span>
                    </li>
                    }
                </ul>
                @if (member.statuses.length > smallIcons) {
                <span class="more-icons" aria-hidden="true">+{{ member.statuses.length - smallIcons }}</span>
                }
                }
                @if (member.down) {
                <span class="down-chip">{{ t('dungeon.hud.team.down') }}</span>
                } @else {
                <span class="small-hp" aria-hidden="true">{{ member.hp }}/{{ member.max }}</span>
                }
            </div>
            <app-dungeon-hud-meter
                layout="bar"
                [key]="t('dungeon.hud.hp')"
                [value]="member.hp"
                [max]="member.max"
                [label]="miniLabel(member.name, member.hp, member.max, member.down)" />
        </ng-template>

        <!--
            The third way into the Status panel (doc 30 §3.1). It hangs off
            the "exploring freely" rail because that banner is where a player
            is already looking when they want to know why their Attack has an
            arrow on it — and it is a SIBLING of the banner, never a child:
            the banner is role="status", a live region, and a control inside
            one gets its label read out again on every round change.

            One template, rendered in both branches (solo and party), so the
            two rails can never grow different entry points. Gated on a live
            dungeon because the party rail also shows in town, where the hub
            Tab menu is the way in.

            Wherever it renders it sits in the rail's .rail-actions panel,
            beside the banner rather than in it.
        -->
        <ng-template #statusEntry>
            @if (statusEntryShown()) {
            <button
                type="button"
                libGameBtn
                variant="secondary"
                class="status-btn"
                libRovingToolbarItem
                [attr.aria-label]="t('story.status.open')"
                (click)="openStatus()">
                <app-hud-icon name="status" />
                <span class="status-word" aria-hidden="true">{{ t('story.status.open') }}</span>
            </button>
            }
        </ng-template>
    `,
    styles: [
        `
            @use './dungeon-hud-chrome' as chrome;

            /* Design space: raw 1920x1080 px, fonts times --ui-font-scale.
               Every box here is a panel of the dungeon HUD's family (layout
               B of #3114), drawn by the chrome partial's mixins in the
               --dhud-* tokens; the banner's frame and the chips speak in the
               status accents the family's contrast table holds to AA over a
               white floor (ui-colours.config.spec.ts). */
            :host {
                display: block;
                pointer-events: none;
            }

            /* The top-left status panel (owner 2026-11-03): ONE panel of
               the family for what is going on, the conditions and the
               Status / Co-op buttons, where there used to be three boxes. */
            /* Since 2026-11-04 a SECTION of the party panel (the overlay's
               .side-panel draws the one frame round it, the leader's row
               and the team's), not a panel of its own. */
            .sidebar {
                display: flex;
                flex-direction: column;
                gap: 8px;
                width: 100%;
                min-width: 0;
            }

            .status-panel {
                /* The sync chip's anchor */
                position: relative;
            }

            /* Collapsed (sidenav-style): the state's icon, the buttons'
               icons. Every word stays for a screen reader. */
            :host(.compact) .state-word,
            :host(.compact) .status-word,
            :host(.compact) .coop-btn span,
            :host(.compact) .conditions,
            :host(.compact) .wait-line,
            :host(.compact) .host-self,
            :host(.compact) .turn-banner .danger-chip,
            :host(.compact) .banner-line .round-no {
                position: absolute;
                width: 1px;
                height: 1px;
                margin: -1px;
                overflow: hidden;
                clip: rect(0, 0, 0, 0);
                white-space: nowrap;
            }

            :host(.compact) .state-row,
            :host(.compact) .rail-actions {
                flex-direction: column;
                align-items: center;
                gap: 6px;
            }

            :host(.compact) .turn-banner {
                align-items: center;
                max-width: 100%;
                min-height: 0;
                --hud-icon-size: 1.4em;
            }

            :host(.compact) .status-btn {
                padding-inline: 6px;
            }

            .state-row {
                display: flex;
                align-items: center;
                gap: 10px;
                min-width: 0;
            }

            /* A short head (party-fit.ts) keeps whose move it is; the clock
               is over the sprite it is running for. The words stay for a
               screen reader. */
            :host(.head-short) .wait-line,
            :host(.head-line) .round-no,
            :host(.head-line) .turn-banner .danger-chip,
            :host(.head-line.compact) .turn-words {
                position: absolute;
                width: 1px;
                height: 1px;
                margin: -1px;
                overflow: hidden;
                clip: rect(0, 0, 0, 0);
                white-space: nowrap;
            }

            :host(.head-line) .status-panel .turn-banner {
                flex-direction: row;
                justify-content: flex-start;
                align-items: center;
                gap: 6px;
                min-height: 0;
                font-size: calc(10px * var(--ui-font-scale, 1));
                --hud-icon-size: 28px;
            }

            :host(.head-line) .banner-line {
                flex: none;
            }

            :host(.head-line) .state-row {
                justify-content: center;
            }

            :host(.head-line) .turn-words {
                flex: 0 1 auto;
            }


            /* What is going on, in a colour AND a word AND an icon: blue for
               a fight, gold for our move, green for exploring, the danger
               rose when down. Inside the panel, so no frame of its own. */
            .turn-banner {
                flex: 1 1 auto;
                min-width: 0;
                color: var(--pmd-info);
                font-size: calc(12px * var(--ui-font-scale, 1));
                /* Two lines tall whatever it says in a fight, so a fight
                   starting or ending never resizes the panel (the wait slot
                   below holds still for the same reason). */
                display: flex;
                flex-direction: column;
                justify-content: center;
                box-sizing: content-box;
                line-height: 1.3;
                min-height: calc(1.3 * 12px * var(--ui-font-scale, 1));
                --hud-icon-size: 1.1em;
            }

            .banner-text, .banner-line {
                display: flex;
                align-items: center;
                gap: 6px;
                min-width: 0;
            }

            /* The co-op banner is two lines tall in or out of a fight, so a
               fight starting or ending never resizes the panel. */
            .mp .turn-banner {
                min-height: calc(2 * 1.3 * 12px * var(--ui-font-scale, 1));
            }

            /* ...except the local line of a party off this floor: no round
               comes or goes there, so it is solo's one line. */
            .mp .turn-banner.local {
                min-height: calc(1.3 * 12px * var(--ui-font-scale, 1));
            }

            /* "In combat" is one phrase: never broken over two lines. */
            .state-word {
                min-width: 0;
                overflow: hidden;
                text-overflow: ellipsis;
                font-weight: bold;
                white-space: nowrap;
            }

            /* One line, never wrapped: a long list of names is cut short
               for the eye rather than pushing the rail down */
            .banner-line {
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }

            /* A block, so its own words take the ellipsis (a flex box's do
               not), and folded it starts at the column's edge. */
            .turn-words {
                display: block;
                max-width: 100%;
            }

            .turn-banner .danger-chip {
                margin-left: 4px;
            }

            /* A tab on the banner's top border: out of the flow, so it
               neither pushes the rail down nor gets cut by the round line's
               ellipsis. Half of it rides above the banner, in the rail's
               top margin. */
            .sync-chip {
                position: absolute;
                top: 0;
                right: 6px;
                transform: translateY(-50%);
                background: var(--dhud-panel-bg);
                border: 1px solid var(--pmd-info);
                border-radius: 4px;
                padding: 0 4px;
                font-size: calc(9px * var(--ui-font-scale, 1));
                line-height: 1.3;
                white-space: nowrap;
                color: var(--pmd-info);
            }

            .sync-chip.reconnecting {
                border-color: var(--pmd-warn);
                color: var(--pmd-warn);
            }

            .turn-banner.mine {
                color: var(--pmd-gold-bright);
            }

            .turn-banner.roam {
                color: var(--pmd-ok);
            }

            /* Down outranks the rest: the way back is the thing to read */
            .turn-banner.down {
                color: var(--dhud-log-danger);
            }

            .round-no {
                font-weight: bold;
            }

            /* Reads as a note under the banner, not a second banner. A
               reserved box: one line, a fixed height, hidden rather than
               removed when there is no clock — so it never moves the cards
               below it when it comes, ticks or goes. The height is the
               content's, as on the banner. */
            .wait-line {
                padding: 0;
                color: var(--pmd-gold-bright);
                font-size: calc(10px * var(--ui-font-scale, 1));
                display: flex;
                justify-content: space-between;
                gap: 6px;
                white-space: nowrap;
                box-sizing: content-box;
                line-height: 1.3;
                height: calc(1.3 * 10px * var(--ui-font-scale, 1));
                overflow: hidden;
                transition:
                    opacity 0.2s ease,
                    visibility 0.2s;
            }

            .wait-line.idle {
                opacity: 0;
                visibility: hidden;
            }

            @media (prefers-reduced-motion: reduce) {
                .wait-line {
                    transition: none;
                }
            }

            .wait-label {
                flex: 1 1 auto;
                min-width: 0;
                overflow: hidden;
                text-overflow: ellipsis;
            }

            /* Same-width digits, right-aligned in a box wide enough for
               two of them, so 10s becoming 9s moves nothing */
            .wait-secs {
                flex: none;
                min-width: 3ch;
                text-align: right;
                font-variant-numeric: tabular-nums;
            }

            /* The team (owner 2026-11-04): rows under the leader's, in the
               same panel. A teammate's face is smaller than the leader's and
               indented by the difference, so every HP bar in the panel
               starts at the same x (chrome.$member-*). */
            .team {
                display: flex;
                flex-direction: column;
                min-width: 0;
                min-height: 0;
            }

            /* The list takes what the head leaves of the panel, down to
               nothing: the panel's own cap is the room, and this scrolls in
               it. The bar's gutter comes out of the panel's right padding,
               so the cards keep their width. It takes the pointer, so the
               wheel and a finger scroll it from anywhere on it. */
            .team app-pmd-scroll-shell {
                pointer-events: auto;
                margin-inline-end: -8px;
                /* Four CSS px at least: six design px are two on a phone */
                --lib-game-scrollbar-size-thin: max(6px, calc(4 * var(--ui-real-px, 1px)));
            }

            :host(.compact) .team app-pmd-scroll-shell {
                margin-inline-end: -6px;
            }

            .team-scroll {
                position: relative;
                display: flex;
                flex-direction: column;
                gap: 8px;
                min-width: 0;
                min-height: 0;
                /* An EXP ring reaches 4px past its face, so the edge that
                   clips stands that far out. */
                padding: 4px 2px 4px 4px;
                margin: -4px 0 -4px -4px;
                overflow: hidden auto;
                overscroll-behavior: contain;
                touch-action: pan-y;
                scrollbar-width: none;
            }

            .cards {
                display: flex;
                flex: none;
                flex-direction: column;
                align-items: stretch;
                gap: 8px;
                min-width: 0;
            }

            .card,
            .peer {
                position: relative;
                display: flex;
                align-items: flex-start;
                gap: chrome.$member-gap;
                box-sizing: border-box;
                min-width: 0;
                padding-left: chrome.$member-indent;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: chrome.$line-height;
                color: var(--dhud-text);
            }

            /* Each member's row is a button (owner 2026-12-06), lying over
               the card; the row is its positioning box */
            .member-hit {
                @include chrome.member-hit;
            }

            /* A partner's face and its EXP ring: the leader's, a size down */
            .face-box {
                @include chrome.ringed-face(chrome.$member-face, 4px, 3px, 2);
            }

            .mini .face-box {
                width: chrome.$member-face-compact;
                height: chrome.$member-face-compact;
            }

            .portrait {
                flex: none;
                width: chrome.$member-face;
                height: chrome.$member-face;
                border: 1px solid var(--dhud-frame);
                border-radius: 50%;
            }

            .card-body {
                display: flex;
                flex-direction: column;
                gap: 3px;
                flex: 1 1 auto;
                min-width: 0;
            }

            /* A small card: one line and the bar beside a smaller face, and
               never shorter than a target (--ui-target-min, real px). */
            .card.small {
                align-items: center;
                gap: 8px;
                min-height: var(--ui-target-min, 24px);
                padding-left: 0;
            }

            /* Closer together than full cards: seven of them stand under the
               whole head on a 16:9 screen. */
            .card.small + .card.small {
                margin-top: -3px;
            }

            .card.small > .portrait,
            .card.small .face-box {
                width: chrome.$member-face-line;
                height: chrome.$member-face-line;
            }

            .card.small .card-body {
                gap: 2px;
            }

            .small-line {
                display: flex;
                align-items: center;
                gap: 6px;
                min-width: 0;
                line-height: 1.05;
                white-space: nowrap;
            }

            .small-line .peer-label {
                flex: 1 1 auto;
            }

            /* The name, and where they are when that is not here. One line
               high whatever it holds, so the place never makes a card taller:
               where it does not fit beside the whole name it wraps under it,
               out of sight, and is left to a screen reader and the member's
               own page. */
            .small-who {
                display: flex;
                flex: 1 1 0;
                flex-wrap: wrap;
                align-content: flex-start;
                align-items: center;
                column-gap: 6px;
                min-width: 0;
                height: 1.05em;
                overflow: hidden;
            }

            .small-place {
                flex: none;
                max-width: 60%;
                overflow: hidden;
                text-overflow: ellipsis;
                font-size: calc(9px * var(--ui-font-scale, 1));
                color: var(--dhud-text-dim);
            }

            .small-line .round-chip,
            .small-hp,
            .more-icons {
                flex: none;
            }

            .small-hp,
            .more-icons {
                font-size: calc(9px * var(--ui-font-scale, 1));
                font-variant-numeric: tabular-nums;
            }

            .card-icons {
                display: flex;
                flex: none;
                gap: 3px;
                margin: 0;
                padding: 0;
                list-style: none;
            }

            .card-icons .status-icon {
                width: calc(9px * var(--ui-font-scale, 1));
                height: calc(9px * var(--ui-font-scale, 1));
            }

            .ally-name {
                --dhud-name-px: 11px;
                --dhud-level-px: 9px;
            }

            .card-body app-dungeon-hud-meter {
                --dhud-meter-track: 6px;
            }

            /* The level in the gold primary, as on the name row */
            .level-pill {
                flex: none;
                font-size: calc(9px * var(--ui-font-scale, 1));
                color: var(--dhud-level-text);
            }

            .card-chips {
                display: flex;
                flex-wrap: wrap;
                gap: 4px;
                margin: 0;
                padding: 0;
                list-style: none;
            }

            .chip {
                @include chrome.condition-chip(9px);
            }

            /* Down is a word in the chip as well as the grey face */
            .chip.down {
                font-weight: bold;
                color: var(--dhud-log-danger);
            }

            /* Collapsed: a column of faces, a thin HP bar under each */
            .team.collapsed .cards {
                align-items: center;
                gap: 8px;
            }

            .mini {
                position: relative;
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 4px;
                width: chrome.$member-face-compact-lead;
            }

            .mini-portrait {
                width: chrome.$member-face-compact;
                height: chrome.$member-face-compact;
                border: 1px solid var(--dhud-frame);
                border-radius: 50%;
            }

            .face-box > app-dungeon-hud-portrait {
                flex: 1 1 auto;
                width: auto;
                height: auto;
                min-width: 0;
            }

            .mini .mini-track {
                align-self: stretch;
            }

            .mini-track {
                @include chrome.bar-track(5px);
            }

            .mini-fill {
                @include chrome.bar-fill(ok);
            }

            .mini-fill[data-tone='warn'] {
                @include chrome.bar-tone(warn);
            }

            .mini-fill[data-tone='low'] {
                @include chrome.bar-tone(low);
            }

            /* The name row is one line whatever its chips say: the name
               shrinks (and is cut with an ellipsis) before anything wraps */
            .peer-name {
                display: flex;
                align-items: center;
                gap: 4px;
                white-space: nowrap;
            }

            .peer-label {
                flex: 0 1 auto;
                min-width: 0;
                overflow: hidden;
                text-overflow: ellipsis;
                color: var(--dhud-text);
            }

            .peer-chips {
                margin-left: auto;
                display: flex;
                align-items: center;
                gap: 4px;
                flex: 0 1 auto;
                min-width: 0;
            }

            /* The round chips are plain words in an accent, not boxed
               chips: they come and go every round, and a box taller than
               the name would make the row grow when one appears */
            .round-chip {
                min-width: 0;
                overflow: hidden;
                text-overflow: ellipsis;
                font-size: calc(10px * var(--ui-font-scale, 1));
                color: var(--pmd-gold-bright);
            }

            /* The tick says it; the colour repeats it */
            .round-chip.done {
                color: var(--pmd-ok);
            }

            .danger-chip {
                flex: none;
                font-size: calc(10px * var(--ui-font-scale, 1));
                color: var(--pmd-warn);
            }

            /* Down beats "enemy near": the same corner, and the one the row
               shows when both are true (the chip is the more urgent fact,
               and a body has no combat range of its own). The glyph and the
               word carry it; the low-HP red only repeats it. */
            .down-chip {
                flex: none;
                font-size: calc(10px * var(--ui-font-scale, 1));
                font-weight: bold;
                color: var(--dhud-log-danger);
            }

            /* The rail is pointer-events: none so it never eats a click meant
               for the world; the mute toggle re-enables them for itself. A
               ghost button: no frame until it is pressed, when ngx-ui's
               selected state paints its fill and border. Tight padding, so
               the name row stays one line of text tall. */
            .mute-btn {
                @include chrome.member-hit-above;
                pointer-events: auto;
                flex: none;
                padding: 1px 4px;
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1;
            }

            /* One row: where they are, the ping beside it (the seal is on
               the name row). A long place wraps in its own column rather
               than being cut. */
            .peer-detail {
                display: grid;
                grid-template-columns: minmax(0, 1fr) auto;
                align-items: start;
                column-gap: 6px;
                row-gap: 4px;
                font-size: calc(10px * var(--ui-font-scale, 1));
                color: var(--dhud-text-dim);
            }

            /* Only the flavor half of the line is dim; the seal is credential
               state and keeps its own colours */
            .peer-where {
                grid-row: 1;
                grid-column: 1;
                overflow-wrap: anywhere;
            }

            .peer-name .seal {
                flex: none;
            }

            /* A fixed minimum width and same-width digits: the round trip
               is re-measured every few seconds, and 48ms becoming 112ms
               must not re-wrap the line beside it and grow the card */
            .ping-chip {
                grid-row: 1;
                grid-column: 2;
                min-width: 8ch;
                text-align: right;
                font-variant-numeric: tabular-nums;
                font-size: calc(9px * var(--ui-font-scale, 1));
            }

            /* The chip already says "poor"; the warn colour only repeats it */
            .ping-chip[data-state='poor'] {
                color: var(--pmd-warn);
            }

            .host-chip {
                font-size: calc(10px * var(--ui-font-scale, 1));
            }

            .host-self {
                display: flex;
                align-items: center;
                gap: 6px;
                padding: 0;
                color: var(--pmd-gold-bright);
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: chrome.$line-height;
                text-align: center;
            }

            /* Sparring: the opponent's card is marked by a dashed edge as
               well as its team glyph — a second non-colour cue, so the two
               sides stay apart in greyscale (WCAG 2.2 AA) */
            .peer.opponent {
                border-style: dashed;
            }

            .team-mark {
                font-size: calc(12px * var(--ui-font-scale, 1));
                color: var(--dhud-text);
            }

            .team-text {
                font-size: calc(10px * var(--ui-font-scale, 1));
                color: var(--dhud-text-dim);
            }

            /* The rail's buttons, on one panel of the family (owner playtest
               2026-10-27: "the Status text is white and is hard to see on
               some dungeon floors"). The secondary button is a translucent
               white wash with white text, contrast-checked only over dark
               backdrops, so loose over a bright tileset it read white on
               near-white. Here every button's backdrop is the HUD panel.
               The panel takes no clicks; the buttons re-enable their own.
               The buttons share a row while their labels fit, and wrap one
               to a row when they do not (Spanish's "Estado cooperativo"):
               two stacked buttons cost the rail a teammate's HP row at
               1920x1080 in a fight, where it clips at the dock. */
            .rail-actions {
                display: flex;
                flex-wrap: wrap;
                gap: 6px;
            }

            /* The conditions row: the floor's weather (dashed, it is the
               floor's, not yours) and your statuses, each a word. */
            .conditions {
                display: flex;
                flex-wrap: wrap;
                gap: 6px;
                margin: 0;
                padding: 0;
                list-style: none;
            }

            .conditions .chip {
                @include chrome.condition-chip(9px);
                --hud-icon-size: 1.1em;
            }

            .weather-chip {
                border-style: dashed;
                color: var(--dhud-text-dim);
            }

            /* Frame 0 of the same icon/ strip the badge above the sprite
               plays (doc 30 §3.1): a square window over the strip's left. */
            .status-icon {
                display: block;
                flex: none;
                width: calc(13px * var(--ui-font-scale, 1));
                height: calc(13px * var(--ui-font-scale, 1));
                overflow: hidden;
            }

            .status-icon img {
                display: block;
                width: auto;
                height: 100%;
                image-rendering: pixelated;
            }

            /* The rail is pointer-events: none so it never eats clicks meant
               for the world; each of its buttons re-enables them for itself.
               The game font is set, not inherited: a button does not inherit
               font-family, so it fell back to the browser's serif. */
            .status-btn {
                pointer-events: auto;
                flex: 0 0 auto;
                display: inline-flex;
                align-items: center;
                gap: 6px;
                padding-inline: 10px;
                --hud-icon-size: 1.15em;
                min-height: var(--ui-target-min, 24px);
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: chrome.$line-height;
            }

            /* Low on space (hud-fit.ts) */
            :host-context(.hud-frame.low) .status-btn {
                min-height: max(32px, var(--dhud-target, 24px));
                padding: 1px 8px;
                font-size: calc(9px * var(--ui-font-scale, 1));
            }

            .forfeit {
                pointer-events: auto;
                flex: 1 1 auto;
                padding-inline: 8px;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: chrome.$line-height;
            }

            /* Phone (a ~1000x460 design box held upright, a 200px rail): a
               teammate card keeps its name row and HP and drops the
               where / seal / ping line, which the Party status dialog has */
            /* A phone's 240px panel: the Status button is its icon (its
               name stays in aria-label), so the state word keeps one line. */
            :host-context(.phone) .status-word {
                display: none;
            }

            /* A phone's card starts at the panel's edge and its meter is the
               bar and the number, so the bar is not a sliver between them. */
            :host-context(.phone) .card {
                padding-left: 0;
            }

            :host-context(.phone) .card-body app-dungeon-hud-meter {
                --dhud-meter-key-w: 0px;
            }

            :host-context(.phone) .peer-detail {
                display: none;
            }

            /* ...and a small one its name: the bar says the HP, and the
               number is the reading a screen reader has. */
            :host-context(.phone) .small-hp {
                display: none;
            }

            /* Visually hidden, still announced — the team letter is the part
               a screen reader needs; the glyph beside it is aria-hidden */
            .sr-only {
                position: absolute;
                width: 1px;
                height: 1px;
                padding: 0;
                margin: -1px;
                overflow: hidden;
                clip: rect(0, 0, 0, 0);
                white-space: nowrap;
                border: 0;
            }
        `,
    ],
})
export class PartySidebarComponent implements OnDestroy {
    protected readonly session = inject(PartySessionService);
    protected readonly floorSync = inject(FloorSyncService);
    protected readonly store = inject(DungeonTurnStore);
    private readonly run = inject(DungeonRunService);
    private readonly trans = inject(TranslationService);
    private readonly dialogService = inject(DialogService);
    private readonly assets = inject(AssetService);

    /**
     * Which half this instance draws (owner 2026-11-03): `rail`, the one
     * top-left status panel (what is going on, conditions, Status / Co-op),
     * or `team`, the collapsible team section above the bottom bar.
     */
    readonly part = input<'rail' | 'team'>('rail');

    /** How much of itself the panel shows, for the room it has (`party-fit.ts`; the overlay measures). */
    readonly fit = input<PartyFit>(PARTY_FITS[0]);
    protected readonly small = computed(() => this.fit().cards === 'small');
    /** The host line, the conditions and the buttons stand in the head, not after the list. */
    protected readonly headWhole = computed(() => this.fit().head === 'full');
    /** A party with somebody else in it: the round, the host line and Connection. */
    protected readonly inParty = computed(() => this.session.isActive() && this.session.peers().length > 0);
    /** A phone's card has no room for the word beside the bar and its number; the meter's name says it. */
    protected readonly hpKey = computed(() => (this.layout.phone() ? '' : this.t('dungeon.hud.hp')));
    /** Condition icons drawn on a small card; the rest are counted beside them. */
    protected readonly smallIcons = 3;

    /**
     * A team card was pressed (owner 2026-12-06: a click, a tap, or Enter /
     * Space / Ⓐ in HUD focus mode): the member's ground-menu id (an ally's
     * entity id, or `peer:` + a teammate's peer id), for the overlay to open
     * their page of the menu with.
     */
    readonly openMember = output<string>();
    /** False where nothing pays EXP (a dojo bout): no partner has a ring. */
    readonly earnsExp = input(true);

    /** An online teammate's id in the ground menu's Party pages. */
    protected peerMenuId(peerId: string): string {
        return peerMemberId(peerId);
    }

    /** The floor's weather, for the conditions row. */
    protected readonly weather = computed(() => this.store.currentWeather());

    /** The leader's conditions, for the conditions row. */
    protected readonly leaderStatuses = computed(() => this.store.playerEntity()?.statuses ?? []);

    /** "Registered" / "Unregistered", the seal's word (doc 28 §2). */
    protected sealLabel(peer: PeerPresence): string {
        return this.t(peer.vf === 1 ? REGISTERED_LABEL_KEY : UNREGISTERED_LABEL_KEY);
    }

    protected weatherIconFor(type: WeatherType): HudIconName {
        return weatherIcon(type);
    }

    protected weatherKey(type: WeatherType): string {
        return weatherNameKey(type);
    }

    /**
     * A condition chip's icon strip on the CDN: frame 0 of the badge the
     * sprite plays (doc 30 §3.1). `alt=""` and a word beside it, always.
     */
    protected statusIconUrl(type: StatusType): string {
        return this.assets.getAssetUrl(`icon/${STATUS_META[type].icon}.png`);
    }

    /**
     * One-second heartbeat for the wait countdown. A signal, not a raw
     * clock read: this app is zoneless and OnPush, so a `Date.now()` the
     * template never re-reads would freeze the countdown at whatever second
     * the round started on. Nothing else here ticks, so it is the whole
     * reason the line moves.
     */
    private readonly clockTick = signal(0);
    private readonly clockTimer = setInterval(() => this.clockTick.update(n => n + 1), 1000);

    ngOnDestroy(): void {
        clearInterval(this.clockTimer);
    }

    // ─── intent delivery (doc 39 §2.12) ───

    /**
     * The outbox has been non-empty for a whole `BALANCE.syncChipHoldMs`.
     * The hold lives here, not in the service, so FloorSync stays testable
     * without a clock; a drain clears it and the next intent starts afresh.
     */
    private readonly outboxHeld = signal(false);

    /**
     * What the sync chip says, or null to show none: "Reconnecting…" while
     * delivery has given up and waits on the host's snapshot, "Syncing…"
     * once an action has gone unacknowledged for longer than an ordinary
     * round trip. The solo branch never renders it.
     */
    protected readonly syncChip = computed((): 'syncing' | 'reconnecting' | null => {
        if (this.floorSync.intentRecovering()) return 'reconnecting';
        return this.outboxHeld() ? 'syncing' : null;
    });

    constructor() {
        effect(onCleanup => {
            if (!this.floorSync.outboxPending()) {
                this.outboxHeld.set(false);
                return;
            }
            const hold = setTimeout(() => this.outboxHeld.set(true), BALANCE.syncChipHoldMs);
            onCleanup(() => clearTimeout(hold));
        });
    }

    // ─── sparring (doc 25 §6) ───

    /** Is this floor an arena? Drives the whole sparring read below. */
    protected readonly sparring = computed(() => this.floorSync.match() !== null);

    /** What this client calls a party member: its nickname, else its species (`entityName`). */
    protected readonly nameOf = entityName;

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }

    /**
     * Where a teammate is, in the words the party status dialog and the
     * gate's setting-out strip use too (`locationLabelFor`, doc 69 §8.1):
     * "Tiny Woods B3F", "Square", a region's name.
     */
    protected locationLabel(peer: PeerPresence): string {
        return locationLabelFor(peer, (key, params) => this.t(key, params));
    }

    /**
     * In a shared run a peer is on our floor by construction, so the card
     * names where they are only when it differs (doc 69 §8.1): another
     * floor, town, a scene.
     */
    protected peerElsewhere(peer: PeerPresence): boolean {
        const inDungeon = peer.location === undefined || peer.location === 'dungeon';
        return !inDungeon || peer.floor !== this.store.floorNumber() || this.inOtherDungeon(peer);
    }

    /** Two parties of one session can be on the same floor number of two dungeons. */
    private inOtherDungeon(peer: PeerPresence): boolean {
        const here = this.session.localPresence().dungeonId;
        return !!peer.dungeonId && !!here && peer.dungeonId !== here;
    }

    /**
     * Where they are, for a small card's one line: the full card's words, less
     * the dungeon's name when it is ours ("B2F"). Null when they are here, and
     * in a match, whose cards say who is out instead.
     */
    protected smallPlace(peer: PeerPresence): string | null {
        if (this.sparring() || !this.peerElsewhere(peer)) return null;
        if (this.inOtherDungeon(peer)) return this.locationLabel(peer);
        return this.locationLabel({ ...peer, dungeonId: undefined });
    }

    /** A peer's statuses, from presence's comma-joined `st`. */
    protected peerStatuses(peer: PeerPresence): StatusType[] {
        return parsePresenceStatuses(peer.st);
    }

    /** An ally's statuses as `peerStatuses` lists a teammate's. */
    protected allyStatuses(statuses: readonly { readonly type: StatusType }[] | undefined): StatusType[] {
        return (statuses ?? []).map(status => status.type);
    }

    protected statusLabel(type: StatusType): string {
        return this.t(statusNameKey(type));
    }

    // ─── team cards (doc 69 §3 [A], ticket H5) ───

    private readonly ui = inject(UiSettingsService);
    private readonly layout = inject(PhoneLayoutService);

    /** Anyone to draw a card for: an AI ally, or a peer. */
    protected readonly hasCards = computed(
        () => this.store.allyEntities().length > 0 || (this.session.isActive() && this.session.peers().length > 0),
    );

    protected readonly cardsCollapsed = computed(
        () => this.ui.dungeonHudPrefs(this.layout.phone(), this.layout.snug()).partyCards === 'collapsed',
    );

    /** A ring only where the EXP is really known: our own partners, where EXP is paid. */
    protected ringed(ally: DungeonEntitySnapshot): boolean {
        return this.earnsExp() && ally.isRosterMember === true;
    }

    /** EXP toward the partner's next REAL level, as the leader's; null at the top level. */
    protected expOf(ally: DungeonEntitySnapshot): XpToNextLevel | null {
        return xpToNextLevel(ally.stats.level, ally.stats.xp);
    }

    protected expLabel(ally: DungeonEntitySnapshot): string {
        return expRingLabel(this.expOf(ally), (key, params) => this.t(key, params));
    }

    protected hpPercent(hp: number, max: number): number {
        return max > 0 ? clamp(Math.round((hp / max) * 100), 0, 100) : 0;
    }

    protected hpTone(hp: number, max: number): string {
        return hudMeterTone('hp', this.hpPercent(hp, max));
    }

    /** A folded card's whole reading: "Bulbasaur, 13 of 22 HP", or "…, down". */
    protected miniLabel(name: string, hp: number, max: number, down: boolean): string {
        return down
            ? this.t('dungeon.hud.team.down_aria', { name })
            : this.t('dungeon.hud.team.card_aria', { name, hp, max });
    }

    /** "Round N" — plus "Match g of n" once a best-of series is running. */
    protected matchLabel(): string {
        const round = this.t('story.dojo.match.round', { round: this.floorSync.round() + 1 });
        const match = this.floorSync.match();
        if (!match || match.ruleset.bestOf <= 1) return round;
        return `${round} · ${this.t('story.dojo.match.game', {
            game: match.game,
            total: match.ruleset.bestOf,
        })}`;
    }

    protected spectating(): boolean {
        return this.floorSync.isSpectator();
    }

    protected selfEliminated(): boolean {
        return this.floorSync.isEliminated(this.session.selfId);
    }

    /**
     * This peer's rank badge. Named, not decorative — the card says nothing
     * else about their rank, so the badge is the whole of it. The glyph is
     * passed as well as the tier because a teammate on an older build sends
     * only the glyph (see `PeerPresence.badge`).
     */
    protected rankBadge(peer: PeerPresence) {
        return rankBadgeView(peer.rankTier ?? 0, peer.badge);
    }

    /**
     * What a teammate's card calls their leader: the Mega it is on a floor
     * ("Mega Charizard X", `presenceMegaName`), else its species. The same
     * words their own screen's log used when it Mega Evolved.
     */
    protected peerSpecies(peer: PeerPresence): string {
        return presenceMegaName(peer) ?? peer.species;
    }

    /** The forme a teammate's face is drawn in: their presence `fm` on a floor (`presenceBattleForme`). */
    protected peerForme(peer: PeerPresence): string | undefined {
        return presenceBattleForme(peer);
    }

    /** The Mega or Primal suffix a teammate's leader is in on a floor (`presenceMegaForme`). */
    protected peerMega(peer: PeerPresence): string | undefined {
        return presenceMegaForme(peer);
    }

    /** Does this peer fight against us? (opponent card styling) */
    protected isOpponent(peerId: string): boolean {
        return this.sparring() && !this.floorSync.isTeammate(peerId);
    }

    /**
     * Team mark: the SHAPE is decoration, the LETTER is the label a screen
     * reader announces. Absent in co-op, so the card is untouched there.
     */
    protected teamMarkFor(peerId: string): { shape: string; label: string } | null {
        const team = this.floorSync.roundPeers().find(p => p.peerId === peerId)?.team;
        if (!this.sparring() || team === undefined) return null;
        return {
            shape: teamShape(team),
            label: this.t('story.dojo.lobby.team-label', { team: teamLetter(team) }),
        };
    }

    /** Offered to a seated fighter while their game is still live. */
    protected canForfeit(): boolean {
        const match = this.floorSync.match();
        if (!match || match.result !== undefined) return false;
        return (
            this.floorSync.seats().includes(this.session.selfId) &&
            !this.floorSync.isEliminated(this.session.selfId)
        );
    }

    /**
     * The Status panel for the leader (doc 30 §3.1) — the HUD's own way in,
     * beside the banner a player is already reading. Same shared opener the
     * dungeon Tab menu uses, fed with the same leader and the same floor
     * weather, so the two entry points cannot show two different panels.
     */
    /**
     * Is there a leader to open the Status panel for? The solo rail renders
     * its actions panel only then, so a floor still loading its leader never
     * shows an empty panel.
     */
    protected statusEntryShown(): boolean {
        return this.store.dungeonActive() && !!this.store.playerEntity();
    }

    protected openStatus(): void {
        const leader = this.store.playerEntity();
        if (!leader) return;
        openStatusPanel(
            this.dialogService,
            leader,
            this.store.currentWeather(),
            this.run.naturalRegenRule(),
            floorBagItems(this.store.exclusiveTeam(), this.run.floorBoosts(), leader.id),
        );
    }

    protected openPartyStatus(): void {
        openPartyStatus(this.dialogService);
    }

    protected connectionGlyph(state: PeerConnectionView['state']): string {
        return CONNECTION_TEXT[state].glyph;
    }

    protected pingChip(link: PeerConnectionView): string {
        return this.t(CONNECTION_CHIP_KEY[link.state], { ms: link.rttMs ?? 0 });
    }

    protected pingSentence(link: PeerConnectionView): string {
        return this.t(CONNECTION_TEXT[link.state].key, { ms: link.rttMs ?? 0 });
    }

    protected async forfeit(): Promise<void> {
        const go = await this.dialogService.confirm({
            title: this.t('story.dojo.match.forfeit'),
            body: this.t('story.dojo.match.forfeit-confirm'),
            defaultTo: 'cancel',
        });
        if (go) this.floorSync.forfeitMatch();
    }

    /** Fighting / out / watching — text, so it survives greyscale and TTS. */
    protected seatStateFor(peerId: string): string {
        if (this.floorSync.isEliminated(peerId)) {
            return this.t('story.dojo.match.fainted', { name: '' }).trim();
        }
        if (!this.floorSync.seats().includes(peerId)) {
            return this.t('story.dojo.match.spectating');
        }
        return this.t('story.dojo.lobby.ready');
    }
    protected readonly chat = inject(ChatService);

    /** Downed spectator (doc 10 §5) — the banner explains the way back. */
    protected readonly selfDown = computed(
        () => (this.store.playerEntity()?.stats.hp ?? 1) <= 0,
    );

    /** Solo combat read: any living enemy within combat range of the player. */
    protected readonly soloInCombat = computed(() => {
        const player = this.store.playerEntity();
        if (!player) return false;
        return this.store
            .entities()
            .some(
                e =>
                    !e.isPlayer &&
                    !e.isAlly &&
                    e.stats.hp > 0 &&
                    Math.max(
                        Math.abs(e.position.x - player.position.x),
                        Math.abs(e.position.y - player.position.y),
                    ) <= DANGER_RANGE_TILES,
            );
    });

    private readonly roundByPeer = computed(() => {
        const map = new Map<
            string,
            {
                spent: number;
                allowance: number;
                lastAction: string | null;
                inDanger: boolean;
                engaged: boolean;
                downed: boolean;
            }
        >();
        for (const p of this.floorSync.roundPeers()) map.set(p.peerId, p);
        return map;
    });

    /**
     * Combat-range indicator (2026-07-14): computed from SHARED reducer
     * state, so every client shows identical chips — if a ⚔ differs between
     * two screens, the sims have diverged and the next hash check resyncs.
     */
    protected inDanger(peerId: string): boolean {
        return this.roundByPeer().get(peerId)?.inDanger === true;
    }

    protected selfInDanger(): boolean {
        return this.inDanger(this.session.selfId);
    }

    /**
     * Is this teammate lying down on our floor (doc 10 §5)?
     *
     * The HOST-ordered answer (off the round-status signal, so the row
     * re-renders when it changes) — never the peer's sampled HP, or the chip
     * would flicker on for a beat whenever presence ran ahead of the faint
     * the host actually ordered. Sparring rows are excluded: `seatStateFor`
     * already says "is out" in words on the line below, and two ways of
     * saying it is one too many.
     */
    protected isDown(peerId: string): boolean {
        return !this.sparring() && this.roundByPeer().get(peerId)?.downed === true;
    }

    /** Is anyone gating the round? (false = free-roam exploring) */
    protected anyEngaged(): boolean {
        return this.floorSync.roundPeers().some(p => p.engaged);
    }

    /** Names of ENGAGED players the round is still waiting on. */
    protected waitingLabel(): string {
        const names = this.laggardNames();
        return names.length > 0 ? names.join(', ') : this.t('story.party.teammates');
    }

    /**
     * Other players the round is gated on — `engaged` already excludes the
     * people who have LEFT it (downed, or parked on the stairs), so this is
     * the list in the shared reducer's own words rather than a second opinion.
     */
    private laggardNames(): string[] {
        const names: string[] = [];
        for (const p of this.floorSync.roundPeers()) {
            if (!p.engaged || p.spent >= p.allowance) continue;
            if (p.peerId === this.session.selfId) continue;
            const peer = this.session.peers().find(x => x.peerId === p.peerId);
            names.push(peer?.name ?? this.t('story.party.teammate'));
        }
        return names;
    }

    /**
     * The banner's second line in a fight: whose move it is. Its own line
     * (no leading dash) so it can be cut short without touching the round.
     */
    protected turnStatus(): string {
        const mine = this.floorSync.myTurn();
        if (this.sparring()) {
            if (this.spectating()) return this.t('story.dojo.match.spectating');
            if (this.selfEliminated()) return this.t('story.dojo.match.you-down');
            return mine
                ? this.t('story.dojo.match.your-move')
                : this.t('story.dojo.match.waiting', { names: this.waitingLabel() });
        }
        return mine
            ? this.t('story.party.your-move')
            : this.t('story.party.waiting', { names: this.waitingLabel() });
    }

    /**
     * What the clock slot shows, or null to hold it empty. Either "Waiting
     * for <names> · <n>s" once WE have nothing left to do (the moment a
     * stalled round is indistinguishable from a broken one), or "Your move ·
     * <n>s" — the text twin of the clock over OUR sprite (owner report
     * 2026-09-30).
     *
     * Both wait out the clock's grace (`visibleTurnClocks`), like the
     * sprite's bubble: until 2026-10-05 the waiting line came up the instant
     * we acted, so every ordinary free-roam step blinked it on and off. The
     * seconds are the soonest of the co-op turn clocks
     * (`FloorSyncService.turnClocks`, `BALANCE.coopTurnTimeoutMs` a turn):
     * every client builds them from the same ordered events, so the number
     * agrees on both screens without anyone publishing it. No clock (one
     * player standing, or solo) means an empty slot.
     *
     * `id` names the clock for the announcer — whose, and which deadline.
     */
    protected readonly clockLine = computed(
        (): {
            id: string;
            kind: 'wait' | 'yours';
            names: string;
            seconds: number;
        } | null => {
            if (!this.floorSync.isSyncing()) return null;
            // Read the tick so the countdown re-renders (zoneless: nothing
            // else here moves between rounds)
            this.clockTick();
            const clocks = this.floorSync.turnClocks();
            const views = visibleTurnClocks(clocks, Date.now());
            const selfId = this.session.selfId;
            if (this.floorSync.myTurn()) {
                const mine = views.find(view => view.peerId === selfId);
                if (!mine) return null;
                return {
                    id: `yours@${clocks.get(selfId)}`,
                    kind: 'yours',
                    names: '',
                    seconds: mine.seconds,
                };
            }
            const names = this.laggardNames();
            const soonest = views.find(view => view.peerId !== selfId);
            if (names.length === 0 || !soonest) return null;
            const label = names.join(', ');
            return {
                id: `wait:${label}@${clocks.get(soonest.peerId)}`,
                kind: 'wait',
                names: label,
                seconds: soonest.seconds,
            };
        },
        { equal: (a, b) => a === b || (!!a && !!b && a.id === b.id && a.seconds === b.seconds) },
    );

    private readonly announcer = new TurnClockAnnouncer();

    /**
     * What the live region says about the clock: struck when the clock
     * appears and again at the final warning, and held word for word in
     * between — the visible slot ticks once a second and is aria-hidden, so
     * a screen reader is told twice per clock, not twenty times.
     */
    protected readonly clockCue = computed(
        () => {
            const line = this.clockLine();
            const cue = this.announcer.update(line?.id ?? null, line?.seconds ?? 0);
            return line && cue ? { kind: line.kind, names: line.names, seconds: cue.seconds } : null;
        },
        {
            equal: (a, b) =>
                a === b ||
                (!!a && !!b && a.kind === b.kind && a.names === b.names && a.seconds === b.seconds),
        },
    );

    /** Per-peer round status chip — only players the round is gated on. */
    protected roundChipFor(
        peerId: string,
    ): { label: string; done: boolean } | null {
        const status = this.roundByPeer().get(peerId);
        if (!status || !status.engaged) return null;
        const done = status.spent >= status.allowance;
        const progress = status.allowance > 1 ? ` ${status.spent}/${status.allowance}` : '';
        if (!done) return { label: `…${progress}`, done: false };
        return {
            label: `✓ ${status.lastAction ?? this.t('story.party.done')}${progress}`,
            done: true,
        };
    }
}
