import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { GuildEmblem } from '@singularity/pmd-contracts';
import {
    GUILD_EMBLEM_BOX,
    GUILD_EMBLEM_COLOR_FILLS,
    GUILD_EMBLEM_OUTLINE,
    GUILD_EMBLEM_SHAPE_PATHS,
    GUILD_EMBLEM_SYMBOL_PATHS,
} from '../../config/guild-emblem-art';

/**
 * A guild's emblem, put together from its part ids (`guild-emblem-art.ts`):
 * the shape in its `primary` color, the symbol on it in its `secondary`.
 *
 * With a `label` it is a picture with that accessible name (the caller
 * spells the parts out in the player's language); without one it is
 * decoration, for a place where the guild's name already sits beside it.
 * Its size is the host's `font-size` (1em square), so it scales with the
 * text around it.
 */
@Component({
    selector: 'app-guild-emblem',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <svg
            class="emblem"
            [attr.viewBox]="viewBox"
            [attr.role]="label() ? 'img' : null"
            [attr.aria-label]="label() || null"
            [attr.aria-hidden]="label() ? null : 'true'"
            focusable="false">
            <path [attr.d]="shapePath()" [attr.fill]="primary()" [attr.stroke]="outline" stroke-width="2.5" stroke-linejoin="round" />
            <path [attr.d]="symbolPath()" [attr.fill]="secondary()" [attr.stroke]="outline" stroke-width="1.5" stroke-linejoin="round" />
        </svg>
    `,
    styles: [
        `
            :host {
                display: inline-block;
                width: 1em;
                height: 1em;
                flex: none;
                line-height: 1;
                vertical-align: middle;
            }

            .emblem {
                display: block;
                width: 100%;
                height: 100%;
            }
        `,
    ],
})
export class GuildEmblemComponent {
    readonly emblem = input.required<GuildEmblem>();
    /** The picture's accessible name; empty for decoration. */
    readonly label = input('');

    protected readonly viewBox = `0 0 ${GUILD_EMBLEM_BOX} ${GUILD_EMBLEM_BOX}`;
    protected readonly outline = GUILD_EMBLEM_OUTLINE;
    protected readonly shapePath = computed(() => GUILD_EMBLEM_SHAPE_PATHS[this.emblem().shape]);
    protected readonly symbolPath = computed(() => GUILD_EMBLEM_SYMBOL_PATHS[this.emblem().symbol]);
    protected readonly primary = computed(() => GUILD_EMBLEM_COLOR_FILLS[this.emblem().primary]);
    protected readonly secondary = computed(() => GUILD_EMBLEM_COLOR_FILLS[this.emblem().secondary]);
}
