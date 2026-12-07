import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    ElementRef,
    inject,
    input,
    model,
    output,
    signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Grid, GridCell, GridCellWidget, GridRow } from '@angular/aria/grid';
import { LibGameButtonDirective, LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { BALANCE } from '../../../../shared/config/balance.config';
import { virtualStickDeflected } from '../../../../shared/lib/input/virtual-pad';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';

const PAD = {
    chatKeyUp: { button: LibGamepadButton.DPAD_UP, key: 'ArrowUp' },
    chatKeyDown: { button: LibGamepadButton.DPAD_DOWN, key: 'ArrowDown' },
    chatKeyLeft: { button: LibGamepadButton.DPAD_LEFT, key: 'ArrowLeft' },
    chatKeyRight: { button: LibGamepadButton.DPAD_RIGHT, key: 'ArrowRight' },
    chatKeyPick: { button: LibGamepadButton.A, key: 'Enter' },
} as const;

type EditKey = 'backspace' | 'space' | 'shift' | 'symbols' | 'send';

/** Pad navigation feeds the same Aria grid as keyboard navigation. */
@Component({
    selector: 'app-chat-keyboard',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, Grid, GridRow, GridCell, GridCellWidget],
    template: `
        <p class="hint">{{ hint() }}</p>
        <div ngGrid [disabled]="disabled()" [attr.aria-label]="t('title')">
            @for (row of rows(); track $index) {
                <div ngGridRow class="key-row">
                    @for (character of row; track $index) {
                        <span ngGridCell><button ngGridCellWidget type="button" libGameBtn variant="secondary"
                            [disabled]="disabled()"
                            (click)="append(character)">{{ character }}</button></span>
                    }
                </div>
            }
            @for (row of editRows; track $index) {
                <div ngGridRow class="key-row edit-row">
                    @for (key of row; track key) {
                        <span ngGridCell><button ngGridCellWidget type="button" libGameBtn variant="secondary"
                            [disabled]="disabled()"
                            [attr.data-edit-key]="key"
                            [attr.aria-pressed]="key === 'shift' ? shifted() : key === 'symbols' ? symbols() : null"
                            (click)="edit(key)">{{ key === 'send' && sendLabel() ? sendLabel() : t(key) }}</button></span>
                    }
                </div>
            }
        </div>
    `,
    styles: [`
        :host { display: block; width: 100%; max-width: 32em; margin-inline: auto; }
        .hint { margin: 0 0 0.3em; font-size: 0.85em; }
        .key-row { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 0.2em; margin-bottom: 0.2em; }
        .edit-row { grid-template-columns: repeat(3, minmax(0, 1fr)); }
        .lib-game-btn { width: 100%; min-width: 0; min-height: 44px; padding: 0.25em; font: inherit; line-height: 1.25; overflow-wrap: anywhere; }
        [aria-pressed="true"] { color: var(--pmd-gold, #ffd76a); border-color: currentColor; }
    `],
})
export class ChatKeyboardComponent {
    readonly text = model('');
    readonly disabled = input(false);
    /** The longest text the keys will type — Team Talk's cap unless the host field says otherwise. */
    readonly maxChars = input<number>(BALANCE.chatMaxChars);
    /** What the send key says, already translated — "Send" unless the host field says otherwise. */
    readonly sendLabel = input<string>('');
    /**
     * Drive the grid from the pad here. Off inside a `DialogService` dialog:
     * there the dialog's own bridge forwards the d-pad to the grid (an arrow
     * owner) and A clicks the focused key, so a second driver would move
     * two keys a press.
     */
    readonly padNav = input(true);
    readonly send = output<void>();
    protected readonly shifted = signal(false);
    protected readonly symbols = signal(false);
    protected readonly editRows: readonly (readonly EditKey[])[] = [
        ['backspace', 'space', 'shift'], ['symbols', 'send'],
    ];
    protected readonly rows = computed(() => {
        const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
        const characters = this.symbols()
            ? Array.from('.,!?\'"-_:;/@#$%&*()+={}[]<>áéíóúñü¿¡€')
            : Array.from(this.shifted() ? alphabet.toUpperCase() : alphabet);
        const rows: string[][] = [];
        for (let i = 0; i < characters.length; i += 6) rows.push(characters.slice(i, i + 6));
        return rows;
    });

    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly pad = inject(LibGamepadService);
    private readonly inputDevice = inject(InputDeviceService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly trans = inject(TranslationService);
    private stickDirection = '';

    private padRegistered = false;

    constructor() {
        afterNextRender(() => {
            if (!this.padNav()) return;
            for (const [action, binding] of Object.entries(PAD)) {
                this.pad.registerAction(action, { gamepad: { buttons: [binding.button] } });
            }
            this.padRegistered = true;
        });
        this.pad.buttonEvents().pipe(takeUntilDestroyed()).subscribe(event => {
            if (event.type !== 'down' || this.disabled() || !this.padNav()) return;
            const binding = PAD[event.action as keyof typeof PAD];
            if (binding) this.navigate(binding.key);
        });
        // One step per deliberate stick deflection; d-pad holds use the
        // gamepad service's own repeat. No second poller or repeat timer.
        // Not the on-screen stick: the touch deck already makes its push a
        // d-pad step, and one flick was two keys (#5850).
        this.pad.analog().pipe(takeUntilDestroyed()).subscribe(({ leftStick: { x, y } }) => {
            const direction = Math.max(Math.abs(x), Math.abs(y)) < BALANCE.chatKeyboardStickThreshold
                ? ''
                : Math.abs(x) > Math.abs(y)
                  ? x > 0 ? 'ArrowRight' : 'ArrowLeft'
                  : y > 0 ? 'ArrowDown' : 'ArrowUp';
            if (direction && direction !== this.stickDirection && !this.disabled() && this.padNav() && !virtualStickDeflected()) {
                this.navigate(direction);
            }
            this.stickDirection = direction;
        });
        afterNextRender(() => {
            if (!this.disabled()) this.firstKey()?.focus();
        });
        this.destroyRef.onDestroy(() => {
            if (!this.padRegistered) return;
            for (const action of Object.keys(PAD)) this.pad.unregisterAction(action);
        });
    }

    private firstKey(): HTMLButtonElement | null {
        return this.host.nativeElement.querySelector('button');
    }

    private navigate(key: string): void {
        const active = this.host.nativeElement.ownerDocument.activeElement;
        const target = active instanceof HTMLButtonElement && this.host.nativeElement.contains(active)
            ? active : this.firstKey();
        if (!target) return;
        target.focus();
        if (key === 'Enter') target.click();
        else target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    }

    protected append(character: string): void {
        if (!this.disabled() && this.text().length + character.length <= this.maxChars()) {
            this.text.update(text => text + character);
        }
    }

    protected edit(key: EditKey): void {
        if (this.disabled()) return;
        switch (key) {
            case 'backspace': this.text.update(text => Array.from(text).slice(0, -1).join('')); break;
            case 'space': this.append(' '); break;
            case 'shift': this.shifted.update(value => !value); break;
            case 'symbols': this.symbols.update(value => !value); break;
            case 'send': this.send.emit(); break;
        }
    }

    protected t(key: string): string {
        return this.trans.instant(`story.chat.keyboard.${key}`) as string;
    }

    /**
     * The keys line for the device the player last USED (`InputDeviceService`):
     * the d-pad and A/B on a pad, the arrows and Enter on a keyboard, a tap on
     * touch. Never the pad's presence: a controller left beside the mouse
     * must not put "A: choose" over a keyboard player's keys.
     */
    protected hint(): string {
        return this.inputDevice.choose(this.t('hintKeys'), this.t('hintPad'), this.t('hintTouch'));
    }
}
