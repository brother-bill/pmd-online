import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, inject, input, signal } from '@angular/core';
import { GUILD_EMBLEM_SHAPES, GUILD_EMBLEM_SYMBOLS, type GuildEmblem } from '@singularity/pmd-contracts';
import {
    GUILD_EMBLEM_BOX,
    GUILD_EMBLEM_COLOR_FILLS,
    GUILD_EMBLEM_OUTLINE,
    GUILD_EMBLEM_SHAPE_PATHS,
    GUILD_EMBLEM_SYMBOL_PATHS,
    guildEmblemArtSize,
    guildEmblemSymbolOffset,
} from '../../config/guild-emblem-art';
import { GuildEmblemSheetService } from './guild-emblem-sheet.service';

/**
 * A guild's emblem, put together from its part ids (`guild-emblem-art.ts`):
 * the shape in its `primary` color, the symbol on it in its `secondary`.
 *
 * With a `label` it is a picture with that accessible name (the caller
 * spells the parts out in the player's language); without one it is
 * decoration, for a place where the guild's name already sits beside it.
 * Its size is the host's `font-size` (1em square), so it scales with the
 * text around it.
 *
 * The drawing is the pixel art (`GuildEmblemSheetService`) once its strips
 * have loaded: the 24 px cells in a box under 48 CSS px, the 64 px cells
 * from 48 up, scaled nearest neighbor. Until then, and for good when a strip
 * never loads, it is the vector stand-in. Either way the symbol sits at its
 * frame's visual middle (`GUILD_EMBLEM_SYMBOL_OFFSETS`), and either way it is
 * the same `svg` with the same accessible name.
 */
@Component({
    selector: 'app-guild-emblem',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <svg
            class="emblem"
            [attr.viewBox]="viewBox()"
            [attr.role]="label() ? 'img' : null"
            [attr.aria-label]="label() || null"
            [attr.aria-hidden]="label() ? null : 'true'"
            focusable="false">
            @if (art(); as art) {
            <image class="art" [attr.href]="art.shape" x="0" y="0" [attr.width]="art.size" [attr.height]="art.size" />
            <image class="art" [attr.href]="art.symbol" x="0" [attr.y]="art.offset" [attr.width]="art.size" [attr.height]="art.size" />
            } @else {
            <path [attr.d]="shapePath()" [attr.fill]="primary()" [attr.stroke]="outline" stroke-width="2.5" stroke-linejoin="round" />
            <path
                [attr.d]="symbolPath()"
                [attr.transform]="symbolTransform()"
                [attr.fill]="secondary()"
                [attr.stroke]="outline"
                stroke-width="1.5"
                stroke-linejoin="round" />
            }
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

            /* Pixel art scaled nearest neighbor, never smoothed. */
            .art {
                image-rendering: pixelated;
            }
        `,
    ],
})
export class GuildEmblemComponent {
    readonly emblem = input.required<GuildEmblem>();
    /** The picture's accessible name; empty for decoration. */
    readonly label = input('');

    private readonly sheet = inject(GuildEmblemSheetService);
    /** The box's size in CSS px, measured; picks the 24 or 64 px art. */
    private readonly boxPx = signal(0);

    /** The pixel art, both parts recolored, or null while the vector stand-in draws. */
    protected readonly art = computed(() => {
        if (!this.sheet.ready()) return null;
        const { shape, symbol, primary, secondary } = this.emblem();
        const size = guildEmblemArtSize(this.boxPx());
        const shapeUrl = this.sheet.part('shapes', GUILD_EMBLEM_SHAPES.indexOf(shape), size, primary);
        const symbolUrl = this.sheet.part('symbols', GUILD_EMBLEM_SYMBOLS.indexOf(symbol), size, secondary);
        if (!shapeUrl || !symbolUrl) return null;
        return { size, shape: shapeUrl, symbol: symbolUrl, offset: guildEmblemSymbolOffset(shape, size) };
    });
    protected readonly viewBox = computed(() => {
        const box = this.art()?.size ?? GUILD_EMBLEM_BOX;
        return `0 0 ${box} ${box}`;
    });
    protected readonly outline = GUILD_EMBLEM_OUTLINE;
    protected readonly shapePath = computed(() => GUILD_EMBLEM_SHAPE_PATHS[this.emblem().shape]);
    protected readonly symbolPath = computed(() => GUILD_EMBLEM_SYMBOL_PATHS[this.emblem().symbol]);
    protected readonly symbolTransform = computed(() => {
        const offset = guildEmblemSymbolOffset(this.emblem().shape, 'vector');
        return offset ? `translate(0 ${offset})` : null;
    });
    protected readonly primary = computed(() => GUILD_EMBLEM_COLOR_FILLS[this.emblem().primary]);
    protected readonly secondary = computed(() => GUILD_EMBLEM_COLOR_FILLS[this.emblem().secondary]);

    constructor() {
        const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
        const destroyRef = inject(DestroyRef);
        afterNextRender(() => {
            if (typeof ResizeObserver === 'undefined') return;
            const observer = new ResizeObserver(entries => {
                const box = entries[entries.length - 1]?.contentRect;
                if (box) this.boxPx.set(Math.max(box.width, box.height));
            });
            observer.observe(host);
            destroyRef.onDestroy(() => observer.disconnect());
        });
    }
}
