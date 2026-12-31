import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective, LibGameDragHandleDirective, LibToolTipDirective, type LibGameDragEnd } from '@singularity/ngx-ui';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { BarSizer } from './bar-sizer';
import { HudAnnouncerService } from './hud-announcer.service';

/**
 * The handle on the bottom bar's left edge (owner, 2026-12-31): right makes
 * the bar narrower, left wider (`BarSizer`). It works as the log's handles
 * do: a drag, or a press and then the arrows, the d-pad or the stick, A or
 * Enter to keep it, B or Escape to put it back.
 *
 * Drawn as a small grip on the bar's own frame, so it takes no room. What a
 * pointer can press is wider, and reaches out of the bar, not over the cards.
 */
@Component({
    selector: 'app-dungeon-bar-handle',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, LibGameDragHandleDirective, LibToolTipDirective],
    template: `
        <button
            type="button"
            libGameBtn
            variant="ghost"
            class="bar-handle"
            data-hud-obstacle
            libGameDragHandle
            mode="resize"
            [step]="step"
            [largeStep]="largeStep"
            [aria-label]="t('dungeon.hud.bar.resize')"
            [libTooltip]="t('dungeon.hud.bar.hint')" libTooltipPosition="above" libTooltipPassEscape
            (mousedown)="$event.preventDefault()"
            (dragStart)="sizer().dragStart()"
            (dragMove)="sizer().dragMove($event)"
            (dragEnd)="onEnd($event)"><span class="grip" aria-hidden="true"></span></button>
    `,
    styles: [
        `
            :host {
                /* Out of the bar as far as the gutter lets it, and no further */
                --out: min(16px, calc(16 * var(--ui-real-px, 1px)));
                position: absolute;
                top: 50%;
                left: calc(-1 * var(--out));
                translate: 0 -50%;
                z-index: 1;
            }

            .bar-handle {
                pointer-events: auto;
                display: flex;
                align-items: center;
                justify-content: center;
                box-sizing: border-box;
                width: var(--ui-target-min, 24px);
                min-width: 0;
                height: max(var(--ui-target-min, 24px), 72px);
                min-height: 0;
                padding: 0;
                border: 0;
                cursor: ew-resize;
                --lib-game-btn-bg: transparent;
            }

            .grip {
                width: calc(5 * var(--ui-real-px, 1px));
                height: 60%;
                border: calc(1 * var(--ui-real-px, 1px)) solid var(--dhud-panel-bg);
                border-radius: 999px;
                background: var(--dhud-gem);
            }
        `,
    ],
})
export class DungeonBarHandleComponent {
    readonly sizer = input.required<BarSizer>();

    protected readonly step = BALANCE.chatFloat.stepPx;
    protected readonly largeStep = BALANCE.chatFloat.largeStepPx;

    private readonly trans = inject(TranslationService);
    private readonly announcer = inject(HudAnnouncerService);

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }

    protected onEnd(end: LibGameDragEnd): void {
        this.sizer().dragEnd(end);
        this.announcer.announce(this.t('dungeon.hud.bar.shown', { count: this.sizer().fit().shown }));
    }
}
