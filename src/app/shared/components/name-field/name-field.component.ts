import { ChangeDetectionStrategy, Component, booleanAttribute, input, model, output, viewChild } from '@angular/core';
import type { ElementRef } from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { injectText } from '../../../core/services/i18n/inject-text';
import { ChatKeyboardComponent } from '../chat-keyboard/chat-keyboard.component';
import { injectFieldKeys } from '../chat-keyboard/field-keys';

/**
 * A name to type, in a dialog's `<form>`: a Pokémon's nickname, the team's
 * name, the player's own, and the team name typed again to erase a save.
 *
 * - **Keyboard:** a labelled native input, so Enter submits the form. `error`
 *   is printed under the field and tied to it (`aria-describedby`,
 *   `aria-invalid`; WCAG 3.3.1), never color alone.
 * - **Pad:** A on the field, or the Keyboard button, brings up the on-screen
 *   keys (`injectFieldKeys`): B puts them away and not the dialog.
 * - **Touch:** an ordinary input, so the device's own keyboard comes up.
 *
 * What a name may be, when its refusal is shown and what Save does are the
 * dialog's. One that refuses a name on Save calls `closeKeys()` and `focus()`.
 *
 * It draws no box: its parts are items of the form's own column, so the form
 * sets the gap. Real px, for a dialog's pane (screen space).
 */
@Component({
    selector: 'app-pmd-name-field',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, ChatKeyboardComponent],
    template: `
        <label class="label" [for]="fieldId()">{{ label() }}</label>
        <input
            #field
            class="field"
            type="text"
            autocomplete="off"
            spellcheck="false"
            [id]="fieldId()"
            [attr.autocapitalize]="anyCase() ? 'off' : null"
            [attr.cdkFocusInitial]="focusFirst() ? '' : null"
            [attr.maxlength]="max()"
            [value]="text()"
            [attr.placeholder]="placeholder() || null"
            [readOnly]="keys.open() !== null || busy()"
            [attr.aria-invalid]="!!error() || null"
            [attr.aria-describedby]="(hint() ? fieldId() + '-hint ' : '') + fieldId() + '-error'"
            (input)="text.set(field.value)"
            (click)="keys.fieldClicked('name')" />
        @if (hint()) {
        <p class="note" [id]="fieldId() + '-hint'">{{ hint() }}</p>
        }
        <p class="error" [id]="fieldId() + '-error'" aria-live="polite">
            @if (error(); as why) {
            <span aria-hidden="true">✖</span> {{ why }}
            }
        </p>
        <button
            type="button"
            libGameBtn variant="secondary" class="small keyboard-toggle"
            [attr.aria-expanded]="keys.open() !== null"
            (click)="keys.toggle('name')">
            {{ t(keys.open() ? hideKeysKey() : showKeysKey()) }}
        </button>
        @if (keys.open()) {
        <div #keysBox class="keys">
            <app-chat-keyboard
                [(text)]="text"
                [maxChars]="max()"
                [padNav]="false"
                [sendLabel]="sendLabel()"
                (send)="send.emit()" />
        </div>
        }
    `,
    styles: [
        `
            :host {
                display: contents;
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
                   the café sign field's measurement. */
                border: 1px solid var(--pmd-control-edge);
                background: var(--pmd-field-fill);
                color: inherit;
                font: inherit;
                font-size: 14px;
                line-height: 1.3;
            }

            .field[aria-invalid='true'] {
                border-color: var(--pmd-error);
            }

            .note,
            .error {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), 11px);
                line-height: 1.35;
            }

            .error {
                min-height: 1.35em;
                color: var(--pmd-error);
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
        `,
    ],
})
export class PmdNameFieldComponent {
    protected readonly t = injectText();

    /** What is typed. Every keystroke, and every on-screen key. */
    readonly text = model('');
    /** The input's id; the hint's and the error's are it with `-hint` and `-error`. */
    readonly fieldId = input.required<string>();
    readonly label = input.required<string>();
    readonly max = input.required<number>();
    /** The name there is without one: a species, the default team. */
    readonly placeholder = input('');
    /** One line under the field: how many letters, and what a name may be. */
    readonly hint = input('');
    /** Why the name is refused, already in words; empty while it is not. */
    readonly error = input('');
    /** The name is being written: nothing can be typed. */
    readonly busy = input(false);
    /** What the on-screen keys' last key says: what the form's own button does. */
    readonly sendLabel = input.required<string>();
    /** The Keyboard button's words, for a dialog that writes them its own way. */
    readonly showKeysKey = input('story.team_name.keyboard');
    readonly hideKeysKey = input('story.team_name.hideKeyboard');
    /** The dialog opens with focus here. */
    readonly focusFirst = input(false, { transform: booleanAttribute });
    /** Capitals do not count: a phone's keyboard does not start with one. */
    readonly anyCase = input(false, { transform: booleanAttribute });
    /** The on-screen keys' last key. */
    readonly send = output<void>();

    private readonly field = viewChild<ElementRef<HTMLInputElement>>('field');
    private readonly keysBox = viewChild<ElementRef<HTMLElement>>('keysBox');
    protected readonly keys = injectFieldKeys<'name'>({ box: this.keysBox, focus: () => this.focus() });

    focus(): void {
        this.field()?.nativeElement.focus();
    }

    /** Put the on-screen keys away, with focus back on the field. */
    closeKeys(): void {
        this.keys.close();
    }
}
