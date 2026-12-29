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
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { InputDeviceService } from '../../../../../core/services/input/input-device.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdDialogFootRowDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-foot-row.directive';
import { ChatKeyboardComponent } from '../../../../multiplayer/ui/chat/chat-keyboard.component';
import {
    NICKNAME_MAX_LENGTH,
    NICKNAME_REFUSAL_KEYS,
    checkNickname,
    validNickname,
} from '../../../../../shared/lib/team/pokemon-nickname';

export interface NicknameDialogData {
    /** The roster id of the Pokémon being named. */
    rosterId: string;
    /** Its species, which is what it is called without a nickname. */
    species: string;
    /** The nickname it has now, if any. */
    current?: string | null;
}

/**
 * What the dialog saved: `{ nickname }` (null = cleared). `closed` emits
 * undefined when it closed without a write (Cancel, B, ESC, or Save on the
 * name it already had).
 */
export interface NicknameDialogResult {
    nickname: string | null;
}

/**
 * Name one of the team's Pokémon (owner, 2026-12-06: the Explorers of Sky
 * naming), opened from its summary in Team management.
 *
 * The team-name dialog's shape (`TeamNameDialogComponent`), and the same
 * rule under it (`checkNickname`, which is `checkTeamName` at 10 characters):
 * - **Keyboard:** a native form. The input is labelled, Enter submits, and a
 *   refusal is printed under the field and tied to it with
 *   `aria-describedby` / `aria-invalid` (WCAG 3.3.1), never color alone.
 *   Save is never disabled: pressed with a bad name it says why and puts
 *   focus back in the field (3.3.3).
 * - **Pad:** A on the field (or the Keyboard button) opens Team Talk's
 *   on-screen keyboard under an input claim, so B closes the keys rather
 *   than the dialog.
 * - **Touch:** an ordinary input, so the device's own keyboard comes up.
 * - **Clearing:** "Clear nickname" (only when it has one), or Save on an
 *   empty field. Either way the Pokémon is called by its species again.
 *
 * Screen space (a CDK pane): real px, an explicit line-height on body text;
 * the heading's comes from styles.scss.
 */
