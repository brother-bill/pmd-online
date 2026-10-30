import {
    ChangeDetectionStrategy,
    Component,
    computed,
    effect,
    inject,
    signal,
    type OnDestroy,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { TranslationService } from '@singularity/ngx-utils';
import {
    PartySessionService,
    type PeerConnectionView,
    type PeerPresence,
} from '../../../../core/services/party/party-session.service';
import { FloorSyncService } from '../../../../core/services/party/floor-sync.service';
import { ChatService } from '../../../../core/services/chat/chat.service';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system';
import { DANGER_RANGE_TILES } from '../../../lib/multiplayer/floor-state';
import { TurnClockAnnouncer, visibleTurnClocks } from '../../../lib/multiplayer/turn-clock';
import { teamLetter, teamShape } from '../../../lib/multiplayer/dojo-ruleset';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { openStatusPanel } from '../../dialog/status-panel-dialog/status-panel-dialog.component';
import {
    CONNECTION_CHIP_KEY,
    CONNECTION_TEXT,
    openPartyStatus,
} from '../../dialog/party-status-dialog/party-status-dialog.component';
import { RegisteredSealComponent } from '../../registered-seal/registered-seal.component';
import { RankBadgeComponent } from '../../rank-badge/rank-badge.component';
import { rankBadgeView } from '../../../config/rank.config';
import { locationKeyFor } from '../../../config/scene-registry';
import { BufferedActionIndicatorComponent } from './buffered-action-indicator.component';
import { DungeonHudMeterComponent } from './leader-panel/hud-meter.component';
import { BALANCE } from '../../../config/balance.config';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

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
    imports: [
        LibGameButtonDirective,
        NgTemplateOutlet,
        RegisteredSealComponent,
        RankBadgeComponent,
        BufferedActionIndicatorComponent,
        DungeonHudMeterComponent,
    ],
    template: `
        @if ((!session.isActive() || session.peers().length === 0) && store.dungeonActive()) {
        <!-- Solo (or party-of-one): same combat/exploring read, local engine -->
        <aside class="sidebar" [attr.aria-label]="t('story.party.sidebar.solo')">
            <div class="turn-banner" role="status" [class.roam]="!soloInCombat()">
                @if (soloInCombat()) {
                {{ t('story.party.in-combat') }}
                } @else {
                {{ t('story.party.exploring') }}
                }
            </div>
            <!-- A menu pick waiting for the next prompt (co-op ticket
                 2026-10-06): solo buffers too, while a turn plays out -->
            <app-buffered-action />
            @if (statusEntryShown()) {
            <div class="rail-actions">
                <ng-container [ngTemplateOutlet]="statusEntry" />
            </div>
            }
        </aside>
        } @else if (session.isActive() && session.peers().length > 0) {
        <aside
            class="sidebar"
            [attr.aria-label]="
                t(sparring() ? 'story.party.sidebar.match' : 'story.party.sidebar.members')
            ">
            @if (floorSync.isSyncing()) {
            <!-- Nothing in the rail may move when the turn changes hands
                 (owner report 2026-10-05: "lots of shifting UI"). In a
                 fight the banner is two lines that never wrap — the round,
                 then whose move — with a long name list cut short (the
                 whole of it is still in the DOM for a screen reader), and
                 it is never shorter than those two lines while exploring.
                 Only the "down" sentence may run longer: it is the way
                 back, so it is never cut. -->
            <div class="turn-banner" role="status" [class.mine]="floorSync.myTurn()" [class.roam]="!anyEngaged()">
                @if (sparring() || (!selfDown() && anyEngaged())) {
                <span class="banner-line">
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
                        >{{ t('story.party.enemy-near') }}</span
                    >
                    }
                </span>
                <span class="banner-line">{{ turnStatus() }}</span>
                } @else {
                <span class="banner-text">
                    {{ selfDown() ? t('story.party.down') : t('story.party.exploring') }}
                    @if (selfInDanger()) {
                    <span
                        class="danger-chip"
                        role="img"
                        [attr.aria-label]="t('story.party.enemy-near-label')"
                        >{{ t('story.party.enemy-near') }}</span
                    >
                    }
                </span>
                }
                <!-- Our actions are not acknowledged yet (doc 39 §2.12). It
                     sits ON the banner's top edge, so it never truncates
                     the round line or moves the rail; it reports and never
                     gates the turn or a control. -->
                @if (syncChip(); as chip) {
                <span
                    class="sync-chip"
                    [class.reconnecting]="chip === 'reconnecting'"
                    role="status"
                    aria-live="polite"
                    [attr.aria-label]="t('story.party.syncing-label')"
                    ><span aria-hidden="true">{{ chip === 'reconnecting' ? '⚠' : '↻' }}</span>
                    {{ t(chip === 'reconnecting' ? 'story.party.reconnecting' : 'story.party.syncing') }}</span
                >
                }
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
            <app-buffered-action />
            }
            @if (floorSync.hostId() === session.selfId) {
            <!-- The rail lists teammates only, so when WE referee the floor
                 this is the one place it can say so -->
            <div class="host-self">
                <span aria-hidden="true">👑</span> {{ t('story.party.you-host') }}
            </div>
            }
            <!-- Readouts first, then the rail's buttons, on one panel -->
            <div class="rail-actions">
                <ng-container [ngTemplateOutlet]="statusEntry" />
                <!-- Everyone's HP, conditions and measured ping in one place.
                     The ground menu has the same entry for keyboard and pad. -->
                <button type="button" libGameBtn variant="secondary" class="status-btn" (click)="openPartyStatus()">
                    {{ t('story.party.status.open') }}
                </button>
                @if (canForfeit()) {
                <!-- Bowing out is never blocked (doc 25 §6) and it is the one
                     way to end a match nobody has to wait for -->
                <button type="button" libGameBtn variant="secondary" class="forfeit" (click)="forfeit()">
                    {{ t('story.dojo.match.forfeit') }}
                </button>
                }
            </div>
            @for (peer of session.peers(); track peer.peerId) {
            <div class="peer" [class.opponent]="isOpponent(peer.peerId)">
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
                    <span class="peer-label">{{ peer.name }}</span>
                    @if (peer.peerId === floorSync.hostId()) {
                    <!-- The floor host (doc 51 §5): a crown for the eye, the
                         word for a screen reader. Never in town — hostId is
                         null off a floor, and the town has no host. -->
                    <span
                        class="host-chip"
                        role="img"
                        [attr.aria-label]="t('story.party.floor-host-label')"
                        >👑</span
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
                        (click)="chat.toggleMute(peer.name)"
                        [attr.aria-pressed]="chat.isMuted(peer.name)"
                        [attr.aria-label]="t('story.party.mute', { name: peer.name })">
                        <span aria-hidden="true">{{ chat.isMuted(peer.name) ? '🔇' : '🔈' }}</span>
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
                        >⚔</span
                    >
                    }
                    @if (roundChipFor(peer.peerId); as chip) {
                    <span class="round-chip" [class.done]="chip.done">{{ chip.label }}</span>
                    }
                    </span>
                </div>
                <div class="peer-detail">
                    @if (sparring()) {
                    <span class="peer-where">{{ peer.species }} · {{ seatStateFor(peer.peerId) }}</span>
                    } @else {
                    <span class="peer-where">
                        {{ peer.species }} · {{ locationLabel(peer) }}
                        @if (peer.inCutscene) { · {{ t('story.party.in-scene') }} }
                    </span>
                    }
                    <!-- Guild seal (doc 28 §2): glyph AND word, both states -->
                    <app-registered-seal class="seal" [registered]="peer.vf === 1" />
                    <!-- Measured round trip, compact. The short form is for
                         the eye; a screen reader gets the whole sentence,
                         so "measuring" can never be heard as 0 ms. -->
                    @let link = session.connectionFor(peer.peerId);
                    <span class="ping-chip" [attr.data-state]="link.state">
                        <span aria-hidden="true">{{ connectionGlyph(link.state) }} {{ pingChip(link) }}</span>
                        <span class="sr-only">{{ pingSentence(link) }}</span>
                    </span>
                </div>
                <!-- The meter an AI ally's pill and the leader's strip use
                     (#3114): the number beside the bar, never on its fill,
                     and a low bar cut into segments as well as turned red -->
                <app-dungeon-hud-meter
                    class="peer-hp"
                    [key]="t('dungeon.hud.hp')"
                    [value]="peer.hp"
                    [max]="peer.maxHp"
                    [label]="t('story.party.hp', { hp: peer.hp, max: peer.maxHp })" />
            </div>
            }
        </aside>
        }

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
            <button type="button" libGameBtn variant="secondary" class="status-btn" (click)="openStatus()">
                {{ t('story.status.open') }}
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

            /* Flows inside the HUD's right rail (dungeon-hud-overlay) so the
               job tracker stacks naturally beneath it */
            .sidebar {
                display: flex;
                flex-direction: column;
                gap: 6px;
            }

            /* The frame's colour is the state as well as the words: info for
               a fight, gold for our move, ok for exploring. A panel of the
               family otherwise, the frame recoloured. */
            .turn-banner {
                @include chrome.panel-frame;
                border-color: var(--pmd-info);
                padding: 5px 8px;
                color: var(--pmd-info);
                font-size: calc(11px * var(--ui-font-scale, 1));
                text-align: center;
                /* Two lines tall whatever it says, so a fight starting or
                   ending never resizes it (the wait slot below holds still
                   for the same reason). Explicit line-height: the box is
                   sized in lines, and the emoji in these strings come from
                   the fallback face, whose normal line is taller. The
                   min-height is the CONTENT's, so the panel's border-box is
                   put back to content-box. */
                display: flex;
                flex-direction: column;
                justify-content: center;
                box-sizing: content-box;
                line-height: 1.3;
                min-height: calc(2 * 1.3 * 11px * var(--ui-font-scale, 1));
                /* The sync chip's anchor */
                position: relative;
            }

            /* One line, never wrapped: a long list of names is cut short
               for the eye rather than pushing the rail down */
            .banner-line {
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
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
                border-color: var(--pmd-gold-bright);
                color: var(--pmd-gold-bright);
            }

            .turn-banner.roam {
                border-color: var(--pmd-ok);
                color: var(--pmd-ok);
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
                @include chrome.panel-frame;
                padding: 4px 8px;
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

            /* A teammate: the AI ally's pill (dungeon-status-panel), with
               the rail's extras. Name row, where they are, then the same
               HP meter the ally has. */
            .peer {
                @include chrome.panel-frame;
                display: flex;
                flex-direction: column;
                gap: 4px;
                padding: 6px 10px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: chrome.$line-height;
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
                color: var(--dhud-hp-low);
            }

            /* The rail is pointer-events: none so it never eats a click meant
               for the world; the mute toggle re-enables them for itself. A
               ghost button: no frame until it is pressed, when ngx-ui's
               selected state paints its fill and border. Tight padding, so
               the name row stays one line of text tall. */
            .mute-btn {
                pointer-events: auto;
                flex: none;
                padding: 1px 4px;
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1;
            }

            /* Two rows: where they are with the ping beside it, then the
               seal. The seal's word and the ping's fixed width do not share
               one row of a 260px rail (three wrapped fragments, #3114 pass
               2), and the ping beside the where keeps the card two rows. A
               long place wraps in its own column rather than being cut. */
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

            .peer-detail .seal {
                grid-row: 2;
                grid-column: 1 / -1;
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
                @include chrome.panel-frame;
                padding: 3px 8px;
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
                @include chrome.panel-frame;
                padding: 4px;
                display: flex;
                flex-wrap: wrap;
                gap: 4px;
            }

            /* The rail is pointer-events: none so it never eats clicks meant
               for the world; each of its buttons re-enables them for itself.
               The game font is set, not inherited: a button does not inherit
               font-family, so it fell back to the browser's serif. */
            .status-btn {
                pointer-events: auto;
                flex: 1 1 auto;
                padding-inline: 8px;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: chrome.$line-height;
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
            :host-context(.phone) .peer {
                padding: 4px 10px 6px;
                gap: 4px;
            }

            :host-context(.phone) .peer-detail {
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
    private readonly trans = inject(TranslationService);
    private readonly dialogService = inject(DialogService);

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

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }

    /**
     * Where a teammate is: the Square, the West Road, a district, or a dungeon
     * floor. Every named place comes from the scene registry (doc 32 §6) —
     * this used to be a switch that a new map had to be added to by hand, and
     * a missing branch showed a teammate standing in the square as "B0F".
     * The floor is the one label with a parameter, so it stays the fallback.
     */
    protected locationLabel(peer: PeerPresence): string {
        const key = locationKeyFor(peer.location);
        if (key) return this.t(key);
        return this.t('story.party.location.floor', { floor: peer.floor });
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
        openStatusPanel(this.dialogService, leader, this.store.currentWeather());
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
