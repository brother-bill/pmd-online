import {
    ChangeDetectionStrategy,
    Component,
    computed,
    inject,
    signal,
    viewChild,
} from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import type { SaveSlotId } from '@singularity/pmd-contracts';
import type { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { injectText } from '../../../../../core/services/i18n/inject-text';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdDialogFootRowDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-foot-row.directive';
import { TEAM_NAME_MAX_LENGTH } from '../../../../../shared/lib/team/team-name';
import { PmdNameFieldComponent } from '../../../../../shared/components/name-field/name-field.component';

export interface ResetSaveDialogData {
    /** The slot in use: the one the reset erases. */
    readonly slot: SaveSlotId;
    /** The other slot, which it never touches. */
    readonly otherSlot: SaveSlotId;
    /** The team's name as the save holds it (the default when never named). */
    readonly teamName: string;
    /** How many Pokémon the save holds. */
    readonly rosterCount: number;
    /** The save was backed up to an account once (`SaveSlotsService.hasAccountBackup`). */
    readonly accountBackup: boolean;
    /**
     * The player is signed in, so the reset empties the slot's copy on their
     * account too (`SaveSlotsService.resetsAccountCopy`). Absent: a guest's.
     */
    readonly account?: boolean;
}

/** True when the player typed the team name and pressed Erase; anything else is a cancel. */
export type ResetSaveDialogResult = boolean;

/**
 * One name typed the way the check reads it: trimmed, inner runs of space as
 * one, and case folded. What matters is that the player read and typed the
 * name; a capital letter they missed is not a reason to refuse.
 */
export function sameTeamName(typed: string, name: string): boolean {
    const fold = (value: string) => value.normalize('NFC').trim().replace(/\s+/gu, ' ').toLocaleLowerCase();
    return fold(typed) !== '' && fold(typed) === fold(name);
}

/**
 * Settings → Save slots → Reset this save: the are-you-sure (owner
 * 2026-12-02: "a reset save button in the settings dialog … with an are you
 * sure prompt").
 *
 * It names the slot and the team, says plainly that this cannot be undone,
 * what goes and what stays. For a guest: the save on this device goes; the
 * other slot, the settings and anything an account keeps stay, and when this
 * save was backed up to an account once, that the backup stays and can come
 * back. For a signed-in player (`account`): the slot goes on this device AND
 * on their account, every device starts it over, and the other slot is
 * untouched in both places. Nothing here promises more than
 * `SaveSlotsService.resetActive` does.
 *
 * ## The second step: type the team name
 *
 * Chosen over hold-to-confirm because it works with every input the game
 * already has, and asks for no timing:
 * - **Keyboard:** a labelled field; Enter is Erase.
 * - **Pad:** A on the field (or the Keyboard button) opens Team Talk's
 *   on-screen keyboard under it, held under an input claim so B closes the
 *   keys rather than the dialog, the team-name dialog's pattern. The pad's
 *   A is a click, and there is no held A for a hold to read.
 * - **Touch:** an ordinary input, so the device's own keyboard comes up.
 * - A hold would ask a player with a tremor, or one on a switch device, to
 *   keep a press steady for seconds, and would need a hold primitive ngx-ui
 *   does not have. Typing the name also makes them read which save they are
 *   about to erase.
 *
 * Erase is never disabled: pressed with the wrong name it says why under the
 * field (tied to it with `aria-describedby` / `aria-invalid`) and puts focus
 * back there. Focus opens on Cancel, never on Erase or on the field (a field
 * focused at once would raise a phone's keyboard over the warning), and the
 * dialog opens as a prompt, so an A still held from Settings cannot answer it.
 *
 * Screen space (a CDK pane): real px, explicit line-heights on body text.
 */
@Component({
    selector: 'app-reset-save-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFootRowDirective, PmdDialogFrameComponent, PmdNameFieldComponent],
    template: `
        <app-pmd-dialog-frame [label]="title">
            <h2 class="title" pmdDialogHeader>{{ title }}</h2>
            <form class="form" novalidate (submit)="onSubmit($event)">
                <div id="pmd-reset-save-body" class="body">
                    <p>{{ t(data.account ? 'saveSlots.reset.confirm.bodyAccount' : 'saveSlots.reset.confirm.body', bodyParams) }}</p>
                    <p class="warning"><strong>{{ t('saveSlots.reset.confirm.undo') }}</strong></p>
                    <p>{{ t(data.account ? 'saveSlots.reset.confirm.keptAccount' : 'saveSlots.reset.confirm.kept', keptParams) }}</p>
                    @if (data.accountBackup && !data.account) {
                        <p>{{ t('saveSlots.reset.confirm.backup') }}</p>
                    }
                </div>
                <app-pmd-name-field
                    anyCase
                    fieldId="pmd-reset-save-name"
                    [label]="t('saveSlots.reset.confirm.label', { team: data.teamName })"
                    [max]="max"
                    [error]="refusal()"
                    [sendLabel]="eraseLabel"
                    [text]="draft()"
                    (textChange)="setDraft($event)"
                    (send)="onSubmit()" />
                <!-- Inside the form rather than in the frame's footer slot:
                     projection reaches only the frame's direct children, and
                     Erase has to be this form's submit button. -->
                <div class="actions" appPmdDialogFootRow>
                    <button type="submit" libGameBtn variant="secondary" class="erase" aria-describedby="pmd-reset-save-body">
                        {{ eraseLabel }}
                    </button>
                    <button type="button" libGameBtn variant="secondary" class="cancel" cdkFocusInitial (click)="dialogRef.close(false)">
                        {{ t('saveSlots.reset.confirm.cancel') }}
                    </button>
                </div>
            </form>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 440px;
            }

            .form {
                display: flex;
                flex-direction: column;
                gap: 6px;
            }

            .body {
                font-size: 13px;
                line-height: 1.5;
            }

            .body p {
                margin: 0 0 8px;
            }

            .warning {
                color: #ffb3a8;
            }

            .actions {
                display: flex;
                flex-wrap: wrap;
                gap: 8px;
                justify-content: flex-end;
            }
        `,
    ],
})
export class ResetSaveDialogComponent {
    protected readonly t = injectText();
    protected readonly dialogRef = inject<DialogRef<ResetSaveDialogResult, ResetSaveDialogComponent>>(DialogRef);
    protected readonly data = inject<ResetSaveDialogData>(DIALOG_DATA);

