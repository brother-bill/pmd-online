import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { TranslationService } from '@singularity/ngx-utils';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import {
    PartySessionService,
    type PeerPresence,
} from '../../../../core/services/party/party-session.service';
import { DojoSessionService } from '../../../../core/services/party/dojo-session.service';
import { normalizeShareCode } from '../../../../core/services/party/share-code';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { SparLobbyComponent } from '../spar-lobby/spar-lobby.component';
import { RankBadgeComponent } from '../../rank-badge/rank-badge.component';
import { rankBadgeView } from '../../../config/rank.config';

/**
 * "Play together" (doc 10 §2 session lifecycle): create a party (share the
 * code) or join with a friend's code. 2–4 players; entering a dungeon then
 * shares the run seed so everyone walks identical floors.
 *
 * The Spar tab (doc 25 §6) hangs off the same party: sparring needs exactly
 * the peers this dialog already gathered, so the seat list is the party
 * roster with seats on it.
 */
@Component({
    selector: 'app-party-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent, SparLobbyComponent, RankBadgeComponent],
    template: `
        <app-pmd-dialog-frame label="Play together">
            <div class="content">
            <h2 class="title">Play Together</h2>

            <div class="tabs" role="tablist" aria-label="Play together sections">
                @for (item of tabs; track item.id) {
                <button
                    type="button"
                    class="pmd-button tab"
                    role="tab"
                    [class.active]="tab() === item.id"
                    [attr.aria-selected]="tab() === item.id"
                    [attr.tabindex]="tab() === item.id ? 0 : -1"
                    [attr.id]="'party-tab-' + item.id"
                    [attr.aria-controls]="'party-panel-' + item.id"
                    (click)="tab.set(item.id)">
                    <!-- Selected state is a marker + aria-selected, never colour alone -->
                    <span aria-hidden="true">{{ tab() === item.id ? '▸ ' : '' }}</span>{{ item.label }}
                </button>
                }
            </div>

            @if (tab() === 'spar') {
            <div role="tabpanel" id="party-panel-spar" aria-labelledby="party-tab-spar">
                <app-spar-lobby />
            </div>
            } @else {
            <div role="tabpanel" id="party-panel-party" aria-labelledby="party-tab-party">
            @if (session.unavailable()) {
            <p class="notice">Multiplayer is unavailable right now — the game is fully playable solo.</p>
            } @if (session.isActive()) {
            <p class="code-row">
                Party code: <strong class="code">{{ session.shareCode() }}</strong>
            </p>
            <p class="hint">Share it with 1–3 friends, then enter any dungeon through the gate.</p>
            <!-- The 2026-09-12 playtest found chat by not finding it. This is
                 the screen a player is already on when they want to talk to
                 the people they just invited, so it is where the shortcut
                 goes; the widget's own hint row is the other copy. -->
            <p class="hint">{{ chatHint() }}</p>
            <ul class="peer-list">
                <li class="peer self">You</li>
                @for (peer of session.peers(); track peer.peerId) {
                <li class="peer">
                    <app-rank-badge [rank]="rankBadge(peer)" />
                    {{ peer.name }} ({{ peer.species }})
                </li>
                } @empty {
                <li class="peer waiting">Waiting for teammates…</li>
                }
            </ul>
            <button type="button" class="pmd-button" (click)="leave()">Leave party</button>
            } @else {
            <button type="button" class="pmd-button" (click)="create()">Create a party</button>
            <div class="join-row">
                <label>
                    <span class="join-label">Join with code</span>
                    <input
                        class="code-input"
                        [value]="joinCode()"
                        (input)="joinCode.set(asInput($event).value)"
                        (keydown.enter)="join()"
                        maxlength="6"
                        autocapitalize="characters"
                        aria-label="Party code" />
                </label>
                <button type="button" class="pmd-button" (click)="join()">Join</button>
            </div>
            } @if (notice()) {
            <p class="notice" role="status">{{ notice() }}</p>
            }
            </div>
            }
            </div>
            <button type="button" class="pmd-button close" pmdDialogFooter (click)="dialogRef.close()">
                Close
            </button>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 380px;
            }

            .content {
                display: flex;
                flex-direction: column;
                gap: 8px;
            }

            .title {
                margin: 0;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .tabs {
                display: flex;
                gap: 4px;
            }

            .tab {
                flex: 1;
                font-size: calc(12px * var(--ui-font-scale, 1));
                opacity: 0.7;
            }

            /* Selected reads as a marker glyph + weight + aria-selected —
               the border/opacity shift is reinforcement, never the signal */
            .tab.active {
                opacity: 1;
                font-weight: bold;
                border-color: var(--pmd-gold-bright);
            }

            .code-row {
                margin: 0;
                font-size: calc(14px * var(--ui-font-scale, 1));
            }

            .code {
                color: var(--pmd-gold-bright);
                letter-spacing: 3px;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .hint {
                margin: 0;
                font-size: calc(11px * var(--ui-font-scale, 1));
                opacity: 0.7;
            }

            .peer-list {
                list-style: none;
                margin: 0;
                padding: 0;
            }

            .peer {
                display: flex;
                align-items: center;
                gap: 4px;
                background: rgba(255, 255, 255, 0.07);
                border: 1px solid rgba(255, 255, 255, 0.2);
                border-radius: 4px;
                padding: 5px 8px;
                margin-bottom: 4px;
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .peer.self {
                border-color: #80d8ff;
            }

            .peer.waiting {
                opacity: 0.6;
            }

            .join-row {
                display: flex;
                gap: 6px;
                align-items: flex-end;
            }

            .join-label {
                display: block;
                font-size: calc(11px * var(--ui-font-scale, 1));
                opacity: 0.7;
                margin-bottom: 2px;
            }

            .code-input {
                background: rgba(255, 255, 255, 0.1);
                border: 1px solid rgba(255, 255, 255, 0.4);
                border-radius: 4px;
                color: white;
                font: inherit;
                letter-spacing: 3px;
                text-transform: uppercase;
                padding: 6px 8px;
                width: 120px;
            }

            .close {
                margin-top: 8px;
                align-self: flex-end;
            }

            .notice {
                margin: 0;
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: #80d8ff;
            }
        `,
    ],
})
export class PartyDialogComponent {
    private readonly inputDevice = inject(InputDeviceService);
    private readonly trans = inject(TranslationService);
    /**
     * The peer's rank badge — named, since the row says nothing else about
     * their rank. Older peers send the glyph without a tier; see
     * `PeerPresence.badge`.
     */
    protected rankBadge(peer: PeerPresence) {
        return rankBadgeView(peer.rankTier ?? 0, peer.badge);
    }

