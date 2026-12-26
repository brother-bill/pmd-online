import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BUBBLE_TAIL, BUBBLE_TAIL_SIDES, BUBBLE_TONES, type BubbleTailSide, type BubbleTone } from '../../lib/bubble/bubble-outline';
import { PmdSpeechBubbleComponent, bubbleFrame, bubbleUnitPx } from './pmd-speech-bubble.component';

@Component({
    imports: [PmdSpeechBubbleComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `<app-pmd-speech-bubble [tone]="tone()" [tail]="tail()" [unit]="unit()">Sit</app-pmd-speech-bubble>`,
})
class HostComponent {
    readonly tone = signal<BubbleTone>('dark');
    readonly tail = signal<BubbleTailSide>('bottom');
    readonly unit = signal<number | null>(null);
}

/** The observers made since the test began, so a test can say "the box changed". */
let observers: { callback: () => void; observed: Element[]; disconnected: boolean }[] = [];

class FakeResizeObserver {
    private readonly entry: (typeof observers)[number];
    constructor(callback: () => void) {
        this.entry = { callback, observed: [], disconnected: false };
        observers.push(this.entry);
    }
    observe(el: Element): void {
        this.entry.observed.push(el);
    }
    disconnect(): void {
        this.entry.disconnected = true;
    }
}

/** Lay the bubble's host out at `width` × `height` CSS px, its text at `fontPx`. */
function layOut(el: HTMLElement, width: number, height: number, fontPx: number): void {
    Object.defineProperty(el, 'offsetWidth', { configurable: true, get: () => width });
    Object.defineProperty(el, 'offsetHeight', { configurable: true, get: () => height });
    el.style.fontSize = `${fontPx}px`;
}

/** CSS pixel → which path painted it last ('ring' or 'fill'), from the SVG's own paths and placement. */
function rasterizeSvg(svg: SVGElement, unit: number): { px: Map<string, string>; left: number; top: number } {
    const [vx, vy] = (svg.getAttribute('viewBox') ?? '').split(' ').map(Number);
    const left = Number.parseFloat(svg.style.left);
    const top = Number.parseFloat(svg.style.top);
    const px = new Map<string, string>();
    for (const path of Array.from(svg.querySelectorAll('path'))) {
        const kind = path.getAttribute('class') ?? '';
        for (const m of (path.getAttribute('d') ?? '').matchAll(/M(-?\d+) (-?\d+)h(-?\d+)v(-?\d+)h-?\d+z/g)) {
            const [x, y, w, h] = m.slice(1).map(Number);
            for (let fy = y; fy < y + h; fy++) {
                for (let fx = x; fx < x + w; fx++) {
                    for (let dy = 0; dy < unit; dy++) {
                        for (let dx = 0; dx < unit; dx++) px.set(`${(fx - vx) * unit + dx},${(fy - vy) * unit + dy}`, kind);
                    }
                }
            }
        }
    }
    return { px, left, top };
}

describe('PmdSpeechBubbleComponent — the one outline round HTML (owner 2026-11-29)', () => {
    beforeEach(() => {
        observers = [];
        vi.stubGlobal('ResizeObserver', FakeResizeObserver);
    });
    afterEach(() => vi.unstubAllGlobals());

    async function mount(tone: BubbleTone, tail: BubbleTailSide, width: number, height: number, fontPx: number) {
        const fixture = TestBed.createComponent(HostComponent);
        fixture.componentInstance.tone.set(tone);
        fixture.componentInstance.tail.set(tail);
        const bubble = fixture.nativeElement.querySelector('app-pmd-speech-bubble') as HTMLElement;
        layOut(bubble, width, height, fontPx);
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        return { fixture, bubble };
    }

    for (const tone of ['light', 'dark'] as const) {
        for (const side of BUBBLE_TAIL_SIDES) {
            for (const [fontPx, unit] of [[8, 1], [16, 2], [24, 3]] as const) {
                it(`${tone}, tail ${side}, ${unit}x: the row where the tail joins has no border pixel inside the tail's width`, async () => {
                    const across = side === 'bottom' || side === 'top';
                    const { bubble } = await mount(tone, side, across ? 61 : 29, across ? 29 : 61, fontPx);
                    const svg = bubble.querySelector('svg') as SVGElement;
                    expect(svg, 'drawn once measured').not.toBeNull();
                    expect(bubble.classList).toContain('pmd-speech-bubble-drawn');
                    const { px, left, top } = rasterizeSvg(svg, unit);
                    // The tail's tip, in the SVG's CSS px: where the frame's origin lands.
                    const [vx, vy] = (svg.getAttribute('viewBox') ?? '').split(' ').map(Number);
                    const tip = { x: -vx * unit, y: -vy * unit };
                    // Screen px of (along the edge, depth from the tip) in frame px, for this side.
                    const at = (along: number, depth: number): string[] => {
                        const f = { bottom: [along, depth], top: [along, -depth - 1], right: [depth, along], left: [-depth - 1, along] }[side];
                        const out: string[] = [];
                        for (let dy = 0; dy < unit; dy++) {
                            for (let dx = 0; dx < unit; dx++) out.push(px.get(`${tip.x + f[0] * unit + dx},${tip.y + f[1] * unit + dy}`) ?? 'none');
                        }
                        return out;
                    };
                    const join = -BUBBLE_TAIL.height - 1;
                    for (let along = -BUBBLE_TAIL.halfWidth + 1; along < BUBBLE_TAIL.halfWidth - 1; along++) {
                        expect(at(along, join), `join at ${along}`).not.toContain('ring');
                        expect(at(along, join), `join at ${along}`).toEqual(Array(unit * unit).fill('fill'));
                    }
                    for (const wall of [-BUBBLE_TAIL.halfWidth, BUBBLE_TAIL.halfWidth - 1]) {
                        expect(at(wall, join), `border over the wall at ${wall}`).toEqual(Array(unit * unit).fill('ring'));
                    }
                    // The host reserves the tail's reach on its side, so a host
                    // hung by that edge has the tip there.
                    const reach = Number.parseFloat(bubble.style.getPropertyValue(`margin-${side}`));
                    expect(reach).toBeGreaterThanOrEqual(BUBBLE_TAIL.height * unit);
                    const tipCss = { x: left + tip.x, y: top + tip.y };
                    const edge = { bottom: tipCss.y - 29, top: -tipCss.y, right: tipCss.x - 29, left: -tipCss.x }[side];
                    expect(edge).toBeCloseTo(reach, 6);
                });
            }
        }
        it(`${tone}: paints the tone's ink and fill`, async () => {
            const { bubble } = await mount(tone, 'bottom', 60, 28, 16);
            expect(bubble.style.getPropertyValue('--pmd-bubble-ink')).toBe(BUBBLE_TONES[tone].ink);
            expect(bubble.style.getPropertyValue('--pmd-bubble-fill')).toBe(BUBBLE_TONES[tone].fill);
            expect(Array.from(bubble.querySelectorAll('path')).map(p => p.getAttribute('class'))).toEqual(['ring', 'fill']);
            expect(bubble.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
            expect(bubble.textContent?.trim()).toBe('Sit');
        });
    }

    it('re-draws when its box changes, and lets go of the observer when it goes', async () => {
        const { fixture, bubble } = await mount('dark', 'bottom', 60, 28, 16);
        const first = bubble.querySelector('svg')?.style.width;
        layOut(bubble, 120, 28, 16);
        observers[0].callback();
        fixture.detectChanges();
        expect(bubble.querySelector('svg')?.style.width).not.toBe(first);
        fixture.destroy();
        expect(observers[0].disconnected).toBe(true);
    });

    it('takes a set unit over its font size (an icon box draws at 1x)', async () => {
        const fixture = TestBed.createComponent(HostComponent);
        fixture.componentInstance.tone.set('light');
        fixture.componentInstance.unit.set(1);
        const bubble = fixture.nativeElement.querySelector('app-pmd-speech-bubble') as HTMLElement;
        layOut(bubble, 32, 27, 24);
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        const svg = bubble.querySelector('svg')!;
        // 32 × 27 CSS px at one CSS px a frame px: the frame is the box plus the tail.
        expect(svg.style.width).toBe('32px');
        expect(svg.style.height).toBe(`${27 + BUBBLE_TAIL.height}px`);
        expect(bubble.style.marginBottom).toBe(`${BUBBLE_TAIL.height}px`);
    });

    it('wears a plain panel until it is measured (no observer here)', async () => {
        vi.stubGlobal('ResizeObserver', undefined);
        const { bubble } = await mount('light', 'bottom', 60, 28, 16);
        expect(bubble.querySelector('svg')).toBeNull();
        expect(bubble.classList).not.toContain('pmd-speech-bubble-drawn');
    });
});

describe('bubbleUnitPx and bubbleFrame', () => {
    it('gives about two CSS px a frame px at the HUD sizes', () => {
        expect([8, 14, 16, 24, 36].map(bubbleUnitPx)).toEqual([1, 2, 2, 3, 5]);
        expect(bubbleUnitPx(Number.NaN)).toBe(2);
    });

    it('centers the snapped box on the host', () => {
        const frame = bubbleFrame(61, 29, 2, 'bottom');
        // 61 CSS px → 32 frame px (even), 29 → 15: the box is 64 × 30 CSS px.
        const boxLeft = frame.left + (-16 - Number(frame.viewBox.split(' ')[0])) * 2;
        expect(boxLeft + 32).toBeCloseTo(61 / 2, 6);
        expect(frame.reach).toBeCloseTo(BUBBLE_TAIL.height * 2 + (30 - 29) / 2, 6);
    });

    it('leaves the tail where it points when the host was slid along', () => {
        const tipX = (shift: number): number => {
            const frame = bubbleFrame(64, 30, 2, 'bottom', shift);
            return frame.left - Number(frame.viewBox.split(' ')[0]) * 2;
        };
        expect(tipX(0)).toBe(32);
        // Slid 12 px to the right: the tip is 12 px left of the middle, and the box has not moved.
        expect(tipX(12)).toBe(20);
        expect(tipX(-12)).toBe(44);
        const slid = bubbleFrame(64, 30, 2, 'bottom', 12);
        expect([slid.left, slid.width, slid.reach]).toEqual([0, 64, BUBBLE_TAIL.height * 2]);
    });
});
