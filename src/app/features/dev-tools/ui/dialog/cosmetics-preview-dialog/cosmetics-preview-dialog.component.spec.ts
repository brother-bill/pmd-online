import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { enTranslation } from '../../../../../../testing/fakes/translation';
import { DebugToolsService } from '../../../services/debug-tools.service';
import { CosmeticNudgesService } from '../../../services/cosmetics-preview/cosmetic-nudges.service';
import { AssetService } from '../../../../../core/services/asset.service';
import { ACCESSORIES } from '../../../../../shared/config/accessories.config';
import type { PokemonManifest } from '../../../../../shared/types/sprite-manifest';
import { COSMETIC_FACINGS, COSMETIC_SWEEP_PAGE, facingPlacement } from '../../../lib/cosmetics-preview/cosmetics-preview';
import type {
    CosmeticCellReport,
    CosmeticStageLayout,
    CosmeticStageMissing,
    CosmeticsPreviewStage,
    CosmeticsPreviewStageOptions,
} from '../../../lib/cosmetics-preview/cosmetics-preview';
import { COSMETICS_PREVIEW_STAGE_LOADER, CosmeticsPreviewDialogComponent } from './cosmetics-preview-dialog.component';

/**
 * The cosmetics preview over a fake stage: who may open it, the grid it
 * asks the stage to draw for a species and an outfit, the per-facing
 * readout, a nudge by the arrows and its Export, and a sweep. The stage is
 * the game's own driver and accessory rig (`cosmetics-preview-stage.ts`)
 * and is never booted here; `e2e/tests/cosmetics-preview.spec.ts` draws it.
 */

function manifestOf(id: string, name: string): PokemonManifest {
    return {
        id,
        name,
        default_variant: '0000',
        variants: {
            '0000': { metadata: { id: '0000', name: '0000', path: '0000' }, animations: {} },
            '0000/0001': { metadata: { id: '0000/0001', name: 'Shiny', path: '0000_0001' }, animations: {} },
        },
    };
}

class FakeStage implements CosmeticsPreviewStage {
    readonly layouts: CosmeticStageLayout[] = [];
    readonly calls: string[] = [];
    destroyed = false;
    constructor(readonly options: CosmeticsPreviewStageOptions) {}
    async manifest(species: string): Promise<PokemonManifest | null> {
        this.calls.push(`manifest ${species}`);
        return manifestOf(species, species);
    }
    async render(layout: CosmeticStageLayout): Promise<readonly CosmeticStageMissing[]> {
        this.layouts.push(layout);
        return [];
    }
    setAnchors(on: boolean): void { this.calls.push(`anchors ${on}`); }
    setPlaying(on: boolean): void { this.calls.push(`playing ${on}`); }
    destroy(): void { this.destroyed = true; }
    get last(): CosmeticStageLayout { return this.layouts[this.layouts.length - 1]; }
    /** Report every zoomed cell of the last layout as drawn, each piece visible on its dot. */
    reportAll(): void {
        const cells: CosmeticCellReport[] = this.last.cells.map(cell => ({
            key: cell.key,
            column: cell.column,
            direction: cell.direction,
            animation: cell.animation,
            zoom: cell.zoom,
            rendered: true,
            scale: cell.zoom === 'one' ? 1 : 3,
            pieces: cell.cosmetics.map(def => ({ id: def.id, slot: def.slot, visible: true, anchor: { x: 12, y: 14 }, at: { x: 12, y: 7 } })),
        }));
        this.options.onReport(cells);
    }
}

interface Mounted {
    root: HTMLElement;
    stage: () => FakeStage;
    loads: ReturnType<typeof vi.fn>;
    destroy: () => void;
}

async function mount(allowed = true): Promise<Mounted> {
    let stage: FakeStage | null = null;
    const loads = vi.fn(async () => async (options: CosmeticsPreviewStageOptions) => (stage = new FakeStage(options)));
    TestBed.configureTestingModule({
        imports: [CosmeticsPreviewDialogComponent],
        providers: [
            { provide: DebugToolsService, useValue: { canUseDevTools: () => allowed } },
            { provide: COSMETICS_PREVIEW_STAGE_LOADER, useValue: loads },
            { provide: AssetService, useValue: { getAssetUrl: (rel: string) => `https://cdn.test/${rel}` } },
            { provide: TranslationService, useValue: enTranslation() },
        ],
    });
    const fixture = TestBed.createComponent(CosmeticsPreviewDialogComponent);
    document.body.appendChild(fixture.nativeElement as HTMLElement);
    await settle();
    return {
        root: fixture.nativeElement as HTMLElement,
        stage: () => {
            if (!stage) throw new Error('no stage');
            return stage;
        },
        loads,
        destroy: () => fixture.destroy(),
    };
}

