import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { PartySessionService } from '../../../../core/services/party/party-session.service';
import { normalizeShareCode } from '../../../../core/services/party/share-code';

/**
 * "Play together" (doc 10 §2 session lifecycle): create a party (share the
 * code) or join with a friend's code. 2–4 players; entering a dungeon then
 * shares the run seed so everyone walks identical floors.
 */
@Component({
    selector: 'app-party-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="panel" role="dialog" aria-label="Play together">
            <h2 class="title">Play Together</h2>

            @if (session.unavailable()) {
            <p class="notice">Multiplayer is unavailable right now — the game is fully playable solo.</p>
            } @if (session.isActive()) {
            <p class="code-row">
                Party code: <strong class="code">{{ session.shareCode() }}</strong>
            </p>
            <p class="hint">Share it with 1–3 friends, then enter any dungeon through the gate.</p>
            <ul class="peer-list">
                <li class="peer self">You</li>
                @for (peer of session.peers(); track peer.peerId) {
                <li class="peer">{{ peer.badge }} {{ peer.name }} ({{ peer.species }})</li>
                } @empty {
                <li class="peer waiting">Waiting for teammates…</li>
                }
            </ul>
            <button type="button" class="action" (click)="leave()">Leave party</button>
            } @else {
            <button type="button" class="action" (click)="create()">Create a party</button>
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
                <button type="button" class="action" (click)="join()">Join</button>
            </div>
            } @if (notice()) {
            <p class="notice" role="status">{{ notice() }}</p>
            }
            <button type="button" class="action close" (click)="dialogRef.close()">Close</button>
        </div>
    `,
    styles: [
        `
            .panel {
                width: 380px;
                background: rgba(16, 24, 48, 0.97);
                border: 3px solid #f8f8f8;
                border-radius: 8px;
                padding: 14px;
                font-family: 'Pokemon-MD', sans-serif;
                color: white;
                display: flex;
                flex-direction: column;
                gap: 8px;
            }

            .title {
                margin: 0;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .code-row {
                margin: 0;
                font-size: calc(14px * var(--ui-font-scale, 1));
            }

            .code {
                color: #ffd54f;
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
                padding: 5px 8px;
                width: 120px;
            }

            .action {
                background: rgba(255, 255, 255, 0.12);
                border: 1px solid rgba(255, 255, 255, 0.35);
                border-radius: 4px;
                color: inherit;
                font: inherit;
                padding: 6px 14px;
                cursor: pointer;
            }

            .action:hover {
                background: rgba(255, 255, 255, 0.25);
            }

            .action.close {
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
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    protected readonly session = inject(PartySessionService);

    protected readonly joinCode = signal('');
    protected readonly notice = signal('');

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
