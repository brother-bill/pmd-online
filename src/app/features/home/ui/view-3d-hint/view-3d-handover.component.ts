import { ChangeDetectionStrategy, Component, computed, effect, inject, viewChild, type ElementRef } from '@angular/core';
import { LibSpinnerComponent } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { HOME_3D_WALK } from '../../config/home-3d-walk.config';
import { View3dHandoverService } from '../../services/view-3d-handover.service';

/**
 * The held picture of a Decorate swap in 3D (`View3dHandoverService`, owner
 * playtest 2026-11-29): the outgoing view's last frame where its canvas
 * stood, dimmed, with the game's loading indicator (ngx-ui's spinner and the
 * loading curtain's own "Loading…", from the curtain's half second on), until
 * the incoming 3D view has drawn. Then it fades off that view, or is gone at
 * once under reduced motion (a plain cut, the indicator unchanged).
 *
 * A canvas sibling at `--pmd-z-view-handover`, over the docked editor's
 * full view, which comes up underneath it. While it holds it takes every
 * pointer (the service takes the keys); while it lifts it takes none, as
 * the view under it is the player's again. The picture is decorative
 * (`aria-hidden`); the status line is the one live region, as the curtain's
 * is.
 *
 * Screen space, unmagnified by anything above it: one font size off
 * `--ui-magnification` on the host, `em` for the rest (ui-scale.config.ts).
 */
@Component({
    selector: 'app-view-3d-handover',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibSpinnerComponent],
    template: `
        @if (handover.hold(); as hold) {
            <div class="hold" data-testid="view-3d-handover"
                [class.lifting]="hold.phase === 'lifting'"
                [class.reduced]="hold.reducedMotion"
                [style.--hold-lift-ms]="liftMs + 'ms'">
                <div class="freeze"
                    [style.left.px]="hold.rect?.left ?? 0"
                    [style.top.px]="hold.rect?.top ?? 0"
                    [style.width]="hold.rect ? hold.rect.width + 'px' : '100%'"
                    [style.height]="hold.rect ? hold.rect.height + 'px' : '100%'">
                    <div #picture class="picture" aria-hidden="true"></div>
                    <div class="dim" aria-hidden="true"></div>
                    <div class="status" role="status">
                        @if (line(); as text) {
                            <lib-spinner class="spinner" [diameter]="28" [strokeWidth]="3" aria-hidden="true" />
                            <p class="line">{{ text }}</p>
                        }
                    </div>
                </div>
            </div>
        }
    `,
    styles: [`
        :host {
            display: contents;
            font-size: max(12px, calc(12px * var(--ui-magnification, 3)));
        }
        .hold {
            position: fixed;
            inset: 0;
            z-index: var(--pmd-z-view-handover);
            /* Input is ignored while the picture is held. */
            pointer-events: auto;
            font-size: max(12px, calc(12px * var(--ui-magnification, 3)));
        }
        .hold.lifting {
            pointer-events: none;
            animation: view-3d-handover-lift var(--hold-lift-ms) ease-out forwards;
        }
        .freeze {
            position: absolute;
            overflow: hidden;
            background: #000;
        }
        .picture,
        .dim {
            position: absolute;
            inset: 0;
        }
        /* The copied canvas fills the box it was read from. */
        .picture > canvas {
            display: block;
            width: 100%;
            height: 100%;
        }
        .dim {
            background: rgba(0, 0, 0, 0.45);
            animation: view-3d-handover-dim 200ms ease-out both;
        }
        .reduced .dim {
            animation: none;
        }
        .status {
            position: absolute;
            inset: 0;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            gap: 0.75em;
            color: #fff;
            font-family: var(--ui-font-family);
            text-align: center;
        }
        .spinner {
            color: var(--pmd-gold-bright, #ffe08a);
        }
        .line {
            margin: 0;
            font-size: 1em;
            line-height: 1.2;
            text-shadow: 0 0.1em 0.2em #000;
        }
        @keyframes view-3d-handover-dim {
            from { opacity: 0; }
            to { opacity: 1; }
        }
        @keyframes view-3d-handover-lift {
            from { opacity: 1; }
            to { opacity: 0; }
        }
    `],
})
export class View3dHandoverComponent {
    protected readonly handover = inject(View3dHandoverService);
    private readonly trans = inject(TranslationService);
    private readonly picture = viewChild<ElementRef<HTMLElement>>('picture');
    protected readonly liftMs = HOME_3D_WALK.handoverLiftMs;

    /** The curtain's status copy, once the hold is past the curtain's half second; none while lifting. */
    protected readonly line = computed(() => {
        const hold = this.handover.hold();
        if (!hold || hold.phase !== 'holding' || !hold.indicator) return null;
        const value = this.trans.instant(`story.loading.status.${hold.slow ? 'slow' : 'loading'}`);
        return typeof value === 'string' ? value : null;
    });

    constructor() {
        // The copied picture is a canvas element of its own: put it in the
        // box as it is, rather than encoding it to an image first.
        effect(() => {
            const box = this.picture()?.nativeElement;
            const frame = this.handover.hold()?.frame ?? null;
            if (!box) return;
            if (!frame) box.replaceChildren();
            else if (box.firstChild !== frame) box.replaceChildren(frame);
        });
    }
}
