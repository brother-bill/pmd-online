import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    afterNextRender,
    computed,
    inject,
    input,
    signal,
} from '@angular/core';

import {
    BUBBLE_TONES,
    bubbleOutline,
    bubbleRegionPath,
    evenCeil,
    type BubbleTailSide,
    type BubbleTone,
} from '../../lib/bubble/bubble-outline';

/** CSS px per frame px for a bubble whose text is `fontPx`: about two at the HUD's 14-16px. */
export function bubbleUnitPx(fontPx: number): number {
    return Number.isFinite(fontPx) && fontPx > 0 ? Math.max(1, Math.round(fontPx / 8)) : 2;
}

/** The SVG frame for a host box measured at `width` × `height` CSS px. */
export interface BubbleFrame {
    /** Frame px, for the SVG's `viewBox`. */
    viewBox: string;
    /** Where the SVG goes, CSS px from the host's border box. */
    left: number;
    top: number;
    width: number;
    height: number;
    /** One path per region: the ring, then the fill. */
    paths: string[];
    /** CSS px the tail reaches past the host's box, on its side. */
    reach: number;
}

/**
 * The frame round a box of `width` × `height` CSS px: the box snapped up to
 * whole frame px and centered on the host, the tail out of `side`, `shift`
 * CSS px back from the box's middle along that edge.
 */
export function bubbleFrame(width: number, height: number, unit: number, side: BubbleTailSide, shift = 0): BubbleFrame {
    const across = side === 'bottom' || side === 'top';
    // The edge the tail leaves from is even, so a centered tail sits on a whole frame px.
    const w = across ? evenCeil(width / unit) : Math.ceil(width / unit);
    const h = across ? Math.ceil(height / unit) : evenCeil(height / unit);
    const outline = bubbleOutline({ width: w, height: h, side, offset: Math.round(shift / unit) - (across ? w : h) / 2 });
    const { box, bounds } = outline;
    // The tip, in CSS px from the host's top left: the box's middle on the host's.
    const tipX = width / 2 - (box.x + box.w / 2) * unit;
    const tipY = height / 2 - (box.y + box.h / 2) * unit;
    const reach = {
        bottom: tipY - height,
        top: -tipY,
        right: tipX - width,
        left: -tipX,
    }[side];
    return {
        viewBox: `${bounds.x} ${bounds.y} ${bounds.w} ${bounds.h}`,
        left: tipX + bounds.x * unit,
        top: tipY + bounds.y * unit,
        width: bounds.w * unit,
        height: bounds.h * unit,
        paths: outline.regions.map(bubbleRegionPath),
        reach: Math.max(0, reach),
    };
}

/**
 * A speech bubble round HTML content: the game's one bubble outline
 * (`bubble-outline.ts`), drawn as an SVG behind whatever the host projects.
 * Box and tail are one silhouette, so no border line crosses the tail (owner
 * playtest 2026-11-29, the 3D room's dark seat prompt). The same outline
 * draws the canvas chat bubble, so the two look alike.
 *
 * - **Size.** The host is measured (a `ResizeObserver`), its box snapped up
 *   to whole frame px of `bubbleUnitPx(its font size)` CSS px, and the frame
 *   centered on it. The host reserves the tail's reach as a margin on the
 *   tail's side, so a host hung by that side's edge (the 3D labels hang by
 *   their bottom) has the tail's tip there.
 * - **Before it is measured** (its first frame, or a browser without the
 *   observer) the host wears a plain rounded panel in the same tone, so it
 *   is never bare words.
 * - **Unit.** `unit` sets the frame px's CSS px outright (an icon).
 * - **Shift.** `shift` is how far the host was slid along the tail's edge to
 *   stay on the screen: the tail stays behind, on what it points at.
 * - **Tones.** `light` (the chat bubble's cream and navy) and `dark` (the
 *   HUD panel). Forced colors draw it in the system's.
 * - Decoration only: the SVG is `aria-hidden`; the host's own content is
 *   what is read.
 */