    protected chatHint(): string {
        return this.trans.instant(this.inputDevice.isTouch() ? 'story.chat.hintTouch' : 'story.chat.hint', {
            key: this.inputDevice.choose('Y', 'SELECT'),
        });
    }

    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    protected readonly session = inject(PartySessionService);
    private readonly dojo = inject(DojoSessionService);

    protected readonly joinCode = signal('');
    protected readonly notice = signal('');
    protected readonly tab = signal<'party' | 'spar'>('party');
    protected readonly tabs = [
        { id: 'party' as const, label: 'Party' },
        { id: 'spar' as const, label: 'Spar' },
    ];

    constructor() {
        // The lobby channels have to be live before the tab is opened —
        // a peer can toggle ready (or open a match) while we are still on
        // the Party tab, and that must not be missed
        this.dojo.listen();
        void this.dojo.refreshTickets();
    }

    protected asInput(event: Event): HTMLInputElement {
        return event.target as HTMLInputElement;
    }

    protected create(): void {
        const code = this.session.createParty();
        this.notice.set(code ? `Party created! Code: ${code}` : 'Could not reach the signaling network.');
    }

    protected join(): void {
        const code = normalizeShareCode(this.joinCode());
        if (!code) {
            this.notice.set('Codes are 6 letters/numbers, e.g. QK7PW3.');
            return;
        }
        const joined = this.session.joinParty(code);
        this.notice.set(joined ? `Joined party ${code}!` : 'Could not reach the signaling network.');
    }

    protected leave(): void {
        this.session.leaveParty();
        this.notice.set('Left the party.');
    }
}
