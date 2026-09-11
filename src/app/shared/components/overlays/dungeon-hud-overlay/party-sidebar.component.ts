import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { PartySessionService } from '../../../../core/services/party/party-session.service';
import { FloorSyncService } from '../../../../core/services/party/floor-sync.service';
import { ChatService } from '../../../../core/services/chat/chat.service';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system';
import { DANGER_RANGE_TILES } from '../../../lib/multiplayer/floor-state';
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
        <aside class="sidebar" aria-label="Party members">
            @if (floorSync.isSyncing()) {
            <div class="turn-banner" role="status" [class.mine]="floorSync.myTurn()" [class.roam]="!anyEngaged()">
                @if (selfDown()) {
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
            @for (peer of session.peers(); track peer.peerId) {
            <div class="peer">
                <div class="peer-name">
                    {{ peer.badge }} {{ peer.name }}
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
                    <span class="peer-where">
                        {{ peer.species }} ·
                        {{ peer.location === 'hub' ? 'Square' : peer.location === 'plot' ? 'West Road' : 'B' + peer.floor + 'F' }}
                        @if (peer.inCutscene) { · 🎬 in a scene }
                    </span>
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
        `,
    ],
})
export class PartySidebarComponent {
    protected readonly session = inject(PartySessionService);
    protected readonly floorSync = inject(FloorSyncService);
    protected readonly store = inject(DungeonTurnStore);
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
