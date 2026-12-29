import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdDialogFootRowDirective } from '../pmd-dialog-frame/pmd-dialog-foot-row.directive';
import type { SaveConflict } from '../../../../core/services/sync/sync.service';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { rankForRp } from '../../../lib/rank/rank-engine';
import { DeviceClockNoticeComponent } from '../../device-clock-notice/device-clock-notice.component';
import type { SuspendedRunNote } from '../../../../core/services/save/suspended-runs';
import { dungeonNameById } from '../../../config/dungeon-registry';
import { PIT_ID } from '../../../config/pit-config';
import { RAID_ID } from '../../../config/raid-config';

/** Which of the two saves the player chose to carry on with. */
export type SaveConflictChoice = 'server' | 'local';

/** One save, reduced to the handful of facts that identify it on sight. */
export interface SaveSummary {
    teamName: string;
    lastPlayed: string;
    team: string;
    money: string;
    rank: string;
    progress: string;
}

/** The comparison's rows, in reading order: who, when, how far along. */
export const FACT_ROWS: readonly { labelKey: string; key: keyof SaveSummary }[] = [
    { labelKey: 'save_recovery.facts.team_name', key: 'teamName' },
    { labelKey: 'save_recovery.facts.last_played', key: 'lastPlayed' },
    { labelKey: 'save_recovery.facts.rank', key: 'rank' },
    { labelKey: 'save_recovery.facts.progress', key: 'progress' },
    { labelKey: 'save_recovery.facts.members', key: 'team' },
    { labelKey: 'save_recovery.facts.money', key: 'money' },
];

/** A translated string by key (TranslateService.instant), so the facts read in the player's language. */
export type FactText = (key: string, params?: Record<string, unknown>) => string;

