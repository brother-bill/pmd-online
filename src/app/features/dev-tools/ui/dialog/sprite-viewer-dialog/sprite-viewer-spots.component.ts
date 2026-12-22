import { ChangeDetectionStrategy, Component, computed, effect, input, output, signal, viewChildren } from '@angular/core';
import type { ElementRef } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { opaqueBox } from '../../../../../shared/lib/pokemon-sprite/atlas-repack';
import type { SpottedStill } from '../../../../../shared/lib/pokemon-sprite/spotted-atlas';
import { SPOT_SEED_MAX, rollSpotSeed } from '../../../../../shared/lib/sprites/spot-seed';
import { parseSpotSeed, spotSeedHex, stepSpotSeed } from '../../../lib/sprite-viewer/sprite-viewer';

/**
 * The sprite viewer's Spots tab, there only for a species with a spot
 * pattern (Spinda; doc 94): the stock spots, a typed seed, a random one, the
 * next or previous one, and a gallery of random seeds to press. It only says
 * which seed was asked for; the dialog hands it to the stage, which paints it
 * through the game's own sprite manager.
 *
 * The gallery's pictures are canvases the size of one frame, drawn from the
 * pixels the stage painted, so they are gone with this component.
 */
@Component({
    selector: 'app-sprite-viewer-spots',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, TranslatePipe],
    template: `
        <div class="group" role="group" aria-labelledby="sprite-viewer-spots-title" data-testid="sprite-viewer-spots">
            <h3 class="section-title" id="sprite-viewer-spots-title">{{ 'spriteViewer.spots.title' | translate }}</h3>
            <p class="note" aria-live="polite" data-testid="sprite-viewer-spots-current">
                @if (seed(); as s) {
                    {{ 'spriteViewer.spots.current' | translate: { seed: s, hex: hex(s) } }}
                } @else {
                    {{ 'spriteViewer.spots.currentStock' | translate }}
                }
            </p>
            <div class="row">
                <button
                    type="button"
                    libGameBtn
                    variant="secondary"
                    data-testid="sprite-viewer-spots-stock"
                    [attr.aria-pressed]="seed() === null"
                    (click)="pick(null)">
                    {{ 'spriteViewer.spots.stock' | translate }}
                </button>
                <button type="button" libGameBtn variant="secondary" data-testid="sprite-viewer-spots-prev" (click)="step(-1)">
                    {{ 'spriteViewer.spots.prev' | translate }}
                </button>
                <button type="button" libGameBtn variant="secondary" data-testid="sprite-viewer-spots-next" (click)="step(1)">
                    {{ 'spriteViewer.spots.next' | translate }}
                </button>
                <button type="button" libGameBtn variant="secondary" data-testid="sprite-viewer-spots-random" (click)="roll()">
                    {{ 'spriteViewer.spots.random' | translate }}
                </button>
            </div>
            <form class="row" novalidate (submit)="submit($event)">
                <label class="field-label" for="sprite-viewer-seed">{{ 'spriteViewer.spots.field' | translate }}</label>
                <input
                    id="sprite-viewer-seed"
                    type="text"
                    class="field"
                    autocomplete="off"
                    spellcheck="false"
                    data-testid="sprite-viewer-seed"
                    aria-describedby="sprite-viewer-seed-hint sprite-viewer-seed-error"
                    [attr.aria-invalid]="bad() || null"
                    [value]="draft()"
                    (input)="edit($any($event.target).value)" />
                <button type="submit" libGameBtn variant="secondary" data-testid="sprite-viewer-seed-show">
                    {{ 'spriteViewer.spots.show' | translate }}
                </button>
            </form>
            <p class="note" id="sprite-viewer-seed-hint">{{ 'spriteViewer.spots.hint' | translate: { max: max } }}</p>
            <p class="error" id="sprite-viewer-seed-error" aria-live="polite" data-testid="sprite-viewer-seed-error">
                @if (bad()) {
                    <span aria-hidden="true">✖</span> {{ 'spriteViewer.spots.bad' | translate: { max: max } }}
                }
            </p>
        </div>

        <h3 class="section-title" id="sprite-viewer-gallery-title">
            {{ 'spriteViewer.spots.gallery' | translate: { count: gallery().length } }}
        </h3>
        <div class="row">
            <button type="button" libGameBtn variant="secondary" data-testid="sprite-viewer-gallery-roll" (click)="reroll.emit()">
                {{ 'spriteViewer.spots.reroll' | translate }}
            </button>
        </div>
        <div class="gallery" role="group" aria-labelledby="sprite-viewer-gallery-title" data-testid="sprite-viewer-gallery">
            @for (still of gallery(); track still.seed) {
                <button
                    type="button"
                    libGameBtn
                    variant="card"
                    class="tile"
                    [attr.aria-pressed]="seed() === still.seed"
                    (click)="pick(still.seed)">
                    <canvas #tile aria-hidden="true"></canvas>
                    <span>{{ hex(still.seed) }}</span>
                </button>
            }
        </div>
    `,
    styles: [
        `
            :host { display: flex; flex-direction: column; gap: 6px; }
            .group { display: flex; flex-direction: column; gap: 6px; }
            .section-title { font-size: 0.9375rem; line-height: 1.3; margin: 8px 0 2px; color: var(--pmd-gold); }
            .note, .error, .field-label { font-size: 0.8125rem; line-height: 1.35; margin: 0; }
            .error { color: var(--pmd-warn); }
            .error:empty { display: none; }
            .row { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; }
            .field { font: inherit; font-size: 0.875rem; line-height: 1.3; padding: 6px 8px; flex: 1 1 8em; min-width: 0; box-sizing: border-box; }
            .gallery { display: grid; grid-template-columns: repeat(auto-fill, minmax(52px, 1fr)); gap: 3px; }
            .tile { display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 2px 0; min-width: 0; font-size: 0.75rem; line-height: 1.2; }
            .tile canvas { height: 36px; width: auto; max-width: 100%; image-rendering: pixelated; }
        `,
    ],
})
export class SpriteViewerSpotsComponent {
    /** The seed on the stage, null for the stock spots. */
    readonly seed = input.required<number | null>();
    /** The gallery's Spinda, painted. */
    readonly gallery = input.required<readonly SpottedStill[]>();
    readonly seedChange = output<number | null>();
    /** The gallery asks for new random seeds. */
    readonly reroll = output<void>();

