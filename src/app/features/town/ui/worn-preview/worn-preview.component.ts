import { ChangeDetectionStrategy, Component, computed, effect, inject, input, resource, viewChild } from '@angular/core';
import type { ElementRef } from '@angular/core';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import type { AccessoryDefinition } from '../../../../shared/lib/sprites/accessory-pose';
import { cosmeticFitFor, loadCosmeticFit } from '../../../../shared/lib/sprites/cosmetic-fit';
import { EmotePreviewArtService } from '../../../multiplayer/ui/emote-preview/emote-preview-art.service';
import type { EmotePreviewSpeaker, SpeakerSheet } from '../../../multiplayer/ui/emote-preview/emote-preview-art.service';
import { FACING_LAYOUTS, paintPiece, wornBox, wornPieces } from './worn-sheet';

/** Canvas pixels a sprite pixel: a piece seated on half a pixel stays crisp, as the zoomed scene draws it. */
const SHARP = 4;

/**
 * A wardrobe piece on the player's own Pokémon, in all eight facings at once
 * (owner, 2026-12-21: "I wish we can see the all 8 directions of wardrobe
 * items as that affects if I feel like its good on some pokemon"). Standing
 * and breathing, on the sprite and by the placement the game itself uses
 * (`worn-sheet.ts`), so what looks wrong here looks wrong in town.
 *
 * One canvas, scaled to the box by CSS. Decorative
 * to a screen reader: the shop names the piece in words. A body with no
 * sheet to show (the CDN is out of reach) shows what the caller put inside.
 */
@Component({
    selector: 'app-worn-preview',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { 'aria-hidden': 'true', '[attr.data-worn]': 'state()' },
    template: `
        <canvas #canvas [class.waiting]="state() === 'loading'" [class.none]="state() === 'none'"></canvas>
        @if (state() === 'none') {
        <ng-content />
        }
    `,
    styles: [
        `
            :host {
                display: flex;
                justify-content: center;
                box-sizing: border-box;
                width: 100%;
                padding: var(--ui-space-2, 4px);
                border: 1px solid rgba(255, 255, 255, 0.2);
                border-radius: var(--ui-radius-sm, 4px);
                background: rgba(255, 255, 255, 0.05);
            }

            /* As wide as the pane, never taller than the room its caller
               leaves for it (--worn-height). */
            canvas {
                display: block;
                width: 100%;
                height: var(--worn-height, 200px);
                object-fit: contain;
                image-rendering: pixelated;
            }

            .waiting {
                visibility: hidden;
            }

            .none {
                display: none;
            }
        `,
    ],
})
export class WornPreviewComponent {
    private readonly art = inject(EmotePreviewArtService);
    private readonly ui = inject(UiSettingsService);

    readonly piece = input.required<AccessoryDefinition>();
    /** Whose body: the player's walker. Null: not known yet. */
    readonly wearer = input<EmotePreviewSpeaker | null>(null);
    readonly layout = input<keyof typeof FACING_LAYOUTS>('compass');

    private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');

    private readonly sheet = resource({
        params: () => this.wearer() ?? undefined,
        loader: async ({ params }): Promise<SpeakerSheet | null> => {
            const [sheet] = await Promise.all([this.art.standingSheet(params), loadCosmeticFit().catch(() => undefined)]);
            return sheet;
        },
    });

    /** The sheet with the piece placed on it; null while it loads, or for a body the game puts nothing on. */
    protected readonly drawing = computed(() => {
        const sheet = this.sheet.hasValue() ? this.sheet.value() : null;
        if (!sheet) return null;
        const pieces = wornPieces(this.piece(), sheet.durations.length, sheet.offsets, cosmeticFitFor(sheet.textureKey));
        return { sheet, pieces, box: wornBox(sheet.bounds, pieces) };
    });

    protected readonly state = computed(() => (this.drawing() ? 'drawn' : this.sheet.isLoading() || !this.wearer() ? 'loading' : 'none'));

    constructor() {
        effect(onCleanup => {
            const drawing = this.drawing();
            const canvas = this.canvas().nativeElement;
            const context = drawing && canvas.getContext('2d');
            if (!drawing || !context) return;
            const { sheet, pieces, box } = drawing;
            const cells = FACING_LAYOUTS[this.layout()];
            const gap = 2;
            const width = cells[0].length * (box.w + gap) - gap;
            const height = cells.length * (box.h + gap) - gap;
            canvas.width = width * SHARP;
            canvas.height = height * SHARP;

            const paint = (frame: number) => {
                context.setTransform(SHARP, 0, 0, SHARP, 0, 0);
                context.imageSmoothingEnabled = false;
                context.clearRect(0, 0, width, height);
                cells.forEach((row, cy) =>
                    row.forEach((facing, cx) => {
                        if (facing === null) return;
                        const piece = pieces[facing][frame];
                        context.save();
                        context.translate(cx * (box.w + gap) - box.x, cy * (box.h + gap) - box.y);
                        if (piece?.behind) paintPiece(context, piece);
                        context.drawImage(
                            sheet.image,
                            frame * sheet.frameW, facing * sheet.frameH, sheet.frameW, sheet.frameH,
                            0, 0, sheet.frameW, sheet.frameH,
                        );
                        if (piece && !piece.behind) paintPiece(context, piece);
                        context.restore();
                    }),
                );
            };

            let timer: ReturnType<typeof setTimeout> | undefined;
            const play = (frame: number) => {
                paint(frame);
                if (this.ui.reduceMotion() || sheet.durations.length < 2) return;
                timer = setTimeout(() => play((frame + 1) % sheet.durations.length), (sheet.durations[frame] / 60) * 1000);
            };
            play(0);
            onCleanup(() => clearTimeout(timer));
        });
    }
}