@Component({
    selector: 'app-pmd-speech-bubble',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        class: 'pmd-speech-bubble',
        '[class.pmd-speech-bubble-drawn]': 'frame() !== null',
        '[attr.data-tone]': 'tone()',
        '[attr.data-tail]': 'tail()',
        '[style.--pmd-bubble-ink]': 'colors().ink',
        '[style.--pmd-bubble-fill]': 'colors().fill',
        '[style.margin-bottom.px]': "tail() === 'bottom' ? frame()?.reach : null",
        '[style.margin-top.px]': "tail() === 'top' ? frame()?.reach : null",
        '[style.margin-left.px]': "tail() === 'left' ? frame()?.reach : null",
        '[style.margin-right.px]': "tail() === 'right' ? frame()?.reach : null",
    },
    template: `
        @if (frame(); as f) {
            <svg
                class="pmd-bubble-frame"
                aria-hidden="true"
                focusable="false"
                shape-rendering="crispEdges"
                [attr.viewBox]="f.viewBox"
                [style.left.px]="f.left"
                [style.top.px]="f.top"
                [style.width.px]="f.width"
                [style.height.px]="f.height">
                @for (d of f.paths; track $index) {
                    <path [attr.d]="d" [attr.class]="$last ? 'fill' : 'ring'" />
                }
            </svg>
        }
        <ng-content />
    `,
    styles: [`
        :host {
            position: relative;
            isolation: isolate;
        }
        /* Not measured yet: a plain panel in the same tone. */
        :host(:not(.pmd-speech-bubble-drawn)) {
            background: var(--pmd-bubble-fill);
            border-radius: 0.4em;
        }
        .pmd-bubble-frame {
            position: absolute;
            z-index: -1;
            overflow: visible;
            pointer-events: none;
            filter: var(--pmd-bubble-shadow, none);
        }
        .ring { fill: var(--pmd-bubble-ink); }
        .fill { fill: var(--pmd-bubble-fill); }
        @media (forced-colors: active) {
            .ring { fill: CanvasText; }
            .fill { fill: Canvas; }
        }
    `],
})
export class PmdSpeechBubbleComponent {
    readonly tone = input<BubbleTone>('light');
    readonly tail = input<BubbleTailSide>('bottom');
    /**
     * CSS px per frame px, when the host's font size is the wrong measure
     * (a 32px icon box draws its bubble at one CSS px a frame px, as the
     * scene does at 1x). Default: `bubbleUnitPx` of the host's font size.
     */
    readonly unit = input<number | null>(null);
    /** CSS px the host was slid along the tail's edge, off what the tail points at. */
    readonly shift = input(0);

    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly size = signal<{ width: number; height: number; unit: number } | null>(null);

    protected readonly colors = computed(() => BUBBLE_TONES[this.tone()]);
    protected readonly frame = computed(() => {
        const size = this.size();
        if (!size || size.width <= 0 || size.height <= 0) return null;
        const unit = this.unit();
        return bubbleFrame(size.width, size.height, unit !== null && unit > 0 ? Math.round(unit) : size.unit, this.tail(), this.shift());
    });

    constructor() {
        const destroyRef = inject(DestroyRef);
        afterNextRender(() => {
            const el = this.host.nativeElement;
            const view = el.ownerDocument.defaultView;
            const Observer = view?.ResizeObserver;
            if (!Observer) return;
            const measure = (): void => {
                const fontPx = Number.parseFloat(view.getComputedStyle(el).fontSize);
                const next = { width: el.offsetWidth, height: el.offsetHeight, unit: bubbleUnitPx(fontPx) };
                const now = this.size();
                if (!now || now.width !== next.width || now.height !== next.height || now.unit !== next.unit) {
                    this.size.set(next);
                }
            };
            const observer = new Observer(measure);
            observer.observe(el);
            measure();
            destroyRef.onDestroy(() => observer.disconnect());
        });
    }
}
