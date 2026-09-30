import {
    ChangeDetectionStrategy,
    Component,
    computed,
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
import { visibleTurnClocks } from '../../../lib/multiplayer/turn-clock';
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
    imports: [NgTemplateOutlet, RegisteredSealComponent, RankBadgeComponent],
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
            <ng-container [ngTemplateOutlet]="statusEntry" />
        </aside>
        } @else if (session.isActive() && session.peers().length > 0) {
        <aside
            class="sidebar"
            [attr.aria-label]="
                t(sparring() ? 'story.party.sidebar.match' : 'story.party.sidebar.members')
            ">
            @if (floorSync.isSyncing()) {
            <div class="turn-banner" role="status" [class.mine]="floorSync.myTurn()" [class.roam]="!anyEngaged()">
                @if (sparring()) {
                <!-- Arena banner (doc 25 §6): round, game, and whose move -->
                <span class="round-no">{{ matchLabel() }}</span>
                @if (spectating()) {
                — {{ t('story.dojo.match.spectating') }}
                } @else if (selfEliminated()) {
                — {{ t('story.dojo.match.you-down') }}
                } @else {
                {{
                    floorSync.myTurn()
                        ? '— ' + t('story.dojo.match.your-move')
                        : '— ' + t('story.dojo.match.waiting', { names: waitingLabel() })
                }}
                }
                } @else if (selfDown()) {
                {{ t('story.party.down') }}
                } @else if (!anyEngaged()) {
                {{ t('story.party.exploring') }}
                } @else {
                <span class="round-no">{{
                    t('story.party.round', { round: floorSync.round() + 1 })
                }}</span>
                {{
                    floorSync.myTurn()
                        ? '— ' + t('story.party.your-move')
                        : '— ' + t('story.party.waiting', { names: waitingLabel() })
                }}
                }
                @if (selfInDanger()) {
                <span
                    class="danger-chip"
                    role="img"
                    [attr.aria-label]="t('story.party.enemy-near-label')"
                    >{{ t('story.party.enemy-near') }}</span
                >
                }
            </div>
            }
            @if (waitingOn(); as wait) {
            <!-- Who the round is actually gated on, and how long that can
                 still last (doc 10 §3). The banner above says "waiting for
                 …" in passing; this line is the answer to "am I stuck?" —
                 named players, and the AFK backstop counting down. A peer
                 parked on the stairs is never on it: they left the round,
                 so nothing is waiting for them. -->
            <div class="wait-line" role="status" aria-live="polite">
                {{ t('story.party.waiting-on', { names: wait.names, seconds: wait.seconds }) }}
            </div>
            } @else if (ownClock(); as clock) {
            <!-- Our own turn clock, in words: the sprite's countdown is
                 visual, and this is what a screen reader hears instead. -->
            <div class="wait-line" role="status" aria-live="polite">
                {{ t('story.party.your-clock', { seconds: clock.seconds }) }}
            </div>
            }
            @if (floorSync.hostId() === session.selfId) {
            <!-- The rail lists teammates only, so when WE referee the floor
                 this is the one place it can say so -->
            <div class="host-self">
                <span aria-hidden="true">👑</span> {{ t('story.party.you-host') }}
            </div>
            }
            <!-- Readouts first, then the rail's buttons -->
            <ng-container [ngTemplateOutlet]="statusEntry" />
            <!-- Everyone's HP, conditions and measured ping in one place.
                 The ground menu has the same entry for keyboard and pad. -->
            <button type="button" class="pmd-button status-btn" (click)="openPartyStatus()">
                {{ t('story.party.status.open') }}
            </button>
            @if (canForfeit()) {
            <!-- Bowing out is never blocked (doc 25 §6) and it is the one
                 way to end a match nobody has to wait for -->
            <button type="button" class="pmd-button forfeit" (click)="forfeit()">
                {{ t('story.dojo.match.forfeit') }}
            </button>
            }
            @for (peer of session.peers(); track peer.peerId) {
            <div class="peer" [class.opponent]="isOpponent(peer.peerId)">
                <div class="peer-name">
                    @if (teamMarkFor(peer.peerId); as mark) {
                    <!-- Sides read as SHAPE + LETTER; colour carries nothing -->
                    <span class="team-mark" aria-hidden="true">{{ mark.shape }}</span>
                    <span class="sr-only">{{ mark.label }}. </span>
                    }
                    <app-rank-badge [rank]="rankBadge(peer)" />
                    {{ peer.name }}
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
                         hash, so it survives the peer's next page load -->
                    <button
                        type="button"
                        class="mute-btn"
                        [class.active]="chat.isMuted(peer.name)"
                        (click)="chat.toggleMute(peer.name)"
                        [attr.aria-pressed]="chat.isMuted(peer.name)"
                        [attr.aria-label]="t('story.party.mute', { name: peer.name })">
                        {{ chat.isMuted(peer.name) ? '🔇' : '🔈' }}
                    </button>
                    }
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
                </div>
                <div class="peer-detail">
                    @if (sparring()) {
                    {{ peer.species }} · {{ seatStateFor(peer.peerId) }}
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
                <div
                    class="hp-bar"
                    role="img"
                    [attr.aria-label]="t('story.party.hp', { hp: peer.hp, max: peer.maxHp })">
                    <div
                        class="hp-fill"
                        [class.low]="peer.maxHp > 0 && peer.hp / peer.maxHp <= 0.25"
                        [style.width.%]="peer.maxHp > 0 ? (peer.hp / peer.maxHp) * 100 : 0"></div>
                </div>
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
        -->
        <ng-template #statusEntry>
            @if (store.dungeonActive() && store.playerEntity()) {
            <button type="button" class="pmd-button status-btn" (click)="openStatus()">
                {{ t('story.status.open') }}
            </button>
            }
        </ng-template>
    `,
    styles: [
        `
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

            .turn-banner {
                background: var(--hud-panel-bg);
                border: 2px solid var(--pmd-info);
                border-radius: 4px;
                padding: 5px 8px;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                color: var(--pmd-info);
                font-size: calc(11px * var(--ui-font-scale, 1));
                text-align: center;
            }

            .turn-banner.mine {
                border-color: var(--pmd-gold-bright);
                color: var(--pmd-gold-bright);
            }

            .turn-banner.roam {
                border-color: #81c784;
                color: var(--pmd-ok);
            }

            .round-no {
                font-weight: bold;
            }

            /* Reads as a note under the banner, not a second banner */
            .wait-line {
                background: var(--hud-panel-bg);
                border: var(--hud-panel-border);
                border-radius: 4px;
                padding: 4px 8px;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                color: var(--pmd-gold-bright);
                font-size: calc(10px * var(--ui-font-scale, 1));
                text-align: center;
            }

            .round-chip {
                float: right;
                font-size: calc(9px * var(--ui-font-scale, 1));
                color: var(--pmd-gold-bright);
                opacity: 0.9;
            }

            .round-chip.done {
                color: #4caf50;
            }

            .danger-chip {
                float: right;
                margin-left: 4px;
                font-size: calc(9px * var(--ui-font-scale, 1));
                color: #ff8a65;
            }

            /* Down beats "enemy near": the same corner, and the one the row
               shows when both are true (the chip is the more urgent fact,
               and a body has no combat range of its own). */
            .down-chip {
                float: right;
                margin-left: 4px;
                font-size: calc(9px * var(--ui-font-scale, 1));
                font-weight: bold;
                color: #ff8a80;
            }

            .peer {
                background: var(--hud-panel-bg);
                border: var(--hud-panel-border);
                border-radius: 4px;
                padding: 6px 8px;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                color: white;
                font-size: calc(11px * var(--ui-font-scale, 1));
            }

            .mute-btn {
                pointer-events: auto;
                background: transparent;
                border: none;
                padding: 0 2px;
                cursor: pointer;
                font-size: calc(11px * var(--ui-font-scale, 1));
                opacity: 0.55;
            }

            .mute-btn.active {
                opacity: 1;
            }

            .peer-detail {
                font-size: calc(10px * var(--ui-font-scale, 1));
                margin: 2px 0 4px;
            }

            /* Only the flavor half of the line is muted: the seal is
               credential state and stays at full contrast. (Opacity is
               inherited compositing — a child cannot undo a parent's, hence
               the muting living on the text span instead of the row.) */
            .peer-where {
                opacity: 0.7;
            }

            .peer-detail .seal {
                margin-left: 4px;
            }

            .ping-chip {
                float: right;
                margin-left: 4px;
                font-size: calc(9px * var(--ui-font-scale, 1));
                opacity: 0.85;
            }

            /* The chip already says "poor"; the warn colour only repeats it */
            .ping-chip[data-state='poor'] {
                color: var(--pmd-warn);
                opacity: 1;
            }

            .host-chip {
                margin-left: 3px;
                font-size: calc(10px * var(--ui-font-scale, 1));
            }

            .host-self {
                background: var(--hud-panel-bg);
                border: var(--hud-panel-border);
                border-radius: 4px;
                padding: 3px 8px;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                color: var(--pmd-gold-bright);
                font-size: calc(10px * var(--ui-font-scale, 1));
                text-align: center;
            }

            .hp-bar {
                height: 6px;
                background: rgba(255, 255, 255, 0.15);
                border-radius: 2px;
                overflow: hidden;
            }

            .hp-fill {
                height: 100%;
                background: #4caf50;
                transition: width 0.3s ease;
            }

            .hp-fill.low {
                background: #f44336;
            }

            /* Sparring: the opponent's card is marked by a dashed edge as
               well as its team glyph — a second non-colour cue, so the two
               sides stay apart in greyscale (WCAG 2.2 AA) */
            .peer.opponent {
                border-style: dashed;
            }

            .team-mark {
                font-size: calc(12px * var(--ui-font-scale, 1));
                margin-right: 2px;
            }

            .team-text {
                opacity: 0.75;
                font-size: calc(9px * var(--ui-font-scale, 1));
                margin-left: 3px;
            }

            /* Visually hidden, still announced — the team letter is the part
               a screen reader needs; the glyph beside it is aria-hidden */
            /* The rail is pointer-events:none so it never eats clicks
               meant for the world — the one interactive control re-enables
               them for itself */
            .forfeit {
                pointer-events: auto;
                font-size: calc(10px * var(--ui-font-scale, 1));
            }

            /* Same escape from the rail's pointer-events: none as .forfeit —
               the two controls on this rail both have to be clickable, and
               nothing else on it may eat a click meant for the world. */
            .status-btn {
                pointer-events: auto;
                font-size: calc(10px * var(--ui-font-scale, 1));
            }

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
     * "Waiting for <name> · <n>s", or null when we are not waiting on anyone.
     *
     * Shown only once WE have nothing left to do (`!myTurn`) — that is the
     * moment a stalled round is indistinguishable from a broken one, and it
     * is what this line exists to answer. The seconds are the soonest of the
     * named players' co-op turn clocks (`FloorSyncService.turnClocks`, 15s a
     * turn): every client builds them from the same ordered events, so the
     * number agrees on both screens without anyone publishing it. No clock
     * (one player standing) means no line: the banner already names them.
     */
    protected waitingOn(): { names: string; seconds: number } | null {
        if (!this.floorSync.isSyncing() || this.floorSync.myTurn()) return null;
        const names = this.laggardNames();
        if (names.length === 0) return null;
        // Read the tick so the countdown re-renders (zoneless: nothing else
        // in this component moves between rounds)
        this.clockTick();
        const now = Date.now();
        const deadlines = [...this.floorSync.turnClocks()]
            .filter(([peerId]) => peerId !== this.session.selfId)
            .map(([, at]) => at);
        if (deadlines.length === 0) return null;
        return {
            names: names.join(', '),
            seconds: Math.max(0, Math.ceil((Math.min(...deadlines) - now) / 1000)),
        };
    }

    /**
     * "Your move · <n>s left" — the text twin of the clock over OUR sprite
     * (owner report 2026-09-30), on the same grace, so a screen reader hears
     * that the turn is about to be skipped when a sighted player would see
     * it. Null in solo, before the grace, and once we have acted.
     */
    protected ownClock(): { seconds: number } | null {
        if (!this.floorSync.isSyncing() || !this.floorSync.myTurn()) return null;
        this.clockTick();
        const mine = visibleTurnClocks(this.floorSync.turnClocks(), Date.now()).find(
            view => view.peerId === this.session.selfId,
        );
        // An object, not the number: 0s left is still a line to read
        return mine ? { seconds: mine.seconds } : null;
    }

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
