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
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { InputDeviceService } from '../../../../../core/services/input/input-device.service';
import { TeamNameService } from '../../../services/team/team-name.service';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdDialogFootRowDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-foot-row.directive';
import { ChatKeyboardComponent } from '../../../../multiplayer/ui/chat/chat-keyboard.component';
import {
    DEFAULT_TEAM_NAME,
    TEAM_NAME_MAX_LENGTH,
    TEAM_NAME_REFUSAL_KEYS,
    checkTeamName,
} from '../../../../../shared/lib/team/team-name';
import type { TeamNameCheck } from '../../../../../shared/lib/team/team-name';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

export interface TeamNameDialogData {
    /**
     * `first` — the square's one-time prompt (`needsTeamNamePrompt`): the
     * field starts empty and the way out is "Keep Rescue Team", which ANY
     * close counts as. `rename` — the Tab menu's Team name row: the field
     * starts on the current name and the way out is Cancel. `unfit` — other
     * players are not shown the current name (`TeamNameService.promptDue`):
     * the field starts empty and the way out is "Not now", which leaves the
     * name as it is until the game is next started.
     */
    mode: 'first' | 'rename' | 'unfit';
    /** The name the team has now. */
    current: string;
}

/** The saved name, or undefined when the dialog closed without one. */
export type TeamNameDialogResult = string;

/**
 * Name (or rename) the rescue team.
 *
 * - **Keyboard:** a native form — the input is labelled, Enter submits, and
 *   the reason a name is refused is printed under the field and tied to it
 *   with `aria-describedby` / `aria-invalid` (WCAG 3.3.1), never colour
 *   alone. Save is never disabled: pressing it with a bad name says why and
 *   puts focus back in the field, which a greyed-out button cannot (3.3.3).
 *   The reason appears once the player has typed or tried to save, not on a
 *   field they have not touched yet.
 * - **Pad:** A on the field (or the Keyboard button) opens Team Talk's
 *   on-screen keyboard under it, held under an input claim so B closes the
 *   keys rather than the dialog — the café sign's pattern
 *   (`restaurant-sign-field.component.ts`).
 * - **Touch:** the field is an ordinary input, so the device's own keyboard
 *   comes up.
 *
 * Screen space (a CDK pane): real px, an explicit line-height on body text;
 * the heading's comes from styles.scss.
 */
