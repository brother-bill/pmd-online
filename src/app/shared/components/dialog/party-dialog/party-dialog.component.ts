import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { TranslationService } from '@singularity/ngx-utils';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import {
    PartySessionService,
    type PeerPresence,
} from '../../../../core/services/party/party-session.service';
import { DojoSessionService } from '../../../../core/services/party/dojo-session.service';
import { normalizeShareCode } from '../../../../core/services/party/share-code';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdTabStripComponent } from '../pmd-tab-strip/pmd-tab-strip.component';
import { SparLobbyComponent } from '../spar-lobby/spar-lobby.component';
import { RankBadgeComponent } from '../../rank-badge/rank-badge.component';
import { rankBadgeView } from '../../../config/rank.config';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { openPartyStatus } from '../party-status-dialog/party-status-dialog.component';
import { ZosmaRowComponent } from '../zosma-row/zosma-row.component';
import { openWorldRoster } from '../world-roster/world-roster-dialog.component';

/**
 * "Play together" (doc 10 §2 session lifecycle): create a party (share the
 * code) or join with a friend's code. 2–4 players; entering a dungeon then
 * shares the run seed so everyone walks identical floors.
 *
 * The Spar tab (doc 25 §6) hangs off the same party: sparring needs exactly
 * the peers this dialog already gathered, so the seat list is the party
 * roster with seats on it.
 *
 * The Zosma row (doc 50 §7.3) sits above the party section and leaves it
 * exactly as it was: the world and a party are two rooms held at once, so a
 * player can be in either or both. With no world configured it renders
 * nothing.
 */
@Component({
    selector: 'app-party-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        PmdDialogFrameComponent,
        PmdTabStripComponent,
        SparLobbyComponent,
        RankBadgeComponent,
        ZosmaRowComponent,
    ],
    template: `
        <app-pmd-dialog-frame label="Play together">
            <div class="content">
            <h2 class="title">Play Together</h2>

            <app-pmd-tab-strip
                #strip="pmdTabStrip"
                [tabs]="tabs"
                [selected]="tab()"
                (selectedChange)="tab.set($event)"
                ariaLabel="Play together sections" />

            @if (tab() === 'spar') {
            <div
                role="tabpanel"
                [id]="strip.panelId('spar')"
                [attr.aria-labelledby]="strip.tabId('spar')">
                <app-spar-lobby />
            </div>
            } @else {
            <div
                role="tabpanel"
                [id]="strip.panelId('party')"
                [attr.aria-labelledby]="strip.tabId('party')">
            <app-zosma-row (rosterRequested)="openRoster()" />
            @if (session.unavailable()) {
            <p class="notice">Multiplayer is unavailable right now — the game is fully playable solo.</p>
            } @if (session.isActive()) {
            <p class="code-row">
                Party code: <strong class="code">{{ session.shareCode() }}</strong>
            </p>
            <p class="hint">Share it with up to {{ session.maxPlayers - 1 }} friends, then enter any dungeon through the gate.</p>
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
            <!-- HP, conditions and measured ping for everyone listed above -->
            <button type="button" class="pmd-button" (click)="openStatus()">
                {{ trans.instant('story.party.status.open') }}
            </button>
            <button type="button" class="pmd-button" (click)="leave()">Leave party</button>
            } @else {
            <button type="button" class="pmd-button" (click)="create()">Create a party</button>
            @if (session.connectionAttemptsRecorded() > 0) {
            <!-- After a join that failed or ended, the attempt is still on
                 record; Party Status opens straight onto it. -->
            <button type="button" class="pmd-button diagnostics" (click)="openDiagnostics()">
                {{ trans.instant('story.party.status.diag.open') }}
            </button>
            }
            <div class="join-row">
                <label>
                    <span class="join-label">Join with code</span>
                    <!-- No maxlength: a pasted " QK7PW3 " or "QK7-PW3" is
                         longer than six, and truncating it before
                         normalizeShareCode repairs it rejects a good code. -->
                    <input
                        class="code-input"
                        [value]="joinCode()"
                        (input)="joinCode.set(asInput($event).value)"
                        (keydown.enter)="join()"
                        autocapitalize="characters"
                        aria-label="Party code" />
                </label>
                <button type="button" class="pmd-button" (click)="join()">Join</button>
            </div>
            } @if (session.refusedFull(); as code) {
            <!-- The session has already left: this replaces the join notice
                 rather than contradicting it. -->
            <p class="notice" role="alert">{{ fullNotice(code) }}</p>
            } @else if (joinNotice(); as text) {
            <!-- One element whose words follow the session: it says
                 "waiting" until a teammate's link is live, then "connected"
                 once — a single announcement, not one per transport step. -->
            <p class="notice join-notice" role="status">{{ text }}</p>
            } @else if (notice()) {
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

            /* Hidden (no world configured) renders nothing, and takes no room. */
            app-zosma-row:not(:empty) {
                display: block;
                margin-bottom: 8px;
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
                border-color: var(--pmd-info);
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
                color: var(--pmd-info);
            }
        `,
    ],
})
export class PartyDialogComponent {
    private readonly inputDevice = inject(InputDeviceService);
    protected readonly trans = inject(TranslationService);
    private readonly dialogService = inject(DialogService);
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

    /** `story.party.full` — the party we joined was already at the cap. */
    protected fullNotice(code: string): string {
        return this.trans.instant('story.party.full', { code, max: this.session.maxPlayers });
    }

    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    protected readonly session = inject(PartySessionService);
    private readonly dojo = inject(DojoSessionService);

    protected readonly joinCode = signal('');
    protected readonly notice = signal('');
    /** The code `joinParty` opened a room for; the notice below reads the session for the rest. */
    protected readonly joinedCode = signal<string | null>(null);
    /**
     * `joinParty` resolving true means the ROOM opened, not that anybody is
     * in it — a Trystero room nobody else is in opens just the same. Whether
     * a teammate connected is the session's live-link state.
     */
    protected readonly joinNotice = computed(() => {
        const code = this.joinedCode();
        if (code === null || this.session.shareCode() !== code) return null;
        return String(
            this.trans.instant(
                this.session.hasLivePeers() ? 'story.party.join.connected' : 'story.party.join.waiting',
                { code },
            ),
        );
    });
    protected readonly tab = signal<'party' | 'spar'>('party');
    protected readonly tabs = [
        { key: 'party' as const, label: 'Party' },
        { key: 'spar' as const, label: 'Spar' },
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

    protected async create(): Promise<void> {
        this.joinedCode.set(null);
        const code = await this.session.createParty();
        this.notice.set(code ? `Party created! Code: ${code}` : 'Could not reach the signaling network.');
    }

    protected async join(): Promise<void> {
        const code = normalizeShareCode(this.joinCode());
        if (!code) {
            this.notice.set('Codes are 6 letters/numbers, e.g. QK7PW3.');
            return;
        }
        this.joinedCode.set(null);
        const joined = await this.session.joinParty(code);
        this.joinedCode.set(joined ? code : null);
        this.notice.set(joined ? '' : 'Could not reach the signaling network.');
    }

    protected openStatus(): void {
        openPartyStatus(this.dialogService);
    }

    protected openDiagnostics(): void {
        openPartyStatus(this.dialogService, { view: 'diagnostics' });
    }

    protected openRoster(): void {
        openWorldRoster(this.dialogService);
    }

    protected async leave(): Promise<void> {
        this.joinedCode.set(null);
        await this.session.leaveParty();
        this.notice.set('Left the party.');
    }
}
