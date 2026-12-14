import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { REGIONS } from '../../config/regions/regions.config';
import { setReducedMotionOverride } from '../../lib/motion/reduced-motion';
import { enText } from '../../../../testing/en-pack';
import { REGION_ICON_ART } from './region-icon.art';
import { RegionIconComponent, regionIconLayers, runsToPaths } from './region-icon.component';
import {
    REGION_ICON_IDS,
    REGION_ICON_REGION_IDS,
    REGION_ICON_SIZES,
    type RegionIconId,
    type RegionIconSize,
} from './region-icon.types';

/** The 15 region icons (doc 69 §8.2, ticket F5; the seeded runs' two, doc 87 §4.4). */

const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const SOURCE = readFileSync(
    join(nodeProcess?.cwd() ?? '', 'src/app/shared/components/region-icon/region-icon.component.ts'),
    'utf8',
);

/** Second frames of a two-frame loop start hidden, so frame 0 leaves them out. */
const HIDDEN_AT_REST = new Set(['hand-b', 'flame-b', 'fire-b']);

function luminance(hex: string): number {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The icon at rest as a 32x32 greyscale picture; -1 is transparent. */
function picture(id: RegionIconId): number[] {
    const px = new Array<number>(32 * 32).fill(-1);
    for (const layer of regionIconLayers(id)) {
        if (HIDDEN_AT_REST.has(layer.name)) continue;
        for (const r of layer.rects) {
            for (let x = r.x; x < r.x + r.w; x++) px[r.y * 32 + x] = luminance(r.fill);
        }
    }
    return px;
}

/** Halve to 16x16 the way a browser's nearest-neighbour would: the top-left pixel of each 2x2. */
function at16(px: number[]): number[] {
    const out: number[] = [];
    for (let y = 0; y < 32; y += 2) for (let x = 0; x < 32; x += 2) out.push(px[y * 32 + x]);
    return out;
}

const silhouetteDiff = (a: number[], b: number[]) => a.filter((v, i) => (v < 0) !== (b[i] < 0)).length;
const greyDiff = (a: number[], b: number[]) =>
    a.reduce((sum, v, i) => sum + Math.abs(Math.max(v, 0) - Math.max(b[i], 0)), 0) / a.length;

const transStub = { instant: (key: string) => enText(key) };

function render(inputs: { region: RegionIconId; size?: RegionIconSize; decorative?: boolean; label?: string }) {
    TestBed.configureTestingModule({
        imports: [RegionIconComponent],
        providers: [{ provide: TranslationService, useValue: transStub }],
    });
    const fixture = TestBed.createComponent(RegionIconComponent);
    for (const [key, value] of Object.entries(inputs)) fixture.componentRef.setInput(key, value);
    fixture.detectChanges();
    const svg = (fixture.nativeElement as HTMLElement).querySelector('svg')!;
    return { fixture, svg };
}

describe('region icons: the art', () => {
    it('has one icon per region, plus the Pit, the raid, a Base Camp and the two seeded runs', () => {
        expect([...REGION_ICON_REGION_IDS].sort()).toEqual(REGIONS.map(r => r.id).sort());
        expect(REGION_ICON_IDS).toHaveLength(15);
        expect(Object.keys(REGION_ICON_ART).sort()).toEqual([...REGION_ICON_IDS].sort());
    });

    it.each(REGION_ICON_IDS)('%s sits on the 32-unit grid, one colour per cell per layer', id => {
        for (const layer of regionIconLayers(id)) {
            const seen = new Set<number>();
            for (const r of layer.rects) {
                expect(Number.isInteger(r.x) && Number.isInteger(r.y) && Number.isInteger(r.w)).toBe(true);
                expect(r.x).toBeGreaterThanOrEqual(0);
                expect(r.w).toBeGreaterThan(0);
                expect(r.x + r.w).toBeLessThanOrEqual(32);
                expect(r.y).toBeLessThan(32);
                expect(r.fill).toMatch(/^#[0-9a-f]{6}$/);
                for (let x = r.x; x < r.x + r.w; x++) {
                    expect(seen.has(r.y * 32 + x), `${layer.name} ${x},${r.y}`).toBe(false);
                    seen.add(r.y * 32 + x);
                }
            }
        }
        // Doc 31's outline, in every icon.
        expect(REGION_ICON_ART[id].palette['o']).toBe('#1c1533');
    });

    it.each(REGION_ICON_IDS)('%s loops on its own layers, and every animated layer exists', id => {
        const art = REGION_ICON_ART[id];
        const names = art.layers.map(l => l.name);
        const selectors = [...SOURCE.matchAll(new RegExp(`\\[data-anim='${art.anim}'\\] \\.layer-([a-z0-9-]+)`, 'g'))].map(
            m => m[1],
        );
        const orbit = SOURCE.includes(`[data-anim='${art.anim}'] [class*='layer-glint-']`);
        expect(selectors.length + (orbit ? 1 : 0)).toBeGreaterThan(0);
        for (const layer of selectors) expect(names, `${art.anim} animates .layer-${layer}`).toContain(layer);
        // A loop between 1.5s and 3s (doc 69 §8.2).
        const block = SOURCE.split(`[data-anim='${art.anim}']`).slice(1).map(part => part.slice(0, 200));
        for (const part of block) {
            const seconds = /animation: [a-z-]+ ([\d.]+)s/.exec(part)?.[1];
            if (seconds) {
                const s = Number(seconds);
                // The two-frame flickers are short frames inside a longer look; the loops themselves are 1.5-3s.
                expect(s >= 1.5 || /frame-[ab]/.test(part)).toBe(true);
                expect(s).toBeLessThanOrEqual(3);
            }
        }
    });

    it('gives each icon its own silhouette, at 32px and at 16px', () => {
        const pics = REGION_ICON_IDS.map(id => [id, picture(id)] as const);
        for (let i = 0; i < pics.length; i++) {
            for (let j = i + 1; j < pics.length; j++) {
                const [a, pa] = pics[i];
                const [b, pb] = pics[j];
                // At least ~10% of the cells differ in coverage (measured minimum: 111 of 1024).
                expect(silhouetteDiff(pa, pb), `${a} vs ${b}`).toBeGreaterThanOrEqual(100);
                const s16 = silhouetteDiff(at16(pa), at16(pb)) >= 13;
                const t16 = greyDiff(at16(pa), at16(pb)) >= 0.12;
                expect(s16 || t16, `${a} vs ${b} at 16px`).toBe(true);
            }
        }
    });

    // Measured minimum 0.127 (mean per-cell luminance difference, 0..1).
    it('reads apart in greyscale (luminance alone), pair by pair', () => {
        for (let i = 0; i < REGION_ICON_IDS.length; i++) {
            for (let j = i + 1; j < REGION_ICON_IDS.length; j++) {
                const a = picture(REGION_ICON_IDS[i]);
                const b = picture(REGION_ICON_IDS[j]);
                expect(greyDiff(a, b), `${REGION_ICON_IDS[i]} vs ${REGION_ICON_IDS[j]}`).toBeGreaterThanOrEqual(0.1);
            }
        }
    });
});

describe('RegionIconComponent', () => {
    afterEach(() => {
        setReducedMotionOverride(undefined);
        TestBed.resetTestingModule();
    });

    it('is hidden from screen readers beside a name, and never focusable', () => {
        const { svg } = render({ region: 'the-sealed-coast' });
        expect(svg.getAttribute('aria-hidden')).toBe('true');
        expect(svg.hasAttribute('role')).toBe(false);
        expect(svg.hasAttribute('aria-label')).toBe(false);
        expect(svg.getAttribute('focusable')).toBe('false');
        expect(svg.hasAttribute('tabindex')).toBe(false);
    });

    it('is a named image when it stands alone', () => {
        const { svg } = render({ region: 'the-sealed-coast', decorative: false });
        expect(svg.getAttribute('role')).toBe('img');
        expect(svg.getAttribute('aria-label')).toBe('The Sealed Coast');
        expect(svg.hasAttribute('aria-hidden')).toBe(false);
    });

    it.each<[RegionIconId, string]>([
        ['pit', 'The Pit'],
        ['raid', 'Weekly Raid'],
        ['camp', 'Base Camp'],
        ['the-worlds-edge', "The World's Edge"],
    ])('names %s from en.json', (region, name) => {
        expect(render({ region, decorative: false }).svg.getAttribute('aria-label')).toBe(name);
    });

    it('takes a caller name over the region name', () => {
        const { svg } = render({ region: 'raid', decorative: false, label: 'Raid: Groudon' });
        expect(svg.getAttribute('aria-label')).toBe('Raid: Groudon');
    });

    it.each(REGION_ICON_SIZES)('draws at %ipx on a 32-unit viewBox, crisp', size => {
        const { svg } = render({ region: 'the-hometown-wilds', size });
        expect(svg.getAttribute('width')).toBe(String(size));
        expect(svg.getAttribute('height')).toBe(String(size));
        expect(svg.getAttribute('viewBox')).toBe('0 0 32 32');
        expect(SOURCE).toContain('shape-rendering: crispEdges');
    });

    it('draws every layer as one path per colour, its animation keyed on the icon', () => {
        const { svg } = render({ region: 'the-riven-hours' });
        expect(svg.getAttribute('data-anim')).toBe('tick');
        const layers = [...svg.querySelectorAll('g')].map(g => g.getAttribute('class'));
        expect(layers).toEqual(['layer layer-base', 'layer layer-hand-a', 'layer layer-hand-b', 'layer layer-pin']);
        const colours = regionIconLayers('the-riven-hours').reduce((n, l) => n + new Set(l.rects.map(r => r.fill)).size, 0);
        expect(svg.querySelectorAll('path').length).toBe(colours);
        // A rect per run made the gate's Map view build 2,332 SVG elements in
        // one frame (owner playtest 2026-11-04: "unresponsive"). Keep it lean.
        expect(svg.querySelectorAll('rect').length).toBe(0);
    });

    it.each(REGION_ICON_IDS)('%s: the paths cover exactly the cells the runs do, in their colours', id => {
        for (const layer of regionIconLayers(id)) {
            const fromRuns = new Map<number, string>();
            for (const r of layer.rects) for (let x = r.x; x < r.x + r.w; x++) fromRuns.set(r.y * 32 + x, r.fill);
            const fromPaths = new Map<number, string>();
            for (const path of runsToPaths(layer.rects)) {
                for (const m of path.d.matchAll(/M(\d+) (\d+)h(\d+)v1h-(\d+)z/g)) {
                    const [x, y, w, back] = m.slice(1).map(Number);
                    expect(back).toBe(w);
                    for (let c = x; c < x + w; c++) fromPaths.set(y * 32 + c, path.fill);
                }
                expect(path.d.replace(/M\d+ \d+h\d+v1h-\d+z/g, '')).toBe('');
            }
            expect(fromPaths).toEqual(fromRuns);
        }
    });

    it('holds still under reduced motion, and follows the setting live', () => {
        setReducedMotionOverride(true);
        const { fixture, svg } = render({ region: 'the-lantern-marches' });
        expect(svg.classList.contains('still')).toBe(true);
        setReducedMotionOverride(false);
        fixture.detectChanges();
        expect(svg.classList.contains('still')).toBe(false);
        // The still rule turns every layer's loop off, so the first frame holds.
        expect(SOURCE).toMatch(/\.still \.layer \{\s*animation: none !important;/);
    });
});
