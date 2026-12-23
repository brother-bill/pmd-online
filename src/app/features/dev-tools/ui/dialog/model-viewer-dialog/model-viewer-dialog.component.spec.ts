import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';

import { enTranslation } from '../../../../../../testing/fakes/translation';
import { AssetService } from '../../../../../core/services/asset.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { ModelPrefetchService } from '../../../../../core/services/graphics/model-prefetch.service';
import { UiSettingsService } from '../../../../../core/services/ui-settings/ui-settings.service';
import type { StageTime } from '../../../../../shared/lib/three/stage-time';
import { MODEL_IDS, MODEL_REGISTRY } from '../../../../../shared/config/model-registry';
import type { ModelManifest } from '../../../../../shared/lib/graphics/model-tiers';
import type {
    ModelViewerRequest,
    ModelViewerShown,
    ModelViewerStage,
    ModelViewerStageDeps,
} from '../../../lib/model-viewer/model-viewer';
import { DebugToolsService } from '../../../services/debug-tools.service';
import { MODEL_VIEWER_STAGE_LOADER, ModelViewerDialogComponent, modelViewerRegistry } from './model-viewer-dialog.component';

/**
 * The model viewer dialog over a fake stage: opening it lists every
 * registry id and asks for nothing (no stage chunk, no manifest, no file);
 * choosing a row builds the stage once and asks it for that one model;
 * choosing another asks for that one; closing disposes the stage. What the
 * real stage frees, and what it requests from the CDN, is
 * `model-viewer-stage.spec.ts`'s.
 */

class FakeStage implements ModelViewerStage {
    readonly shows: ModelViewerRequest[] = [];
    readonly calls: string[] = [];
    disposed = false;
    answer: ModelViewerShown = {
        kind: 'loaded',
        facts: {
            url: 'https://cdn.test/models/bench.desktop.glb',
            tier: 'desktop',
            bytes: 4096,
            triangles: 1200,
            meshes: 2,
            textures: [{ width: 1024, height: 1024 }],
            size: { x: 1.19, y: 0.5, z: 0.4 },
            room: null,
        },
    };
    constructor(readonly deps: ModelViewerStageDeps) {}
    async show(request: ModelViewerRequest): Promise<ModelViewerShown> {
        this.shows.push(request);
        return this.answer;
    }
    setTime(time: StageTime): void { this.calls.push(`time ${time}`); }
    turn(direction: -1 | 1): void { this.calls.push(`turn ${direction}`); }
    zoom(direction: -1 | 1): void { this.calls.push(`zoom ${direction}`); }
    wheel(deltaPx: number): void { this.calls.push(`wheel ${deltaPx}`); }
    reset(): void { this.calls.push('reset'); }
    resize(): void { /* sized by the host */ }
    dispose(): void { this.disposed = true; }
}

async function settle(): Promise<void> {
    for (let i = 0; i < 4; i++) {
        await TestBed.inject(ApplicationRef).whenStable();
        await new Promise(resolve => setTimeout(resolve, 0));
    }
}

