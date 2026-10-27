import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import type { SaveConflict } from '../../../../core/services/sync/sync.service';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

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

function summarise(blob: PmdSaveBlob, savedAt: string): SaveSummary {
    const party = blob.roster.filter(entry => entry.partySlot >= 0).length;
    const bank = blob.profile.bankMoney ?? 0;
    return {
        teamName: blob.profile.teamName,
        lastPlayed: new Date(savedAt).toLocaleString(),
        team: `${party} in the party, ${blob.roster.length} recruited`,
        money: bank > 0 ? `${blob.profile.money} on hand, ${bank} banked` : `${blob.profile.money}`,
        rank: `${blob.profile.rankPoints}`,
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
                one to carry on with — the other is kept as a backup you can ask about.
            </p>

            <div class="saves">
                <section class="save" aria-labelledby="save-conflict-cloud">
                    <h3 class="heading" id="save-conflict-cloud">Cloud save</h3>
                    <dl class="facts">
                        <dt>Team</dt>
                        <dd>{{ server().teamName }}</dd>
                        <dt>Last played</dt>
                        <dd>{{ server().lastPlayed }}</dd>
                        <dt>Members</dt>
                        <dd>{{ server().team }}</dd>
                        <dt>Poké</dt>
                        <dd>{{ server().money }}</dd>
                        <dt>Rank points</dt>
                        <dd>{{ server().rank }}</dd>
                        <dt>Progress</dt>
                        <dd>{{ server().progress }}</dd>
                    </dl>
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action"
                        (click)="dialogRef.close('server')">
                        Use the cloud save
                    </button>
                </section>

                <section class="save" aria-labelledby="save-conflict-local">
                    <h3 class="heading" id="save-conflict-local">This device</h3>
                    <dl class="facts">
                        <dt>Team</dt>
                        <dd>{{ local().teamName }}</dd>
                        <dt>Last played</dt>
                        <dd>{{ local().lastPlayed }}</dd>
                        <dt>Members</dt>
                        <dd>{{ local().team }}</dd>
                        <dt>Poké</dt>
                        <dd>{{ local().money }}</dd>
                        <dt>Rank points</dt>
                        <dd>{{ local().rank }}</dd>
                        <dt>Progress</dt>
                        <dd>{{ local().progress }}</dd>
                    </dl>
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action"
                        (click)="dialogRef.close('local')">
                        Keep this device's save
                    </button>
                </section>
            </div>

            <p class="hint" pmdDialogFooter>
                Whichever you keep is uploaded as your cloud save. The other one stays
                recoverable.
            </p>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 560px;
            }

            .title {
                margin: 0 0 8px;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .body {
                margin: 0 0 12px;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.5;
            }

            /* Wrapping rather than a media query: the pane is zoomed, so the
               real viewport width a media query measures is not the width
               these cards actually get. The frame caps itself at 96dvw, and
               two cards that no longer fit inside that cap stack instead of
               being squeezed — a squeezed comparison stops being readable
               well before it stops fitting. */
            .saves {
                display: flex;
                flex-wrap: wrap;
                gap: 10px;
                align-items: stretch;
            }

            .save {
                flex: 1 1 220px;
                min-width: 200px;
                display: flex;
                flex-direction: column;
                gap: 8px;
                padding: 10px;
                /* A colour, not --pmd-menu-border: that token is a
                   border-IMAGE value (url(...) 8), which makes a border
                   shorthand invalid, so the declaration was dropped and no
                   edge drawn. White at 0.5 is >= 4.6:1 against both the dialog
                   frame's navy and this element's own fill (WCAG 1.4.11);
                   --hud-panel-border, at 0.28, is only 2.5:1. */
                border: 2px solid rgba(255, 255, 255, 0.5);
                background: rgba(0, 0, 0, 0.25);
            }

            .heading {
                margin: 0;
                font-size: calc(14px * var(--ui-font-scale, 1));
                /* Explicit, never 'normal': this is screen space, where zoom
                   re-resolves a normal line box at every used size. */
                line-height: 1.4;
                color: var(--pmd-gold);
            }

            .facts {
                margin: 0;
                flex: 1 1 auto;
                display: grid;
                grid-template-columns: auto 1fr;
                gap: 2px 8px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.5;
            }

            .facts dt {
                opacity: 0.7;
            }

            .facts dd {
                margin: 0;
            }

            .action {
                padding: 8px 12px;
            }

            .hint {
                margin: 0;
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1.5;
                opacity: 0.7;
            }

            /* One column when the pane is too narrow for two — the cards are
               a comparison, not a layout, and a squeezed one stops being
               readable long before it stops fitting. */
            @media (max-width: 620px) {
                .saves {
                    flex-direction: column;
                }
            }
        `,
    ],
})
export class SaveConflictDialogComponent {
    protected readonly dialogRef = inject<DialogRef<SaveConflictChoice>>(DialogRef);
    private readonly data = inject<SaveConflict>(DIALOG_DATA);

    protected readonly server = computed(() => summarise(this.data.server, this.data.server.savedAt));
    /**
     * The local card is stamped with the profile's `updatedAt`, not the
     * blob's `savedAt`: `savedAt` is stamped by `buildSaveBlob()` as it
     * assembles the snapshot, so it always reads "just now" and would tell
     * every player their stale device is the fresh one — the exact mistake
     * this dialog exists to stop.
     */
    protected readonly local = computed(() =>
        summarise(this.data.local, this.data.local.profile.updatedAt),
    );
}
