import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { AppUpdateService } from '../../../../core/services/app-update/app-update.service';

/**
 * "A new version of PMD Online is ready" (2026-10-28): the service worker
 * downloaded a newer deploy, and the tab is still on the one it booted.
 * Reload now, or Later (the next load is the new build either way).
 *
 * A toast, not a dialog: it never takes focus or input, because it can land
 * mid-dungeon, and nothing reloads until the player says so. `role="status"`
 * announces it without moving a screen reader. Tab and touch reach its
 * buttons; a pad player meets it again at the next load, which is the new
 * build regardless, so it claims no pad button from the game.
 *
 * Screen space, outside every canvas box: `--ui-font-scale` is the `:root`
 * 1 here, so it magnifies the chat widget's way (ui-scale.config.ts): ONE
 * font size off `--ui-magnification` on the host, `em` for every other
 * length, real px only for the screen-edge margins (with their safe-area
 * insets, physical lengths) and the 24px tap floor. An explicit line-height.
 * Bottom left, clear of the boot notice (bottom centre) and the connection
 * banner (top).
 */
@Component({
    selector: 'app-update-prompt',
    standalone: true,
    imports: [LibGameButtonDirective],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (updates.prompting()) {
        <div class="toast" role="status" data-nosnippet data-screen-notice-avoid>
            <p class="title">{{ t('app_update.title') }}</p>
            <p class="description">{{ t('app_update.description') }}</p>
            <div class="actions">
                <button type="button" libGameBtn class="action" (click)="updates.reload()">
                    {{ t('app_update.reload') }}
                </button>
                <button type="button" libGameBtn variant="secondary" class="action" (click)="updates.later()">
                    {{ t('app_update.later') }}
                </button>
            </div>
        </div>
        }
    `,
    styles: [
        `
            :host {
                font-size: max(12px, calc(12px * var(--ui-magnification, 3)));
            }

            .toast {
                position: fixed;
                left: max(12px, env(safe-area-inset-left));
                bottom: max(12px, env(safe-area-inset-bottom));
                z-index: var(--pmd-z-banner);
                box-sizing: border-box;
                width: min(28em, 92vw);
                padding: 0.85em 1em;
                /* The rejoin banner's panel (WCAG 1.4.11 for the edge). */
                border: max(1px, 0.08em) solid rgba(255, 255, 255, 0.5);
                border-radius: 0.5em;
                background: var(--pmd-panel-bg);
                color: #fff;
                line-height: 1.2;
                /* Only its two buttons take clicks: it can sit over a corner
                   of the HUD for as long as the player leaves it there. */
                pointer-events: none;
            }

            .title {
                margin: 0 0 0.35em;
                font-size: 1.15em;
                color: var(--pmd-gold);
            }

            .description {
                margin: 0 0 0.65em;
                font-size: 1em;
            }

            .actions {
                display: flex;
                gap: 0.65em;
            }

            .action {
                pointer-events: auto;
                font-size: 1em;
                /* A tap target, not only a click one (WCAG 2.5.8). */
                min-height: 24px;
            }
        `,
    ],
})
export class AppUpdatePromptComponent {
    protected readonly updates = inject(AppUpdateService);
    private readonly trans = inject(TranslationService);

    protected t(key: string): string {
        return String(this.trans.instant(key));
    }
}
