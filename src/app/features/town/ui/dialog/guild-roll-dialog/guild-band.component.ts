import { ChangeDetectionStrategy, Component, booleanAttribute, computed, inject, input } from '@angular/core';
import type { GuildEmblem } from '@singularity/pmd-contracts';
import { GUILD_EMBLEM_COLOR_FILLS } from '../../../config/guild-emblem-art';
import { guildBannerCanvas } from '../../guild-emblem/guild-banner';
import { GuildEmblemSheetService } from '../../guild-emblem/guild-emblem-sheet.service';
import { GuildEmblemComponent } from '../../guild-emblem/guild-emblem.component';
import { guildGround } from '../../guild-emblem/guild-ground';

/**
 * A Guild's band of cloth: its first color as the ground, a cut hem in both
 * its colors along the top, and its banner at the left, the one that hangs
 * in the Lampkeepers' hall (`guild-banner.ts`). The words beside it are
 * projected, and are white: `guildGround` keeps them at 4.5:1.
 *
 * `compact` is a row's band (the player's own Guild on the roll): the emblem
 * in place of the banner. `tile` is the cloth at the top of a Guild's tile:
 * the emblem alone, in the middle. The emblem also stands in until the banner can be
 * painted.
 */
@Component({
    selector: 'app-guild-band',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [GuildEmblemComponent],
    host: {
        '[class.compact]': 'compact()',
        '[class.tile]': 'tile()',
        '[style.--guild-strong]': 'ground().strong',
        '[style.--guild-faint]': 'ground().faint',
        '[style.--guild-primary]': 'fills[emblem().primary]',
        '[style.--guild-secondary]': 'fills[emblem().secondary]',
    },
    template: `
        @if (banner()) {
        <app-guild-emblem class="woven" [emblem]="emblem()" />
        }
        <span class="hem" aria-hidden="true"></span>
        @if (banner(); as url) {
        <img class="banner" [src]="url" [alt]="label()" />
        } @else {
        <app-guild-emblem class="band-emblem" [emblem]="emblem()" [label]="label()" />
        }
        <div class="words"><ng-content /></div>
    `,
    styles: [
        `
            :host {
                position: relative;
                container: guild-band / inline-size;
                display: flex;
                align-items: center;
                gap: 14px;
                box-sizing: border-box;
                padding: 16px 14px 12px;
                overflow: hidden;
                border: 1px solid var(--pmd-panel-frame);
                border-radius: 8px;
                background: linear-gradient(100deg, var(--guild-strong) 0%, var(--guild-strong) 35%, var(--guild-faint) 100%);
                color: #fff;
            }

            :host(.compact) {
                gap: 10px;
                padding: 13px 10px 8px;
            }

            /* The hem: the second color's thread, and under it the first
               color cut to points. Nothing is written on either. */
            .hem {
                position: absolute;
                inset: 0 0 auto;
                height: 9px;
                border-top: 2px solid var(--guild-secondary);
                background:
                    linear-gradient(135deg, var(--guild-primary) 50%, transparent 50%) 0 0 / 14px 7px repeat-x,
                    linear-gradient(225deg, var(--guild-primary) 50%, transparent 50%) 0 0 / 14px 7px repeat-x;
            }

            /* Pixel art scaled nearest neighbor, never smoothed. It hangs from the top edge. */
            .banner {
                align-self: flex-start;
                flex: none;
                width: 83px;
                height: 123px;
                margin: -12px 0 -8px;
                image-rendering: pixelated;
            }

            .band-emblem {
                font-size: calc(72px * var(--ui-font-scale, 1));
            }

            :host(.compact) .band-emblem {
                font-size: calc(40px * var(--ui-font-scale, 1));
            }

            :host(.tile) {
                justify-content: center;
                padding: 13px 6px 6px;
                border-width: 0 0 1px;
                border-radius: 0;
            }

            :host(.tile) .band-emblem {
                font-size: calc(48px * var(--ui-font-scale, 1));
            }

            :host(.tile) .words {
                display: none;
            }

            /* The emblem again, woven into the cloth's far end where there is room for it. */
            .woven {
                position: absolute;
                right: 18px;
                top: 50%;
                font-size: calc(136px * var(--ui-font-scale, 1));
                opacity: 0.22;
                transform: translateY(-46%);
            }

            @container guild-band (max-width: 460px) {
                .woven {
                    display: none;
                }
            }

            .words {
                display: flex;
                flex: 1 1 0;
                flex-direction: column;
                position: relative;
                gap: 4px;
                min-width: 0;
            }

            :host(.compact) .words {
                flex-flow: row wrap;
                align-items: center;
                gap: 6px 10px;
            }
        `,
    ],
})
export class GuildBandComponent {
    readonly emblem = input.required<GuildEmblem>();
    /** The picture's accessible name; empty where the Guild's name beside it says it all. */
    readonly label = input('');
    readonly compact = input(false, { transform: booleanAttribute });
    readonly tile = input(false, { transform: booleanAttribute });

    private readonly sheet = inject(GuildEmblemSheetService);

    protected readonly fills = GUILD_EMBLEM_COLOR_FILLS;
    protected readonly ground = computed(() => guildGround(this.emblem().primary));
    protected readonly banner = computed(() =>
        this.compact() || this.tile() || !this.sheet.ready() ? null : (guildBannerCanvas(this.sheet, this.emblem())?.toDataURL() ?? null));
}
