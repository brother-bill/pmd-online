import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    computed,
    inject,
    signal,
    viewChild,
} from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import type { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { TeamNameService } from '../../../services/team/team-name.service';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { injectText } from '../../../../../core/services/i18n/inject-text';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdDialogFootRowDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-foot-row.directive';
import { PmdNameFieldComponent } from '../../../../../shared/components/name-field/name-field.component';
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
    imports: [LibGameButtonDirective, PmdDialogFootRowDirective, PmdDialogFrameComponent, PmdNameFieldComponent],
    template: `
        <app-pmd-dialog-frame [label]="title()">
            <h2 class="title" pmdDialogHeader>{{ title() }}</h2>
            <form class="form" novalidate (submit)="onSubmit($event)">
                <p class="body">{{ body() }}</p>
                <app-pmd-name-field
                    focusFirst
                    fieldId="pmd-team-name"
                    [label]="t('story.team_name.label')"
                    [max]="max"
                    [placeholder]="defaultName"
                    [hint]="hint()"
                    [error]="shownRefusal()"
                    [busy]="saving()"
                    [sendLabel]="t('story.team_name.save')"
                    [text]="draft()"
                    (textChange)="setDraft($event)"
                    (send)="onSubmit()" />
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
    protected readonly t = injectText();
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
    protected readonly saving = signal(false);
    /** The player has typed, or pressed Save: from here on a refusal is shown. */
    private readonly touched = signal(false);
    private readonly saveFailed = signal(false);
    private saved = false;

    private readonly field = viewChild.required(PmdNameFieldComponent);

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
        inject(DestroyRef).onDestroy(() => {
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

    /** Under the field: how many letters are in it, and what a name may be. */
    protected hint(): string {
        return `${this.t('story.team_name.count', { n: this.draft().trim().length, max: this.max })} · ${this.t('story.team_name.hint', { max: this.max })}`;
    }

    protected setDraft(value: string): void {
        this.draft.set(value);
        this.touched.set(true);
        this.saveFailed.set(false);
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
            this.field().closeKeys();
            this.field().focus();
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
