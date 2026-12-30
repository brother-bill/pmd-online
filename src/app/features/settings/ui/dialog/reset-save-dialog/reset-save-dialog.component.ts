import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    computed,
    effect,
    inject,
    signal,
    viewChild,
} from '@angular/core';
import type { ElementRef } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import type { SaveSlotId } from '@singularity/pmd-contracts';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { InputDeviceService } from '../../../../../core/services/input/input-device.service';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdDialogFootRowDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-foot-row.directive';
import { TEAM_NAME_MAX_LENGTH } from '../../../../../shared/lib/team/team-name';
import { ChatKeyboardComponent } from '../../../../multiplayer/ui/chat/chat-keyboard.component';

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
    imports: [LibGameButtonDirective, PmdDialogFootRowDirective, PmdDialogFrameComponent, ChatKeyboardComponent],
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
                <label class="label" for="pmd-reset-save-name">{{ t('saveSlots.reset.confirm.label', { team: data.teamName }) }}</label>
                <input
                    #field
                    id="pmd-reset-save-name"
                    class="field"
                    type="text"
                    autocomplete="off"
                    autocapitalize="off"
                    spellcheck="false"
                    [attr.maxlength]="max"
                    [value]="draft()"
                    [readOnly]="keyboardOpen()"
                    [attr.aria-invalid]="!!refusal() || null"
                    aria-describedby="pmd-reset-save-error"
                    (input)="onInput($event)"
                    (click)="onFieldClick()" />
                <p class="error" id="pmd-reset-save-error" aria-live="polite">
                    @if (refusal(); as why) {
                        <span aria-hidden="true">✖</span> {{ why }}
                    }
                </p>
                <button
                    type="button"
                    libGameBtn
                    variant="secondary"
                    class="small keyboard-toggle"
                    [attr.aria-expanded]="keyboardOpen()"
                    (click)="toggleKeyboard()">
                    {{ t(keyboardOpen() ? 'story.team_name.hideKeyboard' : 'story.team_name.keyboard') }}
                </button>
                @if (keyboardOpen()) {
                    <div #keys class="keys">
                        <app-chat-keyboard
                            [text]="draft()"
                            (textChange)="setDraft($event)"
                            [maxChars]="max"
                            [padNav]="false"
                            [sendLabel]="eraseLabel"
                            (send)="onSubmit()" />
                    </div>
                }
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

            .label {
                font-size: 13px;
                line-height: 1.3;
            }

            .field {
                min-height: 32px;
                /* Room for the dialogs' one inset focus ring (styles.scss),
                   which is painted 5px in from the border edge. */
                padding: 6px 8px;
                /* A color, not --pmd-menu-border (a border-IMAGE value): white
                   at 0.5 holds 4.6:1 against the frame's navy (WCAG 1.4.11),
                   the team-name field's measurement. */
                border: 1px solid rgba(255, 255, 255, 0.5);
                background: rgba(0, 0, 0, 0.35);
                color: inherit;
                font: inherit;
                font-size: 14px;
                line-height: 1.3;
            }

            .field[aria-invalid='true'] {
                border-color: #ff9b8f;
            }

            .error {
                margin: 0;
                min-height: 1.35em;
                font-size: max(var(--ui-text-floor, 0px), 11px);
                line-height: 1.35;
                color: #ff9b8f;
            }

            .keyboard-toggle {
                align-self: flex-start;
            }

            .lib-game-btn.small {
                font-size: max(var(--ui-text-floor, 0px), 11px);
                padding: 6px 10px;
            }

            .keys {
                font-size: max(var(--ui-text-floor, 0px), 11px);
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
    private readonly trans = inject(TranslationService);
    private readonly dialogs = inject(DialogService);
    private readonly inputDevice = inject(InputDeviceService);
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
    protected readonly keyboardOpen = signal(false);
    /** Erase was pressed with the wrong name: from here until the next keystroke, say why. */
    private readonly tried = signal(false);

    private readonly field = viewChild<ElementRef<HTMLInputElement>>('field');
    private readonly keys = viewChild<ElementRef<HTMLElement>>('keys');
    private releaseClaim: (() => void) | null = null;

    protected readonly refusal = computed(() =>
        this.tried() && !sameTeamName(this.draft(), this.data.teamName)
            ? this.t('saveSlots.reset.confirm.mismatch', { team: this.data.teamName })
            : '',
    );

    constructor() {
        // B closes the on-screen keyboard, not the dialog; the pad's walk stays on its keys.
        effect(() => {
            const keys = this.keys()?.nativeElement;
            if (keys && !this.releaseClaim) {
                this.releaseClaim = this.dialogs.claimInput({ element: keys, cancel: () => this.closeKeyboard() });
            } else if (!keys && this.releaseClaim) {
                this.releaseKeyboardClaim();
            }
        });
        inject(DestroyRef).onDestroy(() => this.releaseKeyboardClaim());
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    protected setDraft(value: string): void {
        this.draft.set(value);
        this.tried.set(false);
    }

    protected onInput(event: Event): void {
        this.setDraft((event.target as HTMLInputElement).value);
    }

    /** A on the field (the pad's click) brings up the keys; a mouse or a finger types as usual. */
    protected onFieldClick(): void {
        if (this.inputDevice.device() === 'gamepad') this.keyboardOpen.set(true);
    }

    protected toggleKeyboard(): void {
        if (this.keyboardOpen()) this.closeKeyboard();
        else this.keyboardOpen.set(true);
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
        this.closeKeyboard();
        queueMicrotask(() => this.field()?.nativeElement.focus());
    }

    private closeKeyboard(): void {
        if (!this.keyboardOpen()) return;
        this.keyboardOpen.set(false);
        this.releaseKeyboardClaim();
        queueMicrotask(() => this.field()?.nativeElement.focus());
    }

    private releaseKeyboardClaim(): void {
        this.releaseClaim?.();
        this.releaseClaim = null;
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