async function mount(opts: { allowed?: boolean; data?: { id?: string }; manifest?: ModelManifest | null } = {}) {
    let stage: FakeStage | null = null;
    const loads = vi.fn(async () => (deps: ModelViewerStageDeps) => {
        stage = new FakeStage(deps);
        return stage;
    });
    const manifest = vi.fn(async (): Promise<ModelManifest | null> =>
        opts.manifest === undefined ? { models: { bench: { phone: 1000, desktop: 4096, high: 9000 } } } : opts.manifest);
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const walkFocus = vi.fn();
    TestBed.configureTestingModule({
        imports: [ModelViewerDialogComponent],
        providers: [
            { provide: DebugToolsService, useValue: { canUseDevTools: () => opts.allowed ?? true } },
            { provide: MODEL_VIEWER_STAGE_LOADER, useValue: loads },
            { provide: AssetService, useValue: { getAssetUrl: (rel: string) => `https://cdn.test/${rel}`, getBaseOverride: () => null } },
            { provide: ModelPrefetchService, useValue: { manifest } },
            { provide: UiSettingsService, useValue: { reduceMotion: () => false } },
            { provide: DialogService, useValue: { walkFocus } },
            { provide: DialogRef, useValue: { close: vi.fn() } },
            { provide: DIALOG_DATA, useValue: opts.data ?? {} },
            { provide: TranslationService, useValue: enTranslation() },
        ],
    });
    const fixture = TestBed.createComponent(ModelViewerDialogComponent);
    document.body.appendChild(fixture.nativeElement as HTMLElement);
    await settle();
    const root = fixture.nativeElement as HTMLElement;
    return {
        root,
        fixture,
        loads,
        manifest,
        fetchSpy,
        walkFocus,
        stage: () => stage as FakeStage | null,
        rows: () => [...root.querySelectorAll<HTMLButtonElement>('[data-testid="model-viewer-list"] .lib-game-menu-item')],
        byTestId: <T extends HTMLElement = HTMLElement>(id: string) => root.querySelector<T>(`[data-testid="${id}"]`),
    };
}

/** The list row for a registry id, by its label (`name · id`, or the id). */
function rowFor(rows: HTMLButtonElement[], id: string): HTMLButtonElement {
    const row = rows.find(button => {
        const text = button.textContent?.trim() ?? '';
        return text === id || text.endsWith(` · ${id}`) || text.startsWith(`${id} ·`);
    });
    if (!row) throw new Error(`no row for ${id}`);
    return row;
}

afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
    document.body.innerHTML = '';
});

describe('the model viewer gate', () => {
    it('anyone who reaches it with the gate shut gets the locked notice, and no list or stage', async () => {
        const { byTestId, loads, manifest } = await mount({ allowed: false });
        expect(byTestId('model-viewer-locked')).not.toBeNull();
        expect(byTestId('model-viewer-list')).toBeNull();
        expect(byTestId('model-viewer-stage')).toBeNull();
        expect(loads).not.toHaveBeenCalled();
        expect(manifest).not.toHaveBeenCalled();
    });
});

describe('opening the viewer loads nothing but names', () => {
    it('lists every registry id, with no stage chunk, no manifest and no request', async () => {
        const { rows, loads, manifest, fetchSpy, byTestId } = await mount();
        expect(rows()).toHaveLength(MODEL_IDS.length);
        expect(byTestId('model-viewer-count')?.textContent).toContain(`${MODEL_IDS.length} of ${MODEL_IDS.length}`);
        expect(loads).not.toHaveBeenCalled();
        expect(manifest).not.toHaveBeenCalled();
        expect(fetchSpy).not.toHaveBeenCalled();
        expect(byTestId('model-viewer-status')?.textContent).toContain('Nothing is loaded');
    });

    it('filters by kind and by text', async () => {
        const { root, rows, fixture } = await mount();
        root.querySelector<HTMLButtonElement>('[data-kind="flower"]')!.click();
        await settle();
        const flowers = rows().map(row => row.textContent?.trim());
        expect(flowers.length).toBeGreaterThan(0);
        expect(flowers.every(text => text?.startsWith('flower_'))).toBe(true);
        const search = root.querySelector<HTMLInputElement>('[data-testid="model-viewer-search"]')!;
        search.value = 'rose';
        search.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        await settle();
        expect(rows().map(row => row.textContent?.trim())).toEqual(['flower_rose_bloom']);
    });

    it('a placeholder row says so in the list', async () => {
        const { rows } = await mount();
        expect(MODEL_REGISTRY['forest-tree'].status).toBe('placeholder');
        expect(rowFor(rows(), 'forest-tree').textContent).toContain('placeholder');
    });
});