    protected readonly max = SPOT_SEED_MAX;
    /** What was typed since the last pick, or null: the field then shows the seed on the stage. */
    private readonly typed = signal<string | null>(null);
    protected readonly draft = computed(() => this.typed() ?? this.seed()?.toString() ?? '');
    protected readonly bad = signal(false);
    private readonly tiles = viewChildren<ElementRef<HTMLCanvasElement>>('tile');

    constructor() {
        effect(() => {
            const stills = this.gallery();
            this.tiles().forEach((tile, i) => {
                const still = stills[i];
                if (still) drawStill(tile.nativeElement, still);
            });
        });
    }

    protected hex(seed: number): string {
        return spotSeedHex(seed);
    }

    protected edit(text: string): void {
        this.typed.set(text);
        this.bad.set(false);
    }

    protected submit(event: Event): void {
        event.preventDefault();
        const seed = parseSpotSeed(this.draft());
        if (seed === null) this.bad.set(true);
        else this.pick(seed);
    }

    protected step(delta: 1 | -1): void {
        this.pick(stepSpotSeed(this.seed(), delta));
    }

    protected roll(): void {
        this.pick(rollSpotSeed());
    }

    protected pick(seed: number | null): void {
        this.typed.set(null);
        this.bad.set(false);
        this.seedChange.emit(seed);
    }
}

/** Draw the Spinda alone, without its frame's empty margin, so 24 of them fit the panel. */
function drawStill(canvas: HTMLCanvasElement, still: SpottedStill): void {
    const { pixels, width, height } = still;
    const box = opaqueBox(pixels, width, { x: 0, y: 0, w: width, h: height }) ?? { x: 0, y: 0, w: width, h: height };
    canvas.width = box.w;
    canvas.height = box.h;
    canvas.getContext('2d')?.putImageData(new ImageData(pixels, width, height), -box.x, -box.y);
}
