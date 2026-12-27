import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    computed,
    effect,
    inject,
    input,
    output,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import type { ElementRef } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { CAFE_NAME_DEFAULT_KEY, CAFE_NAME_REFUSAL_KEYS, checkCafeName } from '../../lib/kitchen/cafe-sign';
import { ChatKeyboardComponent } from '../../../multiplayer/ui/chat/chat-keyboard.component';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

let nextId = 0;

/**
 * The café's Sign field (doc 45 R18) — one labelled text input and a *Hang
 * the sign* button, in the planning panel's Tomorrow tab and the lobby's
 * Blueprint tab. It only EDITS a draft and says why a name would be refused
 * (`checkCafeName`, the same rule the machine applies to the host input);
 * what a committed name does is the parent's — a `sign` host input in
 * planning, a save write in the lobby.
 *
 * - **Keyboard:** a native text input; Enter hangs it. The reason a name is
 *   refused is printed under the field and tied to it with
 *   `aria-describedby` / `aria-invalid` (3.3.1), never colour alone.
 * - **Pad:** A on the field (or the Keyboard button) opens Team Talk's
 *   on-screen keyboard (`ChatKeyboardComponent`) under it. The dialog's own
 *   bridge drives the key grid (it is an arrow owner), and B closes the
 *   keyboard through an input claim rather than the whole dialog.
 * - **Touch:** the field is an ordinary input, so the device's own keyboard
 *   comes up; the on-screen one is still one tap away.
 * - `announce` puts the "the sign now reads…" line in this field's own live
 *   region — for the lobby, where nothing else would say it. In planning
 *   the café's announcer says it for every chef off the frame that hung it.
 */
@Component({
    selector: 'app-restaurant-sign-field',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, ChatKeyboardComponent],
    template: `
        <div class="sign">
            @if (editable()) {
                <label class="label" [for]="fieldId">{{ t('story.restaurant.sign.label') }}</label>
                <div class="field-row">
                    <input
                        #field
                        class="field"
                        type="text"
                        autocomplete="off"
                        spellcheck="false"
                        [id]="fieldId"
                        [value]="draft()"
                        [placeholder]="defaultName()"
                        [readOnly]="keyboardOpen()"
                        [attr.aria-invalid]="!!refusal() || null"
                        [attr.aria-describedby]="hintId + ' ' + errorId"
                        (input)="onInput($event)"
                        (click)="onFieldClick()"
                        (keydown.enter)="onEnter($event)" />
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="small"
                        [attr.aria-disabled]="!canHang() || null"
                        (click)="hang()">
                        {{ t('story.restaurant.sign.hang') }}
                    </button>
                </div>
                <p class="note" [id]="hintId">
                    <span [class.over]="count() > max">{{ t('story.restaurant.sign.count', { n: count(), max: max }) }}</span>
                    · {{ t('story.restaurant.sign.hint', { max: max }) }}
                    @if (hint()) {
                        {{ hint() }}
                    }
                </p>
                <p class="error" [id]="errorId">
                    @if (refusal(); as why) {
                        <span aria-hidden="true">✖</span> {{ why }}
                    }
                </p>
                <div class="row-actions">
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="small"
                        [attr.aria-expanded]="keyboardOpen()"
                        (click)="toggleKeyboard()">
                        {{ t(keyboardOpen() ? 'story.restaurant.sign.hideKeyboard' : 'story.restaurant.sign.keyboard') }}
                    </button>
                </div>
                @if (keyboardOpen()) {
                    <div #keys class="keys">
                        <app-chat-keyboard
                            [text]="draft()"
                            (textChange)="setDraft($event)"
                            [maxChars]="max"
                            [padNav]="false"
                            [sendLabel]="t('story.restaurant.sign.hang')"
                            (send)="hang()" />
                    </div>
                }
            } @else {
                <!-- Read-only (a guest's panel): a name, not a control. -->
                <p class="label">{{ t('story.restaurant.sign.label') }}</p>
                <p class="value">{{ shownName() }}</p>
                @if (hint()) {
                    <p class="note">{{ hint() }}</p>
                }
            }
            @if (announce()) {
                <p class="sr-only" role="status" aria-live="polite">{{ hungLine() }}</p>
            }
        </div>
    `,
    styles: [
        `
            .sign {
                display: flex;
                flex-direction: column;
                gap: 4px;
            }
            .label {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                line-height: 1.3;
            }
            .field-row,
            .row-actions {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 6px;
            }
            .field {
                flex: 1;
                box-sizing: border-box;
                /* Never wider than the row: 10em is, on a phone at the largest text. */
                min-width: min(10em, 100%);
                min-height: 32px;
                padding: 4px 8px;
                /* A colour, not --pmd-menu-border: that token is a
                   border-IMAGE value (url(...) 8), which makes a border
                   shorthand invalid, so the declaration was dropped and no
                   edge drawn. White at 0.5 is >= 4.6:1 against both the dialog
                   frame's navy and this element's own fill (WCAG 1.4.11);
                   --hud-panel-border, at 0.28, is only 2.5:1. */
                border: 1px solid rgba(255, 255, 255, 0.5);
                background: rgba(0, 0, 0, 0.35);
                color: inherit;
                font: inherit;
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                line-height: 1.3;
            }
            .field[aria-invalid='true'] {
                border-color: #ff9b8f;
            }
            .value {
                margin: 0;
                color: var(--pmd-gold);
                font-size: max(var(--ui-text-floor, 0px), calc(13px * var(--ui-font-scale, 1)));
                line-height: 1.3;
            }
            .note,
            .error {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.35;
            }
            .error {
                min-height: 1.35em;
                color: #ff9b8f;
            }
            .over {
                color: #ff9b8f;
            }
            .lib-game-btn.small {
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                padding: 6px 10px;
            }
            [aria-disabled='true'] {
                opacity: 0.5;
                cursor: default;
            }
            .keys {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
            }
            .sr-only {
                position: absolute;
                width: 1px;
                height: 1px;
                overflow: hidden;
                clip: rect(0 0 0 0);
                white-space: nowrap;
            }
        `,
    ],
})
export class RestaurantSignFieldComponent {
    private readonly trans = inject(TranslationService);
    private readonly dialogs = inject(DialogService);
    private readonly inputDevice = inject(InputDeviceService);

