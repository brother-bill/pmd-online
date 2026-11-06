import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import type { SaveConflict } from '../../../../core/services/sync/sync.service';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { rankForRp } from '../../../lib/dungeon/progression/rank-engine';

/** Which of the two saves the player chose to carry on with. */
export type SaveConflictChoice = 'server' | 'local';

/** One save, reduced to the handful of facts that identify it on sight. */
interface SaveSummary {
    teamName: string;
    lastPlayed: string;
    team: string;
    money: string;
    rank: string;
    progress: string;
}

/** The comparison's rows, in reading order: who, when, how far along. */
const FACT_ROWS: readonly { label: string; key: keyof SaveSummary }[] = [
    { label: 'Team', key: 'teamName' },
    { label: 'Last played', key: 'lastPlayed' },
    { label: 'Rank', key: 'rank' },
    { label: 'Progress', key: 'progress' },
    { label: 'Members', key: 'team' },
    { label: 'Poké', key: 'money' },
];

/** Date and minute, no seconds: a phone column has room for one short line. */
export function formatLastPlayed(iso: string): string {
    return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function summarise(blob: PmdSaveBlob, savedAt: string): SaveSummary {
    const party = blob.roster.filter(entry => entry.partySlot >= 0).length;
    const bank = blob.profile.bankMoney ?? 0;
    return {
        teamName: blob.profile.teamName,
        lastPlayed: formatLastPlayed(savedAt),
        team: `${party} in the party, ${blob.roster.length} recruited`,
        money: bank > 0 ? `${blob.profile.money} on hand, ${bank} banked` : `${blob.profile.money}`,
        rank: `${rankForRp(blob.profile.rankPoints).name}, ${blob.profile.rankPoints} points`,
        progress: `${blob.progress.clearedIds.length} dungeons cleared`,
    };
}

/**
 * The restore-or-keep choice, with both saves laid out side by side.
 *
 * Deliberately not a bare yes/no. "Keep this device's save" on a stale
 * device destroys the good save on purpose, and "use the cloud save"
 * discards an evening's play the same way — players get this wrong in BOTH
 * directions when all they are told is that the two disagree. Team name,
 * party size, money, rank and dungeons cleared are what makes one of the
 * two recognisable as "the one I was playing", and the dates alone are not:
 * a device that has been off for a week and a device used an hour ago both
 * read as plausible.
 *
 * One table, a column per save, a row per fact, each button under the
 * column it picks. Owner, 2026-11-06, on an iPhone: two bordered cards, one
 * above the other, made the dialog scroll, and comparing a fact meant
 * scrolling between the two copies of it. Side by side, the two answers to
 * "how far along was I" sit on one line at every width, and the whole
 * choice fits a 360x640 portrait screen without a scrollbar.
 *
 * There is no cancel. This is an `alertdialog` opened with `disableClose`,
 * because the alternative to answering is a session in which no checkpoint
 * can push (see `SyncService.pushSnapshot`) — a silent half-state is worse
 * than a question. Both answers are non-destructive on the server: the
 * overwritten blob lands in the server's recovery history (#458).
 */
@Component({
    selector: 'app-save-conflict-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame label="Two saves to choose between">
            <h2 class="title">Which save do you want?</h2>
            <p class="body">
                Your cloud save and this device's save have gone their separate ways. Pick the
                one to carry on with: it becomes your cloud save, and the other is kept as a
                backup you can ask about.
            </p>

            <table class="compare">
                <colgroup>
                    <col class="label-col" />
                    <col />
                    <col />
                </colgroup>
                <thead>
                    <tr>
                        <td></td>
                        <th scope="col" class="heading">Cloud save</th>
                        <th scope="col" class="heading">This device</th>
                    </tr>
                </thead>
                <tbody>
                    @for (row of rows; track row.key) {
                        <tr>
                            <th scope="row">{{ row.label }}</th>
                            <td>{{ server()[row.key] }}</td>
                            <td>{{ local()[row.key] }}</td>
                        </tr>
                    }
                </tbody>
            </table>

            <div class="choices">
                <button
                    type="button"
                    libGameBtn variant="secondary" class="action"
                    (click)="dialogRef.close('server')">
                    Use the cloud save
                </button>
                <button
                    type="button"
                    libGameBtn variant="secondary" class="action"
                    (click)="dialogRef.close('local')">
                    Keep this device's save
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 560px;
            }

            /* A touch-only screen gets the slim bar, should the choice ever
               overflow (a short landscape phone, a big text size). Owner,
               2026-11-06: on an iPhone the regular bar read as a third of
               the screen. A finger drags the content, not the bar, so only
               the drawn width changes; the bar keeps its 24 CSS px hit area
               and its focus stop. The frame's scroll shell reads this token
               from its nearest ancestor, which is this element. Interim:
               #3747 moves this rule into pmd-scroll-shell for every dialog,
               and deletes this one. */
            @media (hover: none) and (pointer: coarse) {
                app-pmd-dialog-frame {
                    --lib-game-scrollbar-size: var(--lib-game-scrollbar-size-thin, 6px);
                }
            }

            .title {
                margin: 0 0 6px;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .body {
                margin: 0 0 8px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.35;
            }

            /* A real table, so a screen reader reads each value with its row
               and its column ("Rank, Cloud save, Silver, 350 points"). Fixed
               layout, so the two save columns are always the same width and
               a long team name wraps inside its own column instead of
               squeezing the other save's. */
            .compare {
                width: 100%;
                table-layout: fixed;
                border-collapse: collapse;
                font-size: calc(12px * var(--ui-font-scale, 1));
                /* Explicit, never 'normal': this is screen space, where zoom
                   re-resolves a normal line box at every used size. */
                line-height: 1.3;
            }

            /* Wide enough for "Last played" at a phone's width (~70 px of
               a ~280 px column there), and no wider on a desktop. The
               choices' grid below repeats it. */
            .label-col {
                width: 25%;
            }

            .compare th,
            .compare td {
                padding: var(--ui-space-2, 4px) var(--ui-space-3, 6px);
                text-align: left;
                vertical-align: top;
                overflow-wrap: anywhere;
            }

            /* Row rules rather than card borders: a light line is enough to
               carry the eye across a row. White at 0.5 is >= 4.6:1 on the
               frame's navy (WCAG 1.4.11). */
            .compare tbody tr {
                border-top: calc(1px * var(--ui-chrome, 1)) solid rgba(255, 255, 255, 0.5);
            }

            .compare tbody th {
                font-weight: normal;
                opacity: 0.75;
            }

            .heading {
                font-size: calc(13px * var(--ui-font-scale, 1));
                font-weight: normal;
                color: var(--pmd-gold);
            }

            /* The answers, each under the column it picks: the table's own
               column widths and cell padding, restated as a grid so the two
               buttons stretch to one height when only one label wraps. */
            .choices {
                display: grid;
                grid-template-columns: 25% 1fr 1fr;
                padding-top: var(--ui-space-4, 8px);
            }

            .choices .action:first-child {
                grid-column: 2;
            }

            /* A finger's 44 CSS px at every zoom (2.5.5), whatever the label
               wraps to in a phone's column. The lib's font token, because a
               game button otherwise inherits the table's smaller size. */
            .action {
                --lib-game-btn-font-size: calc(14px * var(--ui-font-scale, 1));
                min-height: calc(44 * var(--ui-real-px, 1px));
                margin-inline: var(--ui-space-3, 6px);
                padding: var(--ui-space-3, 6px);
            }

            /* A phone held sideways: the rows give up their air so the two
               answers stay on screen with the facts above them. A HEIGHT
               query is safe in a zoomed pane, as a width one is not: it only
               asks how short the real screen is. */
            @media (max-height: 500px) {
                .title {
                    margin-bottom: var(--ui-space-1, 2px);
                }

                .body {
                    margin-bottom: var(--ui-space-1, 2px);
                    line-height: 1.25;
                }

                .compare {
                    line-height: 1.2;
                }

                .compare th,
                .compare td {
                    padding-block: var(--ui-space-1, 2px);
                }

                .choices {
                    padding-top: var(--ui-space-1, 2px);
                }
            }
        `,
    ],
})
export class SaveConflictDialogComponent {
    protected readonly dialogRef = inject<DialogRef<SaveConflictChoice>>(DialogRef);
    protected readonly rows = FACT_ROWS;
    private readonly data = inject<SaveConflict>(DIALOG_DATA);

    protected readonly server = computed(() => summarise(this.data.server, this.data.server.savedAt));
    /**
     * The local column is dated by the profile's `updatedAt`, not the
     * blob's `savedAt`: `savedAt` is stamped by `buildSaveBlob()` as it
     * assembles the snapshot, so it always reads "just now" and would tell
     * every player their stale device is the fresh one — the exact mistake
     * this dialog exists to stop.
     */
    protected readonly local = computed(() =>
        summarise(this.data.local, this.data.local.profile.updatedAt),
    );
}