    /** Long enough for any team name, with room for stray spaces. */
    protected readonly max = TEAM_NAME_MAX_LENGTH * 2;
    protected readonly title = this.t('saveSlots.reset.confirm.title', { slot: this.data.slot });
    protected readonly eraseLabel = this.t('saveSlots.reset.confirm.erase', { slot: this.data.slot });
    protected readonly bodyParams = {
        slot: this.data.slot,
        team: this.data.teamName,
        count: this.data.rosterCount,
    };
    protected readonly keptParams = { slot: this.data.slot, other: this.data.otherSlot };

    protected readonly draft = signal('');
    /** Erase was pressed with the wrong name: from here until the next keystroke, say why. */
    private readonly tried = signal(false);

    private readonly field = viewChild.required(PmdNameFieldComponent);

    protected readonly refusal = computed(() =>
        this.tried() && !sameTeamName(this.draft(), this.data.teamName)
            ? this.t('saveSlots.reset.confirm.mismatch', { team: this.data.teamName })
            : '',
    );

    protected setDraft(value: string): void {
        this.draft.set(value);
        this.tried.set(false);
    }

    /** Enter in the field, Erase, or the on-screen keyboard's Erase key. */
    protected onSubmit(event?: Event): void {
        event?.preventDefault();
        this.submit();
    }

    /** Close with yes when the name matches; otherwise say why and hand focus back to the field. */
    submit(): void {
        if (sameTeamName(this.draft(), this.data.teamName)) {
            this.dialogRef.close(true);
            return;
        }
        this.tried.set(true);
        this.field().closeKeys();
        queueMicrotask(() => this.field().focus());
    }
}

/**
 * Open the are-you-sure over Settings. `closed` emits true only for a typed
 * name and Erase. A prompt (`ConfirmGrace`), as an alertdialog: it is a
 * question the player must answer, and Escape or the frame's X answer no.
 */
export function openResetSaveDialog(
    dialogs: DialogService,
    data: ResetSaveDialogData,
): DialogRef<ResetSaveDialogResult, ResetSaveDialogComponent> {
    return dialogs.open<ResetSaveDialogComponent, ResetSaveDialogData, ResetSaveDialogResult>(
        ResetSaveDialogComponent,
        { data, role: 'alertdialog', ariaDescribedBy: 'pmd-reset-save-body' },
        { prompt: true },
    );
}
