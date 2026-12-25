import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonActionService } from '../../services/dungeon-action.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { bufferedActionLabel } from '../../lib/turn-system/buffered-action';
import { translateLine } from '../../../../shared/lib/log-line/log-line';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

/**
 * The buffered action, on screen (owner, 2026-10-06: "it would be nice to
 * know when you're buffering something and if we can cancel out of it").
 *
 * A menu pick made while no prompt is open waits for the next one
 * (`DungeonActionService.buffered`). Until this existed the player had no way
 * to see that — a queued move looked exactly like a game that had stopped
 * listening. This chip sits in the HUD's right rail beside the turn clock
 * and says what is queued and that it runs when the turn opens.
 *
 * Cancelling is one input on every device: the chip itself is a button (a
 * tap, a click, Enter on it), and Esc / pad B with the ground menu closed
 * cancel it too (`DungeonGroundMenuComponent`, which owns those bindings).
 * Since 2026-12-06 any other input cancels it as well, a walk key or the
 * Wait chord included (`BufferedActionCancel`). A cancel spends nothing,
 * and the combat log says it ("… was canceled."). It races the prompt
 * safely: whichever reaches the slot first wins (see the service), so the
 * action either runs or is canceled, never both.
 *
 * Screen readers hear it through a polite live region that is always in the
 * DOM (a region inserted with its text is not announced): "queued" when a
 * pick parks, "cancelled" when the player takes it back, and nothing when it
 * simply runs — the move itself is the news then.
 */
@Component({
    imports: [LibGameButtonDirective],
    selector: 'app-buffered-action',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (label(); as action) {
        <button
            type="button"
            libGameBtn variant="secondary" class="buffer-chip"
            [attr.aria-label]="t('dungeon.hud.buffer.aria', { action })"
            (click)="cancel()">
            <span class="buffer-title">{{ t('dungeon.hud.buffer.title', { action }) }}</span>
            <span class="buffer-hint">{{ t('dungeon.hud.buffer.when') }}</span>
            <span class="buffer-hint">{{ cancelHint() }}</span>
        </button>
        }
        <div class="sr-only" role="status" aria-live="polite">{{ said() }}</div>
    `,
    styles: [
        `
            @use './dungeon-hud-chrome' as chrome;

            :host {
                display: block;
                pointer-events: none;
            }

            /* A panel of the dungeon HUD's family (#3114), its frame dashed
               and gold: a queued move is a promise, not a fact yet. The
               button paints the panel itself, so it is never a white wash
               over the floor. The rail is pointer-events: none so it never
               eats a click meant for the world; the chip re-enables them
               for itself. Gold on the panel over a white floor is 9.8:1,
               the hint's white 13.9:1 (ui-colours.config.spec.ts). */
            .buffer-chip {
                @include chrome.panel-frame;
                border-style: dashed;
                border-color: var(--pmd-gold-bright);
                pointer-events: auto;
                display: flex;
                flex-direction: column;
                align-items: stretch;
                gap: 2px;
                width: 100%;
                min-height: 24px;
                padding: 4px 8px;
                text-align: left;
                cursor: pointer;
                /* Explicit, never normal: the names in the title come from
                   the registries and the hint carries a middle dot, both of
                   which can fall back to a taller face. */
                line-height: 1.3;
            }

            .buffer-title {
                color: var(--pmd-gold-bright);
                font-size: calc(11px * var(--ui-font-scale, 1));
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }

            .buffer-hint {
                color: var(--dhud-text);
                font-size: calc(9px * var(--ui-font-scale, 1));
            }

            .sr-only {
                position: absolute;
                width: 1px;
                height: 1px;
                padding: 0;
                margin: -1px;
                overflow: hidden;
                clip: rect(0, 0, 0, 0);
                white-space: nowrap;
                border: 0;
            }
        `,
    ],
})
export class BufferedActionIndicatorComponent {
    private readonly actions = inject(DungeonActionService);
    private readonly trans = inject(TranslationService);
    private readonly inputDevice = inject(InputDeviceService);

    /** What the live region says now. */
    protected readonly said = signal('');

    /** The buffered action's name in the active language, or null. */
    protected readonly label = computed(() => {
        const action = this.actions.buffered();
        return action ? this.line(action) : null;
    });

    constructor() {
        // A cancel from before this chip was drawn has been said already.
        let heardCancel = untracked(() => this.actions.cancelled())?.seq ?? 0;
        effect(() => {
            const buffered = this.actions.buffered();
            const cancelled = this.actions.cancelled();
            if (cancelled && cancelled.seq !== heardCancel) {
                heardCancel = cancelled.seq;
                this.said.set(this.t('dungeon.hud.buffer.announce-cancelled', { action: this.line(cancelled.action) }));
                return;
            }
            this.said.set(buffered ? this.t('dungeon.hud.buffer.announce-queued', { action: this.line(buffered) }) : '');
        });
    }

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }

    /** Read at render (a method) so the device switch and a language switch both re-read it. */
    protected cancelHint(): string {
        return this.inputDevice.choose(
            this.t('dungeon.hud.buffer.cancel-hint.keyboard'),
            this.t('dungeon.hud.buffer.cancel-hint.gamepad'),
            this.t('dungeon.hud.buffer.cancel-hint.touch'),
        );
    }

    protected cancel(): void {
        this.actions.cancelBuffered();
    }

    private line(action: Parameters<typeof bufferedActionLabel>[0]): string {
        return translateLine(bufferedActionLabel(action), (key, params) => this.t(key, params));
    }
}