/** Date and minute, no seconds: a phone column has room for one short line. */
export function formatLastPlayed(iso: string): string {
    return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export function summarise(blob: PmdSaveBlob, savedAt: string, t: FactText): SaveSummary {
    const party = blob.roster.filter(entry => entry.partySlot >= 0).length;
    const bank = blob.profile.bankMoney ?? 0;
    return {
        teamName: blob.profile.teamName,
        lastPlayed: formatLastPlayed(savedAt),
        team: t('save_recovery.facts.team_value', { party, recruited: blob.roster.length }),
        money:
            bank > 0
                ? t('save_recovery.facts.money_banked', { onHand: blob.profile.money, banked: bank })
                : `${blob.profile.money}`,
        // Rank names are registry data, English in every pack like species names.
        rank: t('save_recovery.facts.rank_value', { rank: rankForRp(blob.profile.rankPoints).name, points: blob.profile.rankPoints }),
        progress: t('save_recovery.facts.progress_value', { count: blob.progress.clearedIds.length }),
    };
}

/** Where a parked run is, in the player's words: the dungeon's name, the Pit, the raid, or "a dungeon". */
function suspendedRunPlace(dungeonId: string, t: FactText): string {
    if (dungeonId === PIT_ID) return t('save_recovery.conflict.suspended.pit');
    if (dungeonId === RAID_ID) return t('save_recovery.conflict.suspended.raid');
    return dungeonNameById(key => t(key), dungeonId) ?? t('save_recovery.conflict.suspended.unknown');
}

/**
 * What becomes of each parked run on the device (`SaveConflict.suspendedRuns`),
 * one line each: kept whichever save is chosen, ended with its bag by "Use
 * the cloud save" (a guest's or another account's save is replaced whole),
 * or already ended on another device, as the cloud save says.
 */
export function suspendedRunLines(notes: readonly SuspendedRunNote[] | undefined, t: FactText): string[] {
    return (notes ?? []).map(note =>
        t(suspendedRunLineKey(note), {
            dungeon: suspendedRunPlace(note.dungeonId, t),
            floor: note.floor,
            items: note.items,
        }),
    );
}

function suspendedRunLineKey(note: SuspendedRunNote): string {
    if (note.keptOnCloudChoice) return 'save_recovery.conflict.suspended.kept';
    return note.endedElsewhere ? 'save_recovery.conflict.suspended.ended' : 'save_recovery.conflict.suspended.lost';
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
 * than a question.
 *
 * What happens to the save NOT chosen is said, and only what is true
 * (Discord report, 2026-12-04: the body promised "the other is kept as a
 * backup you can ask about" while "Use the cloud save" kept nothing).
 * "Use the cloud save" leaves this device's save put aside on the device,
 * when the browser let `SyncService` write it as the question was raised
 * (`SaveConflict.deviceKept`), and Settings → Save slots downloads it.
 * "Keep this device's save" forks: the cloud copy it replaces lands in the
 * server's recent history (#458), which only the Guild can read back.
 *
 * Raised by api-time's 409 `save.freshOverProgress`
 * (`SaveConflict.freshOverProgress`), the device holds a new game and the
 * cloud a save with progress, and the server stores neither a push nor a
 * fork of it. So "Keep this device's save" is not offered (it could only be
 * refused again), the body says why, and starting over on purpose is named
 * for what it is: Settings → Save slots → Reset this save, then a new game.
 *
 * A parked run on the device (Rest and leave, a floor quicksave) is never
 * in the cloud copy, so each gets its own line under the outcomes
 * (`suspendedRunLines`): it stays whichever save is chosen, or, when the
 * device holds a guest's or another account's save, "Use the cloud save"
 * ends it and its bag. Never a bag dropped without saying so (Discord report
 * 2026-12-09: Rest and leave, the prompt, and an hour of Sky Tower gone).
 *
 * A device save with progress made since this device last synced
 * (`SaveConflict.unsentOnDevice`) says so first, and its Last played is no
 * earlier than that sync (Discord, owner 2026-12-09: a cloud copy older than
 * progress that never got sent replaced it). Nothing on screen otherwise
 * told the player that the device column held play the cloud lacked.
 *
 * A device whose clock is off gets the clock notice under the table
 * (`DeviceClockNoticeComponent`, owner 2026-12-06): the one screen where
 * that clock still shows, as the device column's Last played.
 */
@Component({
    selector: 'app-save-conflict-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [DeviceClockNoticeComponent, LibGameButtonDirective, PmdDialogFootRowDirective, PmdDialogFrameComponent, TranslatePipe],
    template: `
        <app-pmd-dialog-frame [label]="'save_recovery.conflict.label' | translate">
            <h2 class="title">{{ 'save_recovery.conflict.title' | translate }}</h2>
            @if (freshOverProgress) {
                <p class="body">
                    {{ 'save_recovery.conflict.fresh.body' | translate }}
                </p>
                <ul class="outcomes">
                    <li>{{ (deviceKept ? 'save_recovery.conflict.fresh.kept_device' : 'save_recovery.conflict.fresh.not_kept_device') | translate }}</li>
                    <li>{{ 'save_recovery.conflict.fresh.start_over' | translate }}</li>
                </ul>
            } @else {
                <p class="body">
                    {{ 'save_recovery.conflict.body' | translate }}
                </p>
                <ul class="outcomes">
                    @if (unsentOnDevice) {
                        <li>{{ 'save_recovery.conflict.unsent_device' | translate }}</li>
                    }
                    <li>{{ (deviceKept ? 'save_recovery.conflict.kept_device' : 'save_recovery.conflict.not_kept_device') | translate }}</li>
                    <li>{{ 'save_recovery.conflict.kept_cloud' | translate }}</li>
                </ul>
            }
            @if (suspendedRuns.length > 0) {
                <ul class="outcomes suspended-runs">
                    @for (line of suspendedRuns; track $index) {
                        <li>{{ line }}</li>
                    }
                </ul>
            }

            <table class="compare">
                <colgroup>
                    <col class="label-col" />
                    <col />
                    <col />
                </colgroup>
                <thead>
                    <tr>
                        <td></td>
                        <th scope="col" class="heading">{{ 'save_recovery.conflict.cloud' | translate }}</th>
                        <th scope="col" class="heading">{{ 'save_recovery.conflict.device' | translate }}</th>
                    </tr>
                </thead>
                <tbody>
                    @for (row of rows; track row.key) {
                        <tr>
                            <th scope="row">{{ row.labelKey | translate }}</th>
                            <td>{{ server()[row.key] }}</td>
                            <td>{{ local()[row.key] }}</td>
                        </tr>
                    }
                </tbody>
            </table>

            <!-- Only while the server says this device's clock is off: the
                 Last played times above are on the game's clock, and can
                 disagree with the player's own (doc 52 §8). -->
            <app-device-clock-notice />

            <div class="choices" appPmdDialogFootRow>
                <button
                    type="button"
                    libGameBtn variant="secondary" class="action"
                    (click)="dialogRef.close('server')">
                    {{ 'save_recovery.conflict.use_cloud' | translate }}
                </button>
                @if (!freshOverProgress) {
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action"
                        (click)="dialogRef.close('local')">
                        {{ 'save_recovery.conflict.keep_device' | translate }}
                    </button>
                }
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 560px;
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

            /* What becomes of the save not chosen, one line per answer. */
            .outcomes {
                margin: 0 0 8px;
                padding-inline-start: 1.2em;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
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

            app-device-clock-notice {
                --device-clock-notice-margin: var(--ui-space-4, 8px) 0 0;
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

                .body,
                .outcomes {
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
    private readonly translate = inject(TranslateService);
    private readonly t: FactText = (key, params) => String(this.translate.instant(key, params));

    protected readonly server = computed(() => summarise(this.data.server, this.data.server.savedAt, this.t));
    /**
     * The local column is dated by the profile's `updatedAt`, not the
     * blob's `savedAt`: `savedAt` is stamped by `buildSaveBlob()` as it
     * assembles the snapshot, so it always reads "just now" and would tell
     * every player their stale device is the fresh one — the exact mistake
     * this dialog exists to stop. `localPlayedAt` is that stamp moved onto
     * the server's clock (the cloud column's), when this device knows it.
     */
    protected readonly local = computed(() => summarise(this.data.local, this.data.localPlayedAt, this.t));
    /** Whether "Use the cloud save" leaves this device's save put aside (`SaveConflict.deviceKept`). */
    protected readonly deviceKept = this.data.deviceKept;
    /** The device save holds progress the cloud never received (`SaveConflict.unsentOnDevice`). */
    protected readonly unsentOnDevice = this.data.unsentOnDevice === true;
    /** The cloud save has progress and the device a new game: only the cloud save is offered. */
    protected readonly freshOverProgress = this.data.freshOverProgress === true;
    /** One line per parked run on the device, in the pack loaded when the question opened. */
    protected readonly suspendedRuns = suspendedRunLines(this.data.suspendedRuns, this.t);
}
