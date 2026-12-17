import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { PartySessionService } from '../../../services/party-session.service';
import { buildDiagnosticsView, type DiagnosticsView } from './party-diagnostics-view';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

type RefreshStatus = 'loading' | 'ready' | 'refreshing' | 'refreshed' | 'failed';

/**
 * Party Status's diagnostics view: what this device saw while opening the
 * party connection, reachable with nobody connected and after a join failed
 * or ended (the event log keeps the last attempt).
 *
 * It reads once when opened and again only when the player presses Refresh.
 * Nothing here updates on its own, and the only live region is the line
 * saying how a refresh went — a transport changing state never speaks.
 *
 * Nothing here copies (#6942): the same attempts reach us through Report a
 * bug, which attaches them itself. The room identifier is shown in a
 * labeled read-only field, because it contains the private party code, and
 * no report carries it.
 */
@Component({
    imports: [LibGameButtonDirective],
    selector: 'app-party-diagnostics-panel',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <section class="diagnostics" aria-labelledby="party-diagnostics-heading">
            <h3 id="party-diagnostics-heading" class="diag-heading">{{ t('story.party.status.diag.heading') }}</h3>
            <p class="intro">{{ t('story.party.status.diag.intro') }}</p>
            <div class="diag-controls">
                <button
                    type="button"
                    libGameBtn variant="secondary" class="refresh-diagnostics"
                    [disabled]="busy()"
                    (click)="refresh()">
                    {{ t(busy() ? 'story.party.status.diag.refreshing' : 'story.party.status.diag.refresh') }}
                </button>
            </div>
            @if (statusText(); as text) {
            <p class="diag-status" [attr.role]="status() === 'failed' ? 'alert' : 'status'">{{ text }}</p>
            }
            @if (view(); as v) {
            <p class="snapshot" [attr.data-snapshot]="v.current ? 'current' : 'historical'">{{ t(v.snapshotKey) }}</p>
            <p class="measured">{{ t('story.party.status.diag.measured-at', { value: v.measuredAt }) }}</p>
            <div class="room">
                @if (v.roomId) {
                <label for="party-diagnostics-room">{{ t('story.party.status.diag.room-label') }}</label>
                <input
                    id="party-diagnostics-room"
                    class="room-id"
                    type="text"
                    readonly
                    spellcheck="false"
                    autocomplete="off"
                    aria-describedby="party-diagnostics-room-note"
                    [value]="v.roomId" />
                <p id="party-diagnostics-room-note" class="note">{{ t('story.party.status.diag.room-note') }}</p>
                } @else {
                <p class="room-none">{{ t('story.party.status.diag.room-none') }}</p>
                }
            </div>

            <h4 class="group-heading">{{ t('story.party.status.diag.members-heading') }}</h4>
            @if (v.members.length > 0) {
            <ul class="connections members-now">
                @for (member of v.members; track $index) {
                <li class="connection">
                    <span class="connection-label">{{ member.label }}</span>
                    @for (line of member.lines; track $index) {
                    <span class="connection-line">{{ line }}</span>
                    }
                </li>
                }
            </ul>
            } @else {
            <p class="none members-none">{{ t('story.party.status.diag.members-none') }}</p>
            }

            @for (attempt of v.attempts; track attempt.ordinal) {
            <section class="attempt" [attr.data-state]="attempt.current ? 'current' : 'ended'">
                <h4 class="attempt-heading">{{ attempt.heading }}</h4>
                <ul class="facts">
                    @for (fact of attempt.facts; track $index) {
                    <li>{{ fact }}</li>
                    }
                </ul>
                @for (group of attempt.groups; track group.role) {
                <h5 class="group-heading">{{ t(group.headingKey) }}</h5>
                @if (group.connections.length > 0) {
                <ul class="connections" [attr.data-role]="group.role">
                    @for (connection of group.connections; track $index) {
                    <li class="connection">
                        <span class="connection-label">{{ connection.label }}</span>
                        @for (line of connection.lines; track $index) {
                        <span class="connection-line">{{ line }}</span>
                        }
                    </li>
                    }
                </ul>
                } @else {
                <p class="none" [attr.data-role]="group.role">{{ t('story.party.status.diag.none') }}</p>
                }
                }
            </section>
            }
            }
        </section>
    `,
    styles: [
        `
            /* Screen space, inside Party Status's pane: real px and the
               pane's explicit line-height. */
            .diagnostics {
                display: flex;
                flex-direction: column;
                gap: 6px;
                font-size: max(var(--ui-text-floor, 0px), 11px);
            }

            .diag-heading,
            .attempt-heading {
                margin: 0;
                font-size: 13px;
                font-weight: normal;
                color: var(--pmd-gold-bright);
            }

            .group-heading {
                margin: 4px 0 0;
                font-size: 12px;
                font-weight: normal;
            }

            .intro,
            .snapshot,
            .measured,
            .note,
            .none,
            .room-none,
            .diag-status {
                margin: 0;
            }

            .intro,
            .note {
                opacity: 0.8;
            }

            .snapshot {
                font-size: 12px;
            }

            .diag-controls {
                display: flex;
                flex-wrap: wrap;
                gap: 8px;
            }

            .room {
                display: flex;
                flex-direction: column;
                gap: 4px;
            }

            .room-id {
                box-sizing: border-box;
                width: 100%;
                color: inherit;
                background: rgba(0, 0, 0, 0.45);
                border: 1px solid rgba(255, 255, 255, 0.5);
                font: inherit;
                line-height: 1.35;
                /* Clears the dialogs' one inset focus ring (styles.scss). */
                padding: 6px 8px;
            }

            .attempt {
                display: flex;
                flex-direction: column;
                gap: 3px;
                border: 1px solid rgba(255, 255, 255, 0.25);
                border-radius: 4px;
                padding: 6px 8px;
            }

            /* The words "in progress" carry the state; the solid edge repeats it. */
            .attempt[data-state='ended'] {
                border-style: dashed;
            }

            .facts,
            .connections {
                list-style: none;
                margin: 0;
                padding: 0;
                display: flex;
                flex-direction: column;
                gap: 3px;
            }

            .connection {
                display: flex;
                flex-direction: column;
                background: rgba(255, 255, 255, 0.06);
                border-radius: 3px;
                padding: 3px 6px;
            }

            .connection-label {
                color: var(--pmd-gold-bright);
            }
        `,
    ],
})
export class PartyDiagnosticsPanelComponent {
    private readonly trans = inject(TranslationService);
    private readonly session = inject(PartySessionService);
    protected readonly view = signal<DiagnosticsView | null>(null);
    protected readonly status = signal<RefreshStatus>('loading');
    protected readonly busy = computed(() => this.status() === 'loading' || this.status() === 'refreshing');
    /** A refresh answered after a newer one started is dropped. */
    private request = 0;

    protected readonly statusText = computed(() => {
        switch (this.status()) {
            case 'loading':
            case 'refreshing':
                return this.t('story.party.status.diag.status-refreshing');
            case 'refreshed':
                return this.t('story.party.status.diag.status-refreshed');
            case 'failed': {
                const previous = this.view();
                return previous
                    ? this.t('story.party.status.diag.status-failed', { value: previous.measuredAt })
                    : this.t('story.party.status.diag.status-failed-empty');
            }
            default:
                return null;
        }
    });

    constructor() {
        // Opening the view is the player's request for a first reading.
        void this.collect('loading');
    }

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }

    protected refresh(): Promise<void> {
        if (this.busy()) return Promise.resolve();
        return this.collect('refreshing');
    }

    private async collect(kind: 'loading' | 'refreshing'): Promise<void> {
        const request = ++this.request;
        this.status.set(kind);
        try {
            const diagnostics = await this.session.connectionDiagnostics();
            if (request !== this.request) return;
            const members = this.session.peers().map(({ peerId, name, species }) => ({ peerId, name, species }));
            this.view.set(buildDiagnosticsView(diagnostics, members, (key, params) => this.t(key, params)));
            this.status.set(kind === 'loading' ? 'ready' : 'refreshed');
        } catch {
            if (request === this.request) this.status.set('failed');
        }
    }
}
