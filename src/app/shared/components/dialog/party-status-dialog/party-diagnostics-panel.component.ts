import { ChangeDetectionStrategy, Component, computed, inject, signal, viewChild } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { PartySessionService } from '../../../../core/services/party/party-session.service';
import { formatAttemptExport } from '../../../lib/multiplayer/issue-report';
import { buildDiagnosticsView, type DiagnosticsView } from './party-diagnostics-view';
import { LibCopyDirective, LibGameButtonDirective } from '@singularity/ngx-ui';

type RefreshStatus = 'loading' | 'ready' | 'refreshing' | 'refreshed' | 'failed';

/**
 * Party Status's diagnostics view: what this device saw while opening the
 * party connection, reachable with nobody connected and after a join failed
 * or ended (the event log keeps the last attempt).
 *
 * It reads once when opened and again only when the player presses Refresh.
 * Nothing here updates on its own, and the only live region is the line
 * saying how a refresh went — a transport changing state never speaks. Copy
 * (`libCopy`) announces its own outcome and shows it in a plain line.
 *
 * The room identifier is shown in a labelled read-only field, because it
 * contains the private party code; the copy is the exported attempts alone
 * (`formatAttemptExport`), the same text a report attaches, so the code
 * never leaves through either.
 */
@Component({
    imports: [LibCopyDirective, LibGameButtonDirective],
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
                <button
                    type="button"
                    libGameBtn variant="secondary" class="copy-diagnostics"
                    [disabled]="!view()"
                    [libCopy]="exportText()"
                    [libCopyMessage]="t('story.party.status.diag.copied')"
                    [libCopyFailedMessage]="t('story.party.status.diag.copy-fallback')"
                    #copy="libCopy"
                    (copyFailed)="manualCopy.set(true)">
                    {{ t('story.party.status.diag.copy') }}
                </button>
            </div>
            @if (statusText(); as text) {
            <p class="diag-status" [attr.role]="status() === 'failed' ? 'alert' : 'status'">{{ text }}</p>
            }
            <!-- Not a live region: libCopy has already announced it. -->
            @if (copy.message(); as copyMessage) {
            <p class="diag-status copy-status">{{ copyMessage }}</p>
            }
            @if (manualCopy() && exportText()) {
            <div class="fallback">
                <label for="party-diagnostics-text">{{ t('story.party.status.diag.copy-label') }}</label>
                <textarea
                    #diagnosticsField
                    id="party-diagnostics-text"
                    rows="8"
                    readonly
                    spellcheck="false"
                    [value]="exportText()"></textarea>
                <button type="button" libGameBtn variant="secondary" class="select-diagnostics" (click)="diagnosticsField.select()">
                    {{ t('story.party.status.diag.select') }}
                </button>
            </div>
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

            .room,
            .fallback {
                display: flex;
                flex-direction: column;
                gap: 4px;
            }

            .room-id,
            .fallback textarea {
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

            .fallback textarea {
                max-height: calc(26vh * var(--ui-dialog-zoom-inv));
                min-height: 120px;
                resize: vertical;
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
    /** What Copy puts on the clipboard: the exported attempts, never the room. */
    protected readonly exportText = computed(() => {
        const view = this.view();
        return view ? formatAttemptExport(view.exported) : '';
    });
    /** The clipboard refused: show the same text in a box to select from. */
    protected readonly manualCopy = signal(false);
    /** Optional: the first reading can land before the panel has rendered. */
    private readonly copier = viewChild(LibCopyDirective);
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
            // A copy taken from the previous snapshot no longer describes this one.
            this.copier()?.reset();
            this.manualCopy.set(false);
            this.status.set(kind === 'loading' ? 'ready' : 'refreshed');
        } catch {
            if (request === this.request) this.status.set('failed');
        }
    }
}