async function settle(): Promise<void> {
    for (let i = 0; i < 5; i++) {
        await TestBed.inject(ApplicationRef).whenStable();
        await new Promise(resolve => setTimeout(resolve, 0));
    }
}

const byTestId = <T extends HTMLElement = HTMLElement>(root: HTMLElement, id: string) => {
    const el = root.querySelector<T>(`[data-testid="${id}"]`);
    if (!el) throw new Error(`no ${id}`);
    return el;
};

async function click(root: HTMLElement, id: string): Promise<void> {
    byTestId<HTMLButtonElement>(root, id).click();
    await settle();
}

afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
    document.body.innerHTML = '';
});

describe('the cosmetics preview gate', () => {
    it('a player who reaches the dialog gets the locked notice, and no stage is fetched', async () => {
        const { root, loads } = await mount(false);
        expect(byTestId(root, 'cosmetics-locked').textContent).toContain('developer tool');
        expect(root.querySelector('[data-testid="cosmetics-stage"]')).toBeNull();
        expect(loads).not.toHaveBeenCalled();
    });
});

describe('the eight facings', () => {
    it('opens on a species in glasses and a hat: every facing, for Idle and Walk, zoomed on both grounds and at 1x', async () => {
        const { root, stage } = await mount();
        expect(stage().calls).toContain('manifest 0025');
        const layout = stage().last;
        const zoomed = layout.cells.filter(c => c.zoom === 'fit');
        expect(new Set(zoomed.map(c => c.direction))).toEqual(new Set(COSMETIC_FACINGS));
        expect(new Set(layout.cells.map(c => c.animation))).toEqual(new Set(['Idle', 'Walk']));
        expect(new Set(zoomed.map(c => c.ground))).toEqual(new Set(['light', 'dark']));
        expect(layout.cells.some(c => c.zoom === 'one')).toBe(true);
        expect(zoomed[0].cosmetics.map(d => d.id)).toEqual(['top-hat', 'sunglasses']);
        expect(byTestId(root, 'cosmetics-current-species').textContent).toContain('Pikachu');
    });

    it('picks Piplup from the search, a hat and glasses, and reads eight drawn facings back', async () => {
        const { root, stage } = await mount();
        const search = byTestId<HTMLInputElement>(root, 'cosmetics-search');
        search.value = 'piplup';
        search.dispatchEvent(new Event('input'));
        await settle();
        await click(root, 'cosmetics-species-0393');
        await click(root, 'cosmetics-slot-hat');
        await click(root, 'cosmetics-piece-straw-hat');
        await click(root, 'cosmetics-slot-face');
        await click(root, 'cosmetics-piece-sunglasses');
        const layout = stage().last;
        expect(new Set(layout.cells.map(c => c.species))).toEqual(new Set(['0393']));
        expect(layout.cells[0].cosmetics.map(d => d.id)).toEqual(['straw-hat', 'sunglasses']);

        stage().reportAll();
        await settle();
        for (const facing of COSMETIC_FACINGS) {
            const row = byTestId(root, `cosmetics-facing-${facing}`);
            expect(row.getAttribute('data-rendered')).toBe('true');
            expect(row.getAttribute('data-visible-pieces')).toBe('2');
        }
        expect(byTestId(root, 'cosmetics-facing-right').textContent).toContain('12, 14');
    });

    it('a shiny coat is drawn with the same nudges as its base', async () => {
        const { root, stage } = await mount();
        await click(root, 'cosmetics-variant-0000/0001');
        expect(stage().last.cells[0].variantId).toBe('0000/0001');
    });

    it('turns the anchors on and holds the animation through the stage', async () => {
        const { root, stage } = await mount();
        await click(root, 'cosmetics-anchors');
        await click(root, 'cosmetics-play');
        expect(stage().calls).toContain('anchors true');
        expect(stage().calls).toContain('playing false');
    });

    it('adds Attack as its own row, and keeps at least one animation and one ground on', async () => {
        const { root, stage } = await mount();
        await click(root, 'cosmetics-anim-Attack');
        expect(new Set(stage().last.cells.map(c => c.animation))).toEqual(new Set(['Idle', 'Walk', 'Attack']));
        await click(root, 'cosmetics-ground-light');
        await click(root, 'cosmetics-ground-dark');
        expect(new Set(stage().last.cells.filter(c => c.zoom === 'fit').map(c => c.ground))).toEqual(new Set(['dark']));
    });
});

