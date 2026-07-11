import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { PartySessionService } from '../../../../core/services/party/party-session.service';
import { FloorSyncService } from '../../../../core/services/party/floor-sync.service';

/**
 * Party presence sidebar (doc 10 §2): teammates' name, rank badge, species,
 * floor, and HP while a multiplayer session is active.
 */
@Component({
    selector: 'app-party-sidebar',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (session.isActive() && session.peers().length > 0) {
        <aside class="sidebar" aria-label="Party members">
            @if (floorSync.lockedRoom() !== null) {
            <div class="turn-banner" role="status" [class.mine]="floorSync.myTurn()">
                {{ floorSync.myTurn() ? 'Your turn!' : 'Waiting for ' + actorLabel() + '…' }}
            </div>
            }
            @for (peer of session.peers(); track peer.peerId) {
            <div class="peer">
                <div class="peer-name">{{ peer.badge }} {{ peer.name }}</div>
                <div class="peer-detail">
                    {{ peer.species }} ·
                    {{ peer.location === 'hub' ? 'Square' : 'B' + peer.floor + 'F' }}
                    @if (peer.inCutscene) { · 🎬 in a scene }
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

            .sidebar {
                position: absolute;
                top: 16px;
                right: 16px;
                width: 170px;
                display: flex;
                flex-direction: column;
                gap: 6px;
            }

            .turn-banner {
                background: rgba(0, 0, 0, 0.85);
                border: 2px solid #80d8ff;
                border-radius: 4px;
                padding: 5px 8px;
                font-family: 'Pokemon-MD', sans-serif;
                color: #80d8ff;
                font-size: calc(11px * var(--ui-font-scale, 1));
                text-align: center;
            }

            .turn-banner.mine {
                border-color: #ffd54f;
                color: #ffd54f;
            }

            .peer {
                background: rgba(0, 0, 0, 0.75);
                border: 2px solid rgba(255, 255, 255, 0.3);
                border-radius: 4px;
                padding: 6px 8px;
                font-family: 'Pokemon-MD', sans-serif;
                color: white;
                font-size: calc(11px * var(--ui-font-scale, 1));
            }

            .peer-detail {
                opacity: 0.7;
                font-size: calc(10px * var(--ui-font-scale, 1));
                margin: 2px 0 4px;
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

    protected actorLabel(): string {
        const actorId = this.floorSync.currentTurnActor();
        const peer = this.session.peers().find(p => p.peerId === actorId);
        return peer?.name ?? 'teammate';
    }
}
