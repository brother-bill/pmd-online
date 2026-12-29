import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { LibToolTipDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { isPrimalForme } from '../../../../../shared/lib/pokemon-data';

/**
 * Who a leader-panel body is: the shiny mark, the species name, the MEGA
 * (or PRIMAL, doc 109) and Capped tags and the level, on one line. The leader's segment of the
 * strip and each AI ally's pill are this, so the two read the same.
 *
 * Every fact is a word or a named mark (WCAG 1.4.1): Capped says it in
 * text, and the outline keeps it apart from the level beside it (doc 02
 * §3.1); the shiny mark is an image named "Shiny".
 */
@Component({
    selector: 'app-dungeon-hud-name-row',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibToolTipDirective],
    template: `
        @if (shiny()) {
        <span class="shiny" role="img" [attr.aria-label]="t('dungeon.hud.shiny')">✨</span>
        }
        <span class="name" [class.foldable]="foldName()">{{ name() }}</span>
        @if (mega()) {
        <span class="tag mega-tag" [libTooltip]="t(primal() ? 'dungeon.hud.primal_reverted' : 'dungeon.hud.mega_evolved')" libTooltipPassEscape>{{ t(primal() ? 'dungeon.hud.primal' : 'dungeon.hud.mega') }}</span>
        } @if (capped()) {
        <span class="tag cap-tag">{{ t('dungeon.hud.level_capped') }}</span>
        } @if (level() !== undefined) {
        <span class="level">{{ t('dungeon.hud.level', { level: level() }) }}</span>
        }
    `,
    styles: [
        `
            @use '../dungeon-hud-chrome' as chrome;

            :host {
                display: flex;
                align-items: baseline;
                gap: 6px;
                min-width: 0;
                font-size: calc(var(--dhud-name-px, 14px) * var(--ui-font-scale, 1));
                line-height: chrome.$line-height;
                white-space: nowrap;
            }

            /* A long name is what gives way: cut with an ellipsis, so the
               level and the tags after it are always whole. */
            .name {
                flex: 0 1 auto;
                min-width: 0;
                overflow: hidden;
                text-overflow: ellipsis;
                color: var(--dhud-text);
            }

            .shiny,
            .tag,
            .level {
                flex: none;
            }

            /* The level: a size down, pushed to the row's end, and in the
               gold primary (owner 2026-11-04: "Levels should be a different
               color"), 4.5:1 on the panel (ui-colours.config.spec.ts) */
            .level {
                margin-left: auto;
                color: var(--dhud-level-text);
                font-size: calc(var(--dhud-level-px, 11px) * var(--ui-font-scale, 1));
            }

            .tag {
                align-self: center;
                padding: 0 4px;
                border-radius: 3px;
                font-size: calc(9px * var(--ui-font-scale, 1));
                line-height: chrome.$line-height;
                letter-spacing: 0.5px;
            }

            .cap-tag {
                border: 1px solid currentColor;
            }

            .mega-tag {
                background: var(--dhud-mega-bg);
                color: var(--dhud-text);
            }

            /* A portrait phone folds the leader's species name away: the
               sprite under the strip already says who it is */
            :host-context(.phone) .name.foldable {
                display: none;
            }
        `,
    ],
})
export class DungeonHudNameRowComponent {
    private readonly trans = inject(TranslationService);

    readonly name = input<string>('');
    readonly level = input<number | undefined>(undefined);
    readonly shiny = input(false);
    /** The body's `megaForme`: 'Mega', 'Mega-X', 'Primal'; absent or '' = neither. */
    readonly mega = input<string | undefined>(undefined);
    protected readonly primal = computed(() => isPrimalForme(this.mega()));
    readonly capped = input(false);
    /** The leader's row drops its name on a phone; an ally's never does. */
    readonly foldName = input(false);

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }
}
