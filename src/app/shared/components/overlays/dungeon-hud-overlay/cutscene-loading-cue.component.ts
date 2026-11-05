import { ChangeDetectionStrategy, Component, effect, inject, untracked } from '@angular/core';
import { LibSpinnerComponent } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { CutsceneLoadingCueService } from '../../../../core/services/scene/cutscene-loading-cue.service';
import { HudAnnouncerService } from './hud-announcer.service';

/**
 * "Loading scene…", over a boss cutscene that is waiting on its assets
 * (`CutsceneLoadingCueService`; owner playtest 2026-11-04). A small panel of
 * the HUD's family, top centre, with ngx-ui's spinner; the spinner keeps
 * turning, at half speed, under reduced motion (a stopped ring would read as
 * stalled), and the panel itself has no motion at all.
 *
 * The panel is `aria-hidden`: a screen reader hears it once, politely,
 * through the HUD's one live region (`HudAnnouncerService`) as it appears,
 * and nothing when it goes, since the scene's first line is the news then.
 * It takes no input and no pointer.
 */
@Component({
    selector: 'app-cutscene-loading-cue',
    standalone: true,
    imports: [LibSpinnerComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (cue.visible()) {
            <div class="cue" aria-hidden="true">
                <lib-spinner class="spinner" [diameter]="22" [strokeWidth]="3" />
                <span class="label">{{ t('dungeon.hud.cutscene_loading') }}</span>
            </div>
        }
    `,
    styles: [
        `
            @use './dungeon-hud-chrome' as chrome;

            /* Design space (inside .overlay-wrapper): raw 1920x1080 px,
               font sizes times --ui-font-scale. */
            :host {
                position: absolute;
                top: 0;
                left: 0;
                right: 0;
                display: flex;
                justify-content: center;
                pointer-events: none;
            }

            .cue {
                @include chrome.panel-frame;
                display: inline-flex;
                align-items: center;
                gap: 12px;
                /* Below the floor pill and its banner. */
                margin-top: 132px;
                padding: 10px 18px;
            }

            .spinner {
                color: var(--pmd-gold-bright, #ffe08a);
            }

            .label {
                font-size: calc(16px * var(--ui-font-scale, 1));
                line-height: chrome.$line-height;
                white-space: nowrap;
            }
        `,
    ],
})
export class CutsceneLoadingCueComponent {
    protected readonly cue = inject(CutsceneLoadingCueService);
    private readonly trans = inject(TranslationService);
    private readonly announcer = inject(HudAnnouncerService);

    constructor() {
        effect(() => {
            if (this.cue.visible()) untracked(() => this.announcer.announce(this.t('dungeon.hud.cutscene_loading')));
        });
    }

    protected t(key: string): string {
        return String(this.trans.instant(key));
    }
}
