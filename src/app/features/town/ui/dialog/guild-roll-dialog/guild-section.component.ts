import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { LibIconComponent, type LibIconName } from '@singularity/ngx-ui';

/**
 * One section of the Guild Roll's pages: a panel with its heading on a strip
 * across the top, as the game's menus have theirs, and an icon that repeats
 * the heading's words. What it holds is projected, stacked.
 *
 * The strip is `--guild-strip`, the page's own color: the Guild's on its
 * card (`guildGround`), the hall's amber on the roll.
 */
@Component({
    selector: 'app-guild-section',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibIconComponent],
    template: `
        <h4 class="sub-title" [id]="headingId()"><lib-icon class="sub-icon" [name]="icon()" /> {{ heading() }}</h4>
        <div class="held"><ng-content /></div>
    `,
    styles: [
        `
            :host {
                display: block;
                overflow: hidden;
                border: 1px solid var(--pmd-panel-frame);
                border-radius: 8px;
                background: rgba(6, 10, 22, 0.35);
            }

            .sub-title {
                display: flex;
                align-items: center;
                gap: 0.5em;
                margin: 0;
                padding: 6px 10px;
                border-bottom: 1px solid var(--pmd-panel-frame);
                background: var(--guild-strip, var(--pmd-panel-header-bg));
                color: var(--pmd-panel-header-text);
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1.3;
            }

            .sub-icon {
                flex: none;
                font-size: 1.15em;
            }

            .held {
                display: flex;
                flex-direction: column;
                gap: 8px;
                padding: 8px 10px 10px;
            }
        `,
    ],
})
export class GuildSectionComponent {
    readonly heading = input.required<string>();
    readonly icon = input.required<LibIconName>();
    /** The heading's id, for a list named by it. */
    readonly headingId = input<string | null>(null);
}
