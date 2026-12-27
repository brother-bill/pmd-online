import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { LibGameButtonDirective, LibGameDragHandleDirective, LibToolTipDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { HudIconComponent } from '../../../../shared/components/hud-icon/hud-icon.component';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { OrdersPanel } from './orders-panel';

/**
 * The order slips' two handles, the chat's own (`libGameDragHandle`): Move,
 * and the Resize grip at the top-right corner. A drag moves or sizes the
 * slips; a press grabs them, and then the arrows, the d-pad or the stick
 * do, A or Enter drops them and B or Escape puts them back. The arrows work
 * on a focused handle without a grab too.
 */
@Component({
    selector: 'app-orders-panel-handles',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [HudIconComponent, LibGameButtonDirective, LibGameDragHandleDirective, LibToolTipDirective],
    template: `
        <button
            type="button"
            libGameBtn [variant]="variant()" class="handle move"
            libGameDragHandle mode="move"
            [step]="step"
            [largeStep]="largeStep"
            [aria-label]="t('story.restaurant.hud.slips.move')"
            [libTooltip]="t('story.restaurant.hud.slips.moveHint')" libTooltipPassEscape
            (mousedown)="$event.preventDefault()"
            (pointerdown)="onPointer($event, true)"
            (pointerup)="onPointer($event, false)"
            (pointercancel)="onPointer($event, false)"
            (dragStart)="panel().dragStart('move')"
            (dragMove)="panel().dragMove($event, pointer)"
            (dragEnd)="panel().dragEnd($event)">
            <app-hud-icon name="move" />
        </button>
        @if (resizable()) {
            <button
                type="button"
                libGameBtn [variant]="variant()" class="handle resize"
                libGameDragHandle mode="resize"
                [step]="step"
                [largeStep]="largeStep"
                [aria-label]="t('story.restaurant.hud.slips.resize')"
                [libTooltip]="t('story.restaurant.hud.slips.resizeHint')" libTooltipPassEscape
                (mousedown)="$event.preventDefault()"
                (pointerdown)="onPointer($event, true)"
                (pointerup)="onPointer($event, false)"
                (pointercancel)="onPointer($event, false)"
                (dragStart)="panel().dragStart('resize')"
                (dragMove)="panel().dragMove($event, pointer)"
                (dragEnd)="panel().dragEnd($event)">
                <app-hud-icon name="resize" />
            </button>
        }
    `,
    styles: [
        `
            :host {
                display: contents;
            }
            /* The host sets the two sizes: design px on a computer, real px on a phone. */
            .handle {
                /* The HUD around them lets the mouse through to the room. */
                pointer-events: auto;
                flex: none;
                box-sizing: border-box;
                width: var(--slip-tool-w, 40px);
                height: var(--slip-tool-h, 40px);
                min-height: 0;
                padding: 0;
                --hud-icon-size: var(--slip-tool-icon, 20px);
            }
            /* Ink on the slip's own paper, at rest, under the pointer and held. */
            .handle[data-variant='ghost'] {
                --lib-game-btn-color: #282018;
                --lib-game-btn-bg-hover: #f0d898;
                --lib-game-btn-bg-active: #e8b030;
                --lib-game-btn-bg-selected: #e8b030;
                --lib-game-btn-bg-selected-hover: #e8b030;
                color: #282018;
            }
        `,
    ],
})
export class OrdersPanelHandlesComponent {
    private readonly trans = inject(TranslationService);
    readonly panel = input.required<OrdersPanel>();
    /** `ghost` on a phone's slip, whose paper they are drawn on; the everyday button over the room. */
    readonly variant = input<'secondary' | 'ghost'>('secondary');
    /** Whether there is a size to change now: a slip folded to its head has none. */
    readonly resizable = input(true);
    protected readonly step = BALANCE.chatFloat.stepPx;
    protected readonly largeStep = BALANCE.chatFloat.largeStepPx;
    /** A pointer is pressed on a handle, so the drag is a pointer's and not a step's (as the chat tells them apart). */
    protected pointer = false;

    protected onPointer(event: PointerEvent, down: boolean): void {
        this.pointer = down && event.button === 0 && event.isPrimary !== false;
    }

    protected t(key: string): string {
        const value = this.trans.instant(key);
        return typeof value === 'string' ? value : key;
    }
}