describe('choosing a row', () => {
    it('builds the stage once and asks it for that one model', async () => {
        const { rows, loads, stage, manifest, byTestId } = await mount();
        rowFor(rows(), 'bench').click();
        await settle();
        expect(loads).toHaveBeenCalledTimes(1);
        expect(stage()?.shows).toEqual([{ id: 'bench', tier: 'desktop', placed: false }]);
        expect(manifest).toHaveBeenCalled();
        expect(stage()?.deps.resolveUrl('models/bench.desktop.glb')).toBe('https://cdn.test/models/bench.desktop.glb');
        const facts = byTestId('model-viewer-facts')!.textContent!;
        expect(facts).toContain('size 1.19');
        expect(facts).toContain('base 0.289');
        expect(facts).toContain('https://cdn.test/models/bench.desktop.glb');
        expect(facts).toContain('1200 triangles in 2 meshes');
        expect(facts).toContain('1024×1024');
        // Each tier's size from the manifest.
        expect(byTestId('model-viewer-stage')).not.toBeNull();
        const tiers = [...document.querySelectorAll<HTMLButtonElement>('[data-tier]')].map(button => button.textContent?.trim());
        expect(tiers).toEqual(['Phone · 1000 B', 'Desktop · 4.0 KB', 'High · 8.8 KB']);
    });

    it('another row asks for that one, on the same stage', async () => {
        const { rows, loads, stage } = await mount();
        rowFor(rows(), 'bench').click();
        await settle();
        rowFor(rows(), 'pot').click();
        await settle();
        expect(loads).toHaveBeenCalledTimes(1);
        expect(stage()?.shows.map(request => request.id)).toEqual(['bench', 'pot']);
    });

    it('a tier, the light and "as placed" each go to the stage; a missing file is named', async () => {
        const { root, rows, stage, byTestId } = await mount();
        rowFor(rows(), 'bench').click();
        await settle();
        root.querySelector<HTMLButtonElement>('[data-tier="phone"]')!.click();
        await settle();
        expect(stage()?.shows.at(-1)).toEqual({ id: 'bench', tier: 'phone', placed: false });
        root.querySelector<HTMLButtonElement>('[data-time="night"]')!.click();
        expect(stage()?.calls).toContain('time night');
        stage()!.answer = { kind: 'missing', urls: ['https://cdn.test/models/bench.phone.glb'] };
        byTestId<HTMLInputElement>('model-viewer-placed')!.click();
        await settle();
        expect(stage()?.shows.at(-1)).toEqual({ id: 'bench', tier: 'phone', placed: true });
        expect(byTestId('model-viewer-status')?.textContent).toContain('missing');
        expect(byTestId('model-viewer-status')?.textContent).toContain('models/bench.phone.glb');
        // The 2D sprite beside the stage, from the row's own sheet.
        expect(byTestId('model-viewer-sprite')?.querySelector('img')?.getAttribute('src')).toMatch(/^https:\/\/cdn\.test\/objects\/.+\.png$/);
    });

    it('turn, zoom and reset are buttons, so a pad, a key and a tap all reach them', async () => {
        const { rows, stage, byTestId } = await mount();
        rowFor(rows(), 'bench').click();
        await settle();
        byTestId<HTMLButtonElement>('model-viewer-turn-left')!.click();
        byTestId<HTMLButtonElement>('model-viewer-turn-right')!.click();
        expect(stage()?.calls).toEqual(expect.arrayContaining(['turn -1', 'turn 1']));
        for (const button of document.querySelectorAll<HTMLButtonElement>('.controls button')) {
            expect(button.hasAttribute('libgamebtn'), button.textContent ?? '').toBe(true);
        }
    });

    it('opened on an id (the Furniture in 3D panel\'s "View model"), it shows that one at once', async () => {
        const { stage, loads } = await mount({ data: { id: 'bookshelf' } });
        await settle();
        expect(loads).toHaveBeenCalledTimes(1);
        expect(stage()?.shows).toEqual([{ id: 'bookshelf', tier: 'desktop', placed: false }]);
    });

    it('closing disposes the stage', async () => {
        const { rows, stage, fixture } = await mount();
        rowFor(rows(), 'bench').click();
        await settle();
        fixture.destroy();
        expect(stage()?.disposed).toBe(true);
    });
});

