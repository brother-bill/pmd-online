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
import { PLAYER_NAME_LIMITS, checkPlayerName } from '@singularity/pmd-contracts';
import type { PlayerNameProblem } from '@singularity/pmd-contracts';
import { PlayerAliasService } from '../../../../../core/services/alias/player-alias.service';
import type { PlayerNameOutcome } from '../../../../../core/services/alias/player-alias.service';
import { DISPLAY_NAME_DIALOG } from '../../../../../core/dialogs/display-name.dialog';
import type { DisplayNameDialogData, DisplayNameDialogResult } from '../../../../../core/dialogs/display-name.dialog';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { InputDeviceService } from '../../../../../core/services/input/input-device.service';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdDialogFootRowDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-foot-row.directive';
import { checkNameText } from '../../../../../shared/lib/team/team-name';
import type { TeamNameCheck, TeamNameRefusal } from '../../../../../shared/lib/team/team-name';
import { ChatKeyboardComponent } from '../../../../multiplayer/ui/chat/chat-keyboard.component';

/** Literal keys, so `validate:story-keys` and `i18n-keys.spec.ts` see every reason. */
export const DISPLAY_NAME_REFUSAL_KEYS: Readonly<Record<TeamNameRefusal, string>> = {
    empty: 'story.settings.account.name.refusal.empty',
    long: 'story.settings.account.name.refusal.long',
    control: 'story.settings.account.name.refusal.control',
    filtered: 'story.settings.account.name.refusal.filtered',
};

/** `checkPlayerName`'s problems in the app rule's words. */
const PROBLEM_REFUSAL: Readonly<Record<PlayerNameProblem, TeamNameRefusal>> = {
    empty: 'empty',
    'too-long': 'long',
    control: 'control',
    filtered: 'filtered',
};

/**
 * `raw` as the name would be stored, or why not: the app's one name rule
 * (`checkNameText`, as the team name and nicknames) at api-time's length,
 * then pmd-contracts' `checkPlayerName`, the rule api-time runs, which also
 * refuses the bidirectional marks and lone surrogates the app rule lets
 * through. A name refused here is never sent.
 */
export function checkDisplayName(raw: string): TeamNameCheck {
    const local = checkNameText(raw, PLAYER_NAME_LIMITS.maxUnits);
    if (!local.ok) return local;
    const server = checkPlayerName(raw);
    return server.ok ? { ok: true, name: server.name } : { ok: false, reason: PROBLEM_REFUSAL[server.reason] };
}

/**
 * True when `alias` is a name the player chose rather than their pseudonym.
 * A chosen name passes `checkPlayerName`, so it is at most 12 units, and a
 * pseudonym never is (`Icy Muk #0000`, the shortest, is 13): the card's
 * `alias` alone tells the two apart.
 */
export function isChosenName(alias: string): boolean {
    return checkPlayerName(alias).ok;
}

/**
 * Settings → Account → Display name: choose the name other players see in
 * place of the account's pseudonym (`PUT /pmd/players/me/name`, through
 * `PlayerAliasService.setName`). Signed-in players only; the row that opens
 * it is not drawn otherwise.
 *
 * The nickname dialog's shape (`NicknameDialogComponent`):
 * - **Keyboard:** a native form. The input is labelled, Enter submits, and a
 *   refusal (the rule's, or the server's: the 429 that names the date of the
 *   next change, a 400, no connection) is printed under the field and tied to
 *   it with `aria-describedby` / `aria-invalid` (WCAG 3.3.1), never color
 *   alone. Save is never disabled: pressed with a bad name it says why and
 *   puts focus back in the field (3.3.3).
 * - **Pad:** A on the field (or the Keyboard button) opens Team Talk's
 *   on-screen keyboard under an input claim, so B closes the keys rather
 *   than the dialog.
 * - **Touch:** an ordinary input, so the device's own keyboard comes up.
 * - **Going back:** with a chosen name, "Use my name and number" sends
 *   `null` (always allowed by api-time; it spends none of the
 *   `changesPerWindow` and does not reset the window). The dialog says so
 *   in a note tied to that button (`pseudonymFree`): a player once pressed
 *   it believing it would cost a change, and under the old weekly rule it
 *   did not, but nothing said so. An empty field is a refusal, not a way
 *   back: choosing is rate-limited, so the way back is its own button.
 * - **The limit** is said from `PLAYER_NAME_LIMITS` (`changesPerWindow` in
 *   any `changeWindowHours`), and a 429 names the time from its
 *   `nextChangeAt`.
 * - **Other players** see the new name without a restart:
 *   `PlayerAliasService.nameChanged$` has Zosma's session renewed
 *   (`PartySessionService.renewWorldName`).
 *
 * Screen space (a CDK pane): real px, an explicit line-height on body text;
 * the heading's comes from styles.scss.
 */