    /** The name hanging now — null for Spinda's own. */
    readonly name = input<string | null>(null);
    /** The host (or a solo player) edits; everyone else reads the sign. */
    readonly editable = input(true);
    /** One more line under the field: who the name is for. */
    readonly hint = input('');
    /** Say "the sign now reads…" here (see the class doc). */
    readonly announce = input(false);
    /** A name to hang, already trimmed — `''` for Spinda's own. */
    readonly commit = output<string>();

    protected readonly max = BALANCE.restaurant.run.signMaxChars;
    protected readonly fieldId = `pmd-sign-${nextId++}`;
    protected readonly hintId = `${this.fieldId}-hint`;
    protected readonly errorId = `${this.fieldId}-error`;

    protected readonly draft = signal('');
    protected readonly keyboardOpen = signal(false);
    private readonly field = viewChild<ElementRef<HTMLInputElement>>('field');
    private readonly keys = viewChild<ElementRef<HTMLElement>>('keys');
    private releaseClaim: (() => void) | null = null;

    protected readonly count = computed(() => Array.from(this.draft().trim()).length);
    private readonly check = computed(() => checkCafeName(this.draft()));
    protected readonly refusal = computed(() => {
        const check = this.check();
        return check.ok ? '' : this.t(CAFE_NAME_REFUSAL_KEYS[check.reason], { max: this.max });
    });
    /** A name that would land and is not the one already hanging. */
    protected readonly canHang = computed(() => {
        const check = this.check();
        return check.ok && check.name !== (this.name() ?? '');
    });
    protected readonly shownName = computed(() => this.name() ?? this.defaultName());
    protected readonly hungLine = signal('');

    constructor() {
        // A new sign went up (ours, or the host's on a guest's panel): the draft follows it.
        let first = true;
        effect(() => {
            const name = this.name();
            this.draft.set(name ?? '');
            if (first) {
                first = false;
                return;
            }
            untracked(() => this.hungLine.set(this.t('story.restaurant.sign.hung', { name: name ?? this.defaultName() })));
        });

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

    protected defaultName(): string {
        return this.t(CAFE_NAME_DEFAULT_KEY);
    }

    protected setDraft(value: string): void {
        this.draft.set(value);
    }

    protected onInput(event: Event): void {
        this.draft.set((event.target as HTMLInputElement).value);
    }

    /** A on the field (the pad's click) brings up the keys; a mouse or a finger types as usual. */
    protected onFieldClick(): void {
        if (this.inputDevice.device() === 'gamepad') this.keyboardOpen.set(true);
    }

    protected onEnter(event: Event): void {
        event.preventDefault();
        this.hang();
    }

    protected toggleKeyboard(): void {
        if (this.keyboardOpen()) this.closeKeyboard();
        else this.keyboardOpen.set(true);
    }

    protected hang(): void {
        if (!this.editable() || !this.canHang()) return;
        const check = this.check();
        if (!check.ok) return;
        this.commit.emit(check.name);
        this.closeKeyboard();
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
