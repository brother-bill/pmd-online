import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { PartySessionService } from '../../../../core/services/party/party-session.service';
import { FloorSyncService } from '../../../../core/services/party/floor-sync.service';
import { ChatService } from '../../../../core/services/chat/chat.service';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system';
import { DANGER_RANGE_TILES } from '../../../lib/multiplayer/floor-state';
import { teamLetter, teamShape } from '../../../lib/multiplayer/dojo-ruleset';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { RegisteredSealComponent } from '../../registered-seal/registered-seal.component';

/**
 * Party presence sidebar (doc 10 §2): teammates' name, rank badge, species,
 * floor, and HP while a multiplayer session is active — plus the round
 * lockstep HUD (doc 10 §3): round number, whether we can still act, and
 * each player's committed action this round.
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
 */
@Component({
    selector: 'app-party-sidebar',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [RegisteredSealComponent],
    template: `
        @if ((!session.isActive() || session.peers().length === 0) && store.dungeonActive()) {
        <!-- Solo (or party-of-one): same combat/exploring read, local engine -->
        <aside class="sidebar" aria-label="Combat status">
            <div class="turn-banner" role="status" [class.roam]="!soloInCombat()">
                @if (soloInCombat()) {
                ⚔ in combat
                } @else {
                🚶 exploring — move freely
                }
            </div>
        </aside>
        } @else if (session.isActive() && session.peers().length > 0) {
        <aside class="sidebar" [attr.aria-label]="sparring() ? 'Sparring match' : 'Party members'">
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
                💀 Down — a Reviver Seed or the next floor revives you
                } @else if (!anyEngaged()) {
                🚶 exploring — move freely
                } @else {
                <span class="round-no">Round {{ floorSync.round() + 1 }}</span>
                {{ floorSync.myTurn() ? '— your move!' : '— waiting for ' + waitingLabel() + '…' }}
                }
                @if (selfInDanger()) {
                <span class="danger-chip" role="img" aria-label="Enemy in combat range">⚔ enemy near</span>
                }
            </div>
            }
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
                    {{ peer.badge }} {{ peer.name }}
                    @if (teamMarkFor(peer.peerId); as mark) {
                    <span class="team-text" aria-hidden="true">{{ mark.label }}</span>
                    }
                    @if (chat.chatEnabled) {
                    <!-- One-tap chat mute (doc 23 §6) — stored by team-name
                         hash, so it survives the peer's next page load -->
                    <button
                        type="button"
                        class="mute-btn"
                        [class.active]="chat.isMuted(peer.name)"
                        (click)="chat.toggleMute(peer.name)"
                        [attr.aria-pressed]="chat.isMuted(peer.name)"
                        [attr.aria-label]="'Mute ' + peer.name + ' in chat'">
                        {{ chat.isMuted(peer.name) ? '🔇' : '🔈' }}
                    </button>
                    }
                    @if (inDanger(peer.peerId)) {
                    <span class="danger-chip" role="img" aria-label="Enemy in combat range">⚔</span>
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
                        {{ peer.species }} ·
                        {{ peer.location === 'hub' ? 'Square' : peer.location === 'plot' ? 'West Road' : 'B' + peer.floor + 'F' }}
                        @if (peer.inCutscene) { · 🎬 in a scene }
                    </span>
                    }
                    <!-- Guild seal (doc 28 §2): glyph AND word, both states -->
                    <app-registered-seal class="seal" [registered]="peer.vf === 1" />
                </div>
                <div class="hp-bar" role="img" [attr.aria-label]="peer.hp + ' of ' + peer.maxHp + ' HP'">
                    <div
                        class="hp-fill"
                        [class.low]="peer.maxHp > 0 && peer.hp / peer.maxHp <= 0.25"
                        [style.width.%]="peer.maxHp > 0 ? (peer.hp / peer.maxHp) * 100 : 0"></div>
                </div>
            </div>
            }
        </aside>
        }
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
                border: 2px solid #80d8ff;
                border-radius: 4px;
                padding: 5px 8px;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                color: #80d8ff;
                font-size: calc(11px * var(--ui-font-scale, 1));
                text-align: center;
            }

            .turn-banner.mine {
                border-color: var(--pmd-gold-bright);
                color: var(--pmd-gold-bright);
            }

            .turn-banner.roam {
                border-color: #81c784;
                color: #a5d6a7;
            }

            .round-no {
                font-weight: bold;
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
export class PartySidebarComponent {
    protected readonly session = inject(PartySessionService);
    protected readonly floorSync = inject(FloorSyncService);
    protected readonly store = inject(DungeonTurnStore);
    private readonly trans = inject(TranslationService);
    private readonly dialogService = inject(DialogService);

    // ─── sparring (doc 25 §6) ───

    /** Is this floor an arena? Drives the whole sparring read below. */
    protected readonly sparring = computed(() => this.floorSync.match() !== null);

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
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

    protected async forfeit(): Promise<void> {
        const go = await this.dialogService.confirm({
            title: this.t('story.dojo.match.forfeit'),
            body: this.t('story.dojo.match.forfeit-confirm'),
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

    /** Is anyone gating the round? (false = free-roam exploring) */
    protected anyEngaged(): boolean {
        return this.floorSync.roundPeers().some(p => p.engaged);
    }

    /** Names of ENGAGED players the round is still waiting on. */
    protected waitingLabel(): string {
        const names: string[] = [];
        for (const p of this.floorSync.roundPeers()) {
            if (!p.engaged || p.spent >= p.allowance) continue;
            if (p.peerId === this.session.selfId) continue;
            const peer = this.session.peers().find(x => x.peerId === p.peerId);
            names.push(peer?.name ?? 'teammate');
        }
        return names.length > 0 ? names.join(', ') : 'teammates';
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
        return { label: `✓ ${status.lastAction ?? 'done'}${progress}`, done: true };
    }
}