@Component({
    selector: 'app-display-name-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFootRowDirective, PmdDialogFrameComponent, ChatKeyboardComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('story.settings.account.name.title')">
            <h2 class="title" pmdDialogHeader>{{ t('story.settings.account.name.title') }}</h2>
            <form class="form" novalidate (submit)="onSubmit($event)">
                <p class="body">{{ body }}</p>
                <label class="label" for="pmd-display-name">{{ t('story.settings.account.name.label') }}</label>
                <input
                    #field
                    id="pmd-display-name"
                    class="field"
                    type="text"
                    autocomplete="off"
                    spellcheck="false"
                    cdkFocusInitial
                    [attr.maxlength]="max"
                    [value]="draft()"
                    [readOnly]="keyboardOpen() || saving()"
                    [attr.aria-invalid]="!!shownError() || null"
                    aria-describedby="pmd-display-name-hint pmd-display-name-error"
                    (input)="onInput($event)"
                    (click)="onFieldClick()" />
                <p class="note" id="pmd-display-name-hint">
                    {{ t('story.settings.account.name.count', { n: count(), max: max }) }}
                    · {{ t('story.settings.account.name.hint', { max: max, count: changesPerWindow, hours: windowHours }) }}
                </p>
                <p class="error" id="pmd-display-name-error" aria-live="polite">
                    @if (shownError(); as why) {
                    <span aria-hidden="true">✖</span> {{ why }}
                    }
                </p>
                <button
                    type="button"
                    libGameBtn variant="secondary" class="small keyboard-toggle"
                    [attr.aria-expanded]="keyboardOpen()"
                    (click)="toggleKeyboard()">
                    {{ t(keyboardOpen() ? 'story.settings.account.name.hideKeyboard' : 'story.settings.account.name.keyboard') }}
                </button>
                @if (keyboardOpen()) {
                <div #keys class="keys">
                    <app-chat-keyboard
                        [text]="draft()"
                        (textChange)="setDraft($event)"
                        [maxChars]="max"
                        [padNav]="false"
                        [sendLabel]="t('story.settings.account.name.save')"
                        (send)="onSubmit()" />
                </div>
                }
                <!-- Inside the form rather than in the frame's footer slot:
                     projection reaches only the frame's direct children, and
                     Save has to be this form's submit button. -->
                <!-- Said before the button that does it, and tied to it: the
                     player who reached for it feared it would cost a change. -->
                <p class="note" id="pmd-display-name-free">{{ t('story.settings.account.name.pseudonymFree') }}</p>
                <div class="actions" appPmdDialogFootRow>
                    <button type="submit" libGameBtn variant="secondary" class="save" [attr.aria-busy]="saving() || null">
                        {{ t('story.settings.account.name.save') }}
                    </button>
                    @if (chosen) {
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="use-pseudonym"
                        aria-describedby="pmd-display-name-free"
                        (click)="usePseudonym()">
                        {{ t('story.settings.account.name.usePseudonym') }}
                    </button>
                    }
                    <button type="button" libGameBtn variant="secondary" class="dismiss" (click)="dialogRef.close()">
                        {{ t('story.settings.account.name.cancel') }}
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
export class DisplayNameDialogComponent {
    static readonly dialogKey = DISPLAY_NAME_DIALOG;

    private readonly trans = inject(TranslationService);
    private readonly dialogs = inject(DialogService);
    private readonly inputDevice = inject(InputDeviceService);
    private readonly aliases = inject(PlayerAliasService);
    protected readonly dialogRef = inject<DialogRef<DisplayNameDialogResult, DisplayNameDialogComponent>>(DialogRef);
    private readonly data = inject<DisplayNameDialogData>(DIALOG_DATA);

    protected readonly max = PLAYER_NAME_LIMITS.maxUnits;
    /** How many new names api-time accepts in any rolling `windowHours` (owner 2026-12-19: twice a day). */
    protected readonly changesPerWindow = PLAYER_NAME_LIMITS.changesPerWindow;
    protected readonly windowHours = PLAYER_NAME_LIMITS.changeWindowHours;
    /** The chosen name as stored; null when there is none. Other players see it, unless it is `data.unfit`. */
    protected readonly chosen = this.data.unfit ?? (isChosenName(this.data.current) ? this.data.current : null);
    protected readonly body = this.data.unfit
        ? this.t('story.settings.account.name.bodyUnfit', { name: this.data.unfit, shown: this.data.current })
        : this.t('story.settings.account.name.body');

    protected readonly draft = signal(this.data.unfit ? '' : (this.chosen ?? ''));
    protected readonly keyboardOpen = signal(false);
    protected readonly saving = signal(false);
    /** The player has typed, or pressed Save: from here on a refusal is shown. */
    private readonly touched = signal(false);
    /** What the server said about the last attempt, until the draft changes. */
    private readonly serverError = signal<string | null>(null);

    private readonly field = viewChild<ElementRef<HTMLInputElement>>('field');
    private readonly keys = viewChild<ElementRef<HTMLElement>>('keys');
    private releaseClaim: (() => void) | null = null;

    protected readonly count = computed(() => this.draft().trim().length);
    private readonly check = computed(() => checkDisplayName(this.draft()));
    protected readonly shownError = computed(() => {
        const server = this.serverError();
        if (server) return server;
        const check = this.check();
        if (check.ok || !this.touched()) return '';
        return this.t(DISPLAY_NAME_REFUSAL_KEYS[check.reason], { max: this.max });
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
        this.serverError.set(null);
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

    /** Use my name and number: the pseudonym again. */
    protected usePseudonym(): void {
        void this.send(null);
    }

    /** Send the draft, or say why not and hand focus back to the field. */
    async submit(): Promise<void> {
        if (this.saving()) return;
        this.touched.set(true);
        this.serverError.set(null);
        const check = this.check();
        if (!check.ok) {
            this.showErrorAtField();
            return;
        }
        // Saving the name it already has is a Cancel, not a request. An unfit one is api-time's to refuse.
        if (check.name === this.chosen && !this.data.unfit) {
            this.dialogRef.close();
            return;
        }
        await this.send(check.name);
    }

    private async send(name: string | null): Promise<void> {
        if (this.saving()) return;
        this.serverError.set(null);
        this.saving.set(true);
        let outcome: PlayerNameOutcome;
        try {
            outcome = await this.aliases.setName(name);
        } finally {
            this.saving.set(false);
        }
        if (outcome.ok) {
            this.dialogRef.close({ alias: outcome.alias.name });
            return;
        }
        this.serverError.set(this.refusalText(outcome));
        this.showErrorAtField();
    }

    /** The server's refusal in the player's words. */
    private refusalText(outcome: Exclude<PlayerNameOutcome, { ok: true }>): string {
        switch (outcome.reason) {
            case 'cooldown': {
                const date = this.formatDate(outcome.nextChangeAt);
                const limit = { count: this.changesPerWindow, hours: this.windowHours };
                return date
                    ? this.t('story.settings.account.name.cooldown', { ...limit, date })
                    : this.t('story.settings.account.name.cooldownNoDate', limit);
            }
            case 'invalid':
                return outcome.problem
                    ? this.t(DISPLAY_NAME_REFUSAL_KEYS[PROBLEM_REFUSAL[outcome.problem]], { max: this.max })
                    : this.t('story.settings.account.name.refusal.invalid');
            case 'rate-limited':
                return this.t('story.settings.account.name.rateLimited');
            case 'signed-out':
                return this.t('story.settings.account.name.signedOut');
            case 'failed':
                return this.t('story.settings.account.name.saveFailed');
        }
    }

    /** `nextChangeAt` as a date and time in the active language; null when it is not a time. */
    private formatDate(iso: string | null): string | null {
        if (!iso) return null;
        const at = Date.parse(iso);
        if (!Number.isFinite(at)) return null;
        const lang = this.trans.getCurrentLang() || undefined;
        try {
            return new Intl.DateTimeFormat(lang, { dateStyle: 'long', timeStyle: 'short' }).format(at);
        } catch {
            return new Intl.DateTimeFormat('en', { dateStyle: 'long', timeStyle: 'short' }).format(at);
        }
    }

    private showErrorAtField(): void {
        this.closeKeyboard();
        this.field()?.nativeElement.focus();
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

/** Open the dialog over Settings (the square opens it by its key). `closed` emits the new byline, if one was stored. */
export function openDisplayNameDialog(
    dialogService: DialogService,
    data: DisplayNameDialogData,
): DialogRef<DisplayNameDialogResult, DisplayNameDialogComponent> {
    return dialogService.open<DisplayNameDialogComponent, DisplayNameDialogData, DisplayNameDialogResult>(
        DisplayNameDialogComponent,
        { data },
    );
}