describe('nudging and Export', () => {
    it('the armed button owns the arrows: a nudge moves that slot in that facing only, and survives a new page', async () => {
        const { root, stage } = await mount();
        await click(root, 'cosmetics-slot-face');
        await click(root, 'cosmetics-pick-facing-right');
        const button = byTestId<HTMLButtonElement>(root, 'cosmetics-nudge-arrows');
        // Unarmed, the arrows are the dialog's walk: nothing moves.
        button.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
        expect(TestBed.inject(CosmeticNudgesService).count()).toBe(0);
        expect(button.hasAttribute('data-pmd-arrow-owner')).toBe(false);

        await click(root, 'cosmetics-nudge-arrows');
        expect(button.hasAttribute('data-pmd-arrow-owner')).toBe(true);
        for (const key of ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowLeft']) {
            const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
            button.dispatchEvent(event);
            expect(event.defaultPrevented).toBe(true);
        }
        await settle();
        expect(byTestId(root, 'cosmetics-nudge-target').textContent).toContain('moved -1, 3');

        const glasses = ACCESSORIES.find(d => d.id === 'sunglasses')!;
        const was = facingPlacement(glasses, 'right').offset;
        const cellAt = (facing: string) => stage().last.cells.find(c => c.direction === facing && c.zoom === 'fit')!;
        const worn = (facing: string) => cellAt(facing).cosmetics.find(d => d.id === 'sunglasses')!;
        expect(facingPlacement(worn('right'), 'right').offset).toEqual({ x: was.x - 1, y: was.y + 3 });
        expect(facingPlacement(worn('left'), 'left').offset).toEqual(facingPlacement(glasses, 'left').offset);
        // The hat is another slot: not moved.
        const hat = cellAt('right').cosmetics.find(d => d.slot === 'hat')!;
        expect(hat).toBe(ACCESSORIES.find(d => d.id === hat.id));

        await click(root, 'cosmetics-nudge-reset');
        expect(TestBed.inject(CosmeticNudgesService).count()).toBe(0);
    });

    it('the arrow buttons nudge too, and Export hands every nudge back as data', async () => {
        // jsdom navigates on an anchor click; the download is the browser's.
        const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
        const { root } = await mount();
        await click(root, 'cosmetics-pick-facing-down');
        await click(root, 'cosmetics-nudge-ArrowUp');
        await click(root, 'cosmetics-export');
        expect(byTestId(root, 'cosmetics-export-status').textContent).toContain('Exported 1 nudge');
        expect(download).toHaveBeenCalledTimes(1);
        const data = TestBed.inject(CosmeticNudgesService).exportData(() => 'Pikachu');
        expect(data.rows).toEqual([expect.objectContaining({ species: '0025', slot: 'hat', facing: 'down', dx: 0, dy: -1, piece: 'top-hat' })]);
        await click(root, 'cosmetics-clear');
        expect(TestBed.inject(CosmeticNudgesService).count()).toBe(0);
    });
});

describe('the sweep', () => {
    it('lays the outfit over a page of species in one facing, and pages on', async () => {
        const { root, stage } = await mount();
        await click(root, 'cosmetics-mode-sweep');
        await click(root, 'cosmetics-pick-facing-left');
        const first = stage().last;
        const species = new Set(first.cells.map(c => c.species));
        expect(species.size).toBe(COSMETIC_SWEEP_PAGE);
        expect(new Set(first.cells.map(c => c.direction))).toEqual(new Set(['left']));
        expect(new Set(first.cells.map(c => c.animation))).toEqual(new Set(['Idle']));
        await click(root, 'cosmetics-sweep-next');
        const next = new Set(stage().last.cells.map(c => c.species));
        expect([...next].some(id => species.has(id))).toBe(false);
        expect(byTestId(root, 'cosmetics-sweep-page').textContent).toContain('Page 2');
    });

    it('or one species in every piece of a slot', async () => {
        const { root, stage } = await mount();
        await click(root, 'cosmetics-mode-sweep');
        await click(root, 'cosmetics-slot-face');
        await click(root, 'cosmetics-sweep-pieces');
        const cells = stage().last.cells.filter(c => c.zoom === 'fit' && c.ground === 'light');
        expect(new Set(cells.map(c => c.species))).toEqual(new Set(['0025']));
        expect(cells.every(c => c.cosmetics.length === 1 && c.cosmetics[0].slot === 'face')).toBe(true);
        const faces = ACCESSORIES.filter(d => d.slot === 'face');
        expect(cells.map(c => c.cosmetics[0].id)).toEqual(faces.slice(0, COSMETIC_SWEEP_PAGE).map(d => d.id));
    });
});