@Component({
    selector: 'app-team-name-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFootRowDirective, PmdDialogFrameComponent, ChatKeyboardComponent],
    template: `
        <app-pmd-dialog-frame [label]="title()">
            <h2 class="title" pmdDialogHeader>{{ title() }}</h2>
            <form class="form" novalidate (submit)="onSubmit($event)">
                <p class="body">{{ body() }}</p>
                <label class="label" for="pmd-team-name">{{ t('story.team_name.label') }}</label>
                <input
                    #field
                    id="pmd-team-name"
                    class="field"
                    type="text"
                    autocomplete="off"
                    spellcheck="false"
                    cdkFocusInitial
                    [attr.maxlength]="max"
                    [value]="draft()"
                    [placeholder]="defaultName"
                    [readOnly]="keyboardOpen() || saving()"
                    [attr.aria-invalid]="!!shownRefusal() || null"
                    aria-describedby="pmd-team-name-hint pmd-team-name-error"
                    (input)="onInput($event)"
                    (click)="onFieldClick()" />
                <p class="note" id="pmd-team-name-hint">
                    {{ t('story.team_name.count', { n: count(), max: max }) }}
                    · {{ t('story.team_name.hint', { max: max }) }}
                </p>
                <p class="error" id="pmd-team-name-error" aria-live="polite">
                    @if (shownRefusal(); as why) {
                    <span aria-hidden="true">✖</span> {{ why }}
                    }
                </p>
                <button
                    type="button"
                    libGameBtn variant="secondary" class="small keyboard-toggle"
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
                        [sendLabel]="t('story.team_name.save')"
                        (send)="onSubmit()" />
                </div>
                }
                <!-- Inside the form rather than in the frame's footer slot:
                     projection reaches only the frame's direct children, and
                     Save has to be this form's submit button. -->
                <div class="actions" appPmdDialogFootRow>
                    <button type="submit" libGameBtn variant="secondary" class="save" [attr.aria-busy]="saving() || null">
                        {{ t('story.team_name.save') }}
                    </button>
                    <button type="button" libGameBtn variant="secondary" class="dismiss" (click)="dialogRef.close()">
                        {{ dismissLabel() }}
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
                /* A colour, not --pmd-menu-border (a border-IMAGE value). White
                   at 0.5 holds 4.6:1 against the frame's navy (WCAG 1.4.11),
                   the café sign field's measurement. */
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
export class TeamNameDialogComponent {
    private readonly trans = inject(TranslationService);
    private readonly dialogs = inject(DialogService);
    private readonly inputDevice = inject(InputDeviceService);
    private readonly teamNames = inject(TeamNameService);
    private readonly crashReports = inject(CrashReportService);
    protected readonly dialogRef =
        inject<DialogRef<TeamNameDialogResult, TeamNameDialogComponent>>(DialogRef);
    private readonly data = inject<TeamNameDialogData>(DIALOG_DATA);

    private readonly first = this.data.mode === 'first';
    private readonly unfit = this.data.mode === 'unfit';
    protected readonly max = TEAM_NAME_MAX_LENGTH;
    protected readonly defaultName = DEFAULT_TEAM_NAME;

    protected readonly draft = signal(this.data.mode === 'rename' ? this.data.current : '');
    protected readonly keyboardOpen = signal(false);
    protected readonly saving = signal(false);
    /** The player has typed, or pressed Save: from here on a refusal is shown. */
    private readonly touched = signal(false);
    private readonly saveFailed = signal(false);
    private saved = false;

    private readonly field = viewChild<ElementRef<HTMLInputElement>>('field');
    private readonly keys = viewChild<ElementRef<HTMLElement>>('keys');
    private releaseClaim: (() => void) | null = null;

    protected readonly title = computed(() => {
        if (this.unfit) return this.t('story.team_name.title_unfit');
        return this.t(this.first ? 'story.team_name.title_first' : 'story.team_name.title_rename');
    });
    protected readonly body = computed(() => {
        if (this.unfit) return this.t('story.team_name.body_unfit', { name: this.data.current, shown: this.defaultName });
        return this.t(this.first ? 'story.team_name.body_first' : 'story.team_name.body_rename');
    });
    protected readonly dismissLabel = computed(() => {
        if (this.unfit) return this.t('story.team_name.later');
        return this.first ? this.t('story.team_name.keep', { name: this.defaultName }) : this.t('story.team_name.cancel');
    });
    protected readonly count = computed(() => this.draft().trim().length);
    private readonly check = computed((): TeamNameCheck => {
        const check = checkTeamName(this.draft());
        // The one name known to be refused that this device's own rule lets through.
        return this.unfit && check.ok && check.name === this.data.current ? { ok: false, reason: 'filtered' } : check;
    });
    protected readonly shownRefusal = computed(() => {
        if (this.saveFailed()) return this.t('story.team_name.saveFailed');
        const check = this.check();
        if (check.ok || !this.touched()) return '';
        return this.t(TEAM_NAME_REFUSAL_KEYS[check.reason], { max: this.max });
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
        inject(DestroyRef).onDestroy(() => {
            this.releaseKeyboardClaim();
            // The one-time prompt is answered by ANY way out — Keep, ESC, B,
            // a scene handoff — so it is asked once, as promised, and the
            // Tab menu's row is where a player changes their mind.
            if (this.unfit && !this.saved) this.teamNames.askLater(this.data.current);
            if (this.first && !this.saved) {
                this.teamNames
                    .keepDefault()
                    .catch(this.crashReports.reportRejection('TeamNameDialog.keepDefault'));
            }
        });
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

    /** Save the draft, or say why not and hand focus back to the field. */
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
        // Renaming to the name it already has is a Cancel, not a write.
        if (!this.first && check.name === this.data.current) {
            this.dialogRef.close();
            return;
        }
        this.saving.set(true);
        try {
            const result = await this.teamNames.rename(check.name);
            if (!result.ok) return;
            this.saved = true;
            this.dialogRef.close(result.name);
        } catch (error) {
            this.saveFailed.set(true);
            this.crashReports.reportRejection('TeamNameDialog.rename')(error);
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
 * Open the dialog over the current name. `closed` emits the saved name, if
 * any. The one-time prompt and the unfit one open unasked on arrival in the
 * square, so each is a prompt (`ConfirmGrace`): an A still held from the walk in must not
 * answer it.
 */
export function openTeamNameDialog(
    dialogService: DialogService,
    data: TeamNameDialogData,
): DialogRef<TeamNameDialogResult, TeamNameDialogComponent> {
    return dialogService.open<TeamNameDialogComponent, TeamNameDialogData, TeamNameDialogResult>(
        TeamNameDialogComponent,
        { data },
        { prompt: data.mode !== 'rename' },
    );
}
