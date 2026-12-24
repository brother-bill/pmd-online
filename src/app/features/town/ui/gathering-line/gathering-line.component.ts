import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { GatheringLineService } from '../../services/gathering-line.service';

/** The line's words: one key, in all three packs. */
export const GATHERING_LINE_KEY = 'story.hub.party_missions.gathering';

/**
 * "Gathering the party…" on the square while the gate waits for the party's
 * mission offers or a rescue claim read, before the handoff
 * (`GatheringLineService`, doc 66 §4). Small, in the top-left corner, so the
 * square and the story box at the bottom stay clear: the party starter may
 * still be asked which side quest the run advances.
 *
 * The status region is always in the page and empty when the line is down,
 * so a screen reader hears the words once, as they arrive (a region added
 * WITH its text is not reliably announced at all). Nothing in it changes
 * while it is up, so nothing is announced again. It takes no focus and no
 * pointer input: there is nothing to press.
 *
 * Screen space, a sibling of the canvas (ui-scale.config.ts): ONE font size
 * off `--ui-magnification` on the host, every other length in `em` off it.
 */
@Component({
    selector: 'app-gathering-line',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="line" role="status" data-testid="gathering-line" [class.shown]="gathering.visible()">
            @if (gathering.visible()) {
                <span class="text">{{ text() }}</span>
            }
        </div>
    `,
    styles: [
        `
            :host {
                font-size: max(12px, calc(12px * var(--ui-magnification, 3)));
            }

            .line {
                position: fixed;
                top: max(8px, 0.4em);
                /* Beside the chat where that has this corner (HUD_DOCK_TOP_START_VAR). */
                left: max(8px, 0.4em, calc(var(--hud-dock-top-start, 0px) + 8px));
                z-index: var(--pmd-z-banner);
                pointer-events: none;
            }

            .line.shown {
                max-width: min(24em, calc(100vw - 16px - var(--hud-dock-top-start, 0px)));
                padding: 0.4em 0.75em;
                border: max(1px, 0.08em) solid var(--pmd-info);
                border-radius: 0.5em;
                background: var(--pmd-panel-bg);
                color: #fff;
                font-family: var(--font-family-base);
            }

            .text {
                font-size: 1em;
                line-height: 1.3;
            }
        `,
    ],
})
export class GatheringLineComponent {
    protected readonly gathering = inject(GatheringLineService);
    private readonly trans = inject(TranslationService);

    protected text(): string {
        const value: unknown = this.trans.instant(GATHERING_LINE_KEY);
        return typeof value === 'string' ? value : GATHERING_LINE_KEY;
    }
}