describe('tier sizes on a manifest that does not list the model', () => {
    const tierLabels = () => [...document.querySelectorAll<HTMLButtonElement>('[data-tier]')].map(button => button.textContent?.trim());
    const dome = (tier: string) => `https://cdn.test/models/house_dome.${tier}.glb`;

    /** A CDN answering HEADs from a table: a size is a 200 with that Content-Length, null a 404. */
    function heads(fetchSpy: Awaited<ReturnType<typeof mount>>['fetchSpy'], table: Record<string, number | null>) {
        fetchSpy.mockImplementation(async (input: RequestInfo | URL) => {
            const bytes = table[String(input)];
            return bytes === undefined || bytes === null
                ? new Response(null, { status: 404 })
                : new Response(null, { status: 200, headers: { 'content-length': String(bytes) } });
        });
    }

    it('HEADs the three tier files and shows each size from Content-Length, not "not in the manifest"', async () => {
        // A stale copy at the edge: the manifest answers, but lists only an older model.
        const { rows, fetchSpy, root, fixture } = await mount({ manifest: { models: { bench: { desktop: 4096 } } } });
        heads(fetchSpy, { [dome('phone')]: 152_004, [dome('desktop')]: 512_331, [dome('high')]: 1_480_212 });
        const search = root.querySelector<HTMLInputElement>('[data-testid="model-viewer-search"]')!;
        search.value = 'house_dome';
        search.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        await settle();
        rowFor(rows(), 'house_dome').click();
        await settle();
        const asked = fetchSpy.mock.calls.map(([url, init]) => `${init?.method} ${String(url)}`);
        expect(asked).toEqual([`HEAD ${dome('phone')}`, `HEAD ${dome('desktop')}`, `HEAD ${dome('high')}`]);
        expect(tierLabels()).toEqual(['Phone · 148.4 KB', 'Desktop · 500.3 KB', 'High · 1.41 MB']);
        expect(tierLabels().join(' ')).not.toContain('not in the manifest');
        // The loaded file's size comes from its HEAD too.
        expect(root.querySelector('[data-testid="model-viewer-facts"]')!.textContent).not.toContain('size not in the manifest');
    });

    it('says "missing" only for a tier whose HEAD missed, and asks once per model', async () => {
        const { rows, fetchSpy, root, fixture } = await mount({ manifest: null });
        heads(fetchSpy, { [dome('phone')]: 152_004, [dome('desktop')]: 512_331, [dome('high')]: null });
        const search = root.querySelector<HTMLInputElement>('[data-testid="model-viewer-search"]')!;
        search.value = 'house_dome';
        search.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        await settle();
        rowFor(rows(), 'house_dome').click();
        await settle();
        expect(tierLabels()).toEqual(['Phone · 148.4 KB', 'Desktop · 500.3 KB', 'High · missing']);
        root.querySelector<HTMLButtonElement>('[data-tier="phone"]')!.click();
        await settle();
        expect(fetchSpy).toHaveBeenCalledTimes(3);
    });

    it('a model the manifest lists is never HEAD-checked', async () => {
        const { rows, fetchSpy } = await mount();
        rowFor(rows(), 'bench').click();
        await settle();
        expect(fetchSpy).not.toHaveBeenCalled();
    });
});

describe('the list hands Left/Right back to the dialog walk', () => {
    it('so the pad and the arrows can leave it for the controls beside it', async () => {
        const { rows, walkFocus } = await mount();
        rows()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        expect(walkFocus).toHaveBeenCalledWith(1);
    });
});

describe('modelViewerRegistry', () => {
    it('is the registry itself, unless a staging server promotes the placeholders', () => {
        expect(modelViewerRegistry(false)).toBe(MODEL_REGISTRY);
        expect(modelViewerRegistry(true)['forest-tree'].status).toBe('shipped');
    });
});