@Component({
    selector: 'app-nickname-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFootRowDirective, PmdDialogFrameComponent, ChatKeyboardComponent],
    template: `
        <app-pmd-dialog-frame [label]="title">
            <h2 class="title" pmdDialogHeader>{{ title }}</h2>
            <form class="form" novalidate (submit)="onSubmit($event)">
                <p class="body">{{ t('story.nickname.body', { species: species }) }}</p>
                <label class="label" for="pmd-nickname">{{ t('story.nickname.label') }}</label>
                <input
                    #field
                    id="pmd-nickname"
                    class="field"
                    type="text"
                    autocomplete="off"
                    spellcheck="false"
                    cdkFocusInitial
                    [attr.maxlength]="max"
                    [value]="draft()"
                    [placeholder]="species"
                    [readOnly]="keyboardOpen() || saving()"
                    [attr.aria-invalid]="!!shownRefusal() || null"
                    aria-describedby="pmd-nickname-hint pmd-nickname-error"
                    (input)="onInput($event)"
                    (click)="onFieldClick()" />
                <p class="note" id="pmd-nickname-hint">
                    {{ t('story.nickname.count', { n: count(), max: max }) }}
                    · {{ t('story.nickname.hint', { max: max, species: species }) }}
                </p>
                <p class="error" id="pmd-nickname-error" aria-live="polite">
                    @if (shownRefusal(); as why) {
                    <span aria-hidden="true">✖</span> {{ why }}
                    }
                </p>
                <button
                    type="button"
                    libGameBtn variant="secondary" class="small keyboard-toggle"
                    [attr.aria-expanded]="keyboardOpen()"
                    (click)="toggleKeyboard()">
                    {{ t(keyboardOpen() ? 'story.nickname.hideKeyboard' : 'story.nickname.keyboard') }}
                </button>
                @if (keyboardOpen()) {
                <div #keys class="keys">
                    <app-chat-keyboard
                        [text]="draft()"
                        (textChange)="setDraft($event)"
                        [maxChars]="max"
                        [padNav]="false"
                        [sendLabel]="t('story.nickname.save')"
                        (send)="onSubmit()" />
                </div>
                }
                <!-- Inside the form rather than in the frame's footer slot:
                     projection reaches only the frame's direct children, and
                     Save has to be this form's submit button. -->
                <div class="actions" appPmdDialogFootRow>
                    <button type="submit" libGameBtn variant="secondary" class="save" [attr.aria-busy]="saving() || null">
                        {{ t('story.nickname.save') }}
                    </button>
                    @if (current) {
                    <button type="button" libGameBtn variant="secondary" class="clear" (click)="clear()">
                        {{ t('story.nickname.clear') }}
                    </button>
                    }
                    <button type="button" libGameBtn variant="secondary" class="dismiss" (click)="dialogRef.close()">
                        {{ t('story.nickname.cancel') }}
                    </button>
                </div>
            </form>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 420px;
            }

            .form {
                display: flex;
                flex-direction: column;
                gap: 6px;
            }

            .body {
                margin: 0 0 6px;
                font-size: 13px;
                line-height: 1.5;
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
                /* A color, not --pmd-menu-border (a border-IMAGE value). White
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

            .note,
            .error {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), 11px);
                line-height: 1.35;
            }

            .error {
                min-height: 1.35em;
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
export class NicknameDialogComponent {
    private readonly trans = inject(TranslationService);
    private readonly dialogs = inject(DialogService);
    private readonly inputDevice = inject(InputDeviceService);
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);
    private readonly crashReports = inject(CrashReportService);
    protected readonly dialogRef = inject<DialogRef<NicknameDialogResult, NicknameDialogComponent>>(DialogRef);
    private readonly data = inject<NicknameDialogData>(DIALOG_DATA);

    protected readonly max = NICKNAME_MAX_LENGTH;
    protected readonly species = this.data.species;
    /** The nickname as it stands; a stored one the rule no longer accepts counts as none. */
    protected readonly current = validNickname(this.data.current);
    protected readonly title = this.t('story.nickname.title', { species: this.species });

    protected readonly draft = signal(this.current ?? '');
    protected readonly keyboardOpen = signal(false);
    protected readonly saving = signal(false);
    /** The player has typed, or pressed Save: from here on a refusal is shown. */
    private readonly touched = signal(false);
    private readonly saveFailed = signal(false);

    private readonly field = viewChild<ElementRef<HTMLInputElement>>('field');
    private readonly keys = viewChild<ElementRef<HTMLElement>>('keys');
    private releaseClaim: (() => void) | null = null;

    protected readonly count = computed(() => this.draft().trim().length);
    private readonly check = computed(() => checkNickname(this.draft()));
    protected readonly shownRefusal = computed(() => {
        if (this.saveFailed()) return this.t('story.nickname.saveFailed');
        const check = this.check();
        if (check.ok || !this.touched()) return '';
        return this.t(NICKNAME_REFUSAL_KEYS[check.reason], { max: this.max });
    });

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
        this.touched.set(true);
        this.saveFailed.set(false);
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

    /** Enter, Save, or the on-screen keyboard's Save key. */
    protected onSubmit(event?: Event): void {
        event?.preventDefault();
        void this.submit();
    }

    /** Clear nickname: called by its species again. */
    protected clear(): void {
        this.setDraft('');
        void this.submit();
    }

    /** Save the draft (empty clears), or say why not and hand focus back to the field. */
    async submit(): Promise<void> {
        if (this.saving()) return;
        this.touched.set(true);
        this.saveFailed.set(false);
        const check = this.check();
        if (!check.ok) {
            this.closeKeyboard();
            this.field()?.nativeElement.focus();
            return;
        }
        // Saving the name it already has is a Cancel, not a write.
        if (check.nickname === this.current) {
            this.dialogRef.close();
            return;
        }
        this.saving.set(true);
        try {
            const result = await this.save.setNickname(this.data.rosterId, check.nickname);
            if (!result.ok) {
                // Gone from the roster under the dialog (released elsewhere):
                // nothing to name, and nothing was written.
                this.dialogRef.close();
                return;
            }
            this.sync.markDirty();
            this.dialogRef.close({ nickname: check.nickname });
        } catch (error) {
            this.saveFailed.set(true);
            this.crashReports.reportRejection('NicknameDialog.setNickname')(error);
        } finally {
            this.saving.set(false);
        }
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
 * Open the dialog over one Pokémon. `closed` emits what was saved, if anything.
 * `asked`: it follows a question of the game's own (a recruit's nickname), so
 * the press that said yes there must not reach Save here (`ConfirmGrace`).
 */
export function openNicknameDialog(
    dialogService: DialogService,
    data: NicknameDialogData,
    { asked = false }: { asked?: boolean } = {},
): DialogRef<NicknameDialogResult, NicknameDialogComponent> {
    return dialogService.open<NicknameDialogComponent, NicknameDialogData, NicknameDialogResult>(
        NicknameDialogComponent,
        { data },
        ...(asked ? [{ prompt: true }] : []),
    );
}
