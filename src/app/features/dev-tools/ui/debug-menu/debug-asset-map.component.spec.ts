import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { AssetService } from '../../../../core/services/asset.service';
import { SheetLoaderService } from '../../../../core/services/sheet-loader/sheet-loader.service';
import { EXCLUSIVE_ITEM_ART, EXCLUSIVE_ITEM_ART_PENDING } from '../../../../shared/config/exclusive-item-art.config';
import { AssetGalleryService } from '../../services/gallery/asset-gallery.service';
import { DebugAssetMapComponent } from './debug-asset-map.component';

vi.mock('phaser', async () => (await import('../../../../../testing/phaser.mock')).phaserModuleMock());

/** Red Silk draws with a PMDO file the CDN carries, so a 404 on it is a fault. */
const SHIPPED_NAME = 'Red Silk';
const SHIPPED_KEY = 'item/Silk_Red.None.png';

function blobText(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => reject(reader.error);
        reader.readAsText(blob);
    });
}

function mount() {
    TestBed.configureTestingModule({
        imports: [DebugAssetMapComponent],
        providers: [
            { provide: AssetService, useValue: { getAssetUrl: (key: string) => `https://cdn.test/${key}` } },
            { provide: AssetGalleryService, useValue: { verdictOf: () => null, allVerdicts: () => ({}) } },
            { provide: SheetLoaderService, useValue: { list: () => [] } },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
        ],
    });
    const fixture = TestBed.createComponent(DebugAssetMapComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    el.querySelector<HTMLButtonElement>('[data-testid="asset-map-exclusive-tab"]')!.click();
    fixture.detectChanges();
    return { fixture, el };
}

function rowNamed(el: HTMLElement, name: string): HTMLTableRowElement {
    const img = el.querySelector<HTMLImageElement>(`[data-testid="asset-map-exclusive"] img[alt="${name}"]`);
    if (!img) throw new Error(`no exclusive row for ${name}`);
    return img.closest('tr')!;
}

/** Export JSON's document, with the download and the clipboard faked. */
async function exportDoc(fixture: ReturnType<typeof mount>['fixture'], el: HTMLElement): Promise<Record<string, unknown>> {
    const texts: Promise<string>[] = [];
    const original = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
    URL.createObjectURL = vi.fn((made: Blob) => {
        texts.push(blobText(made));
        return 'blob:pmd/asset-map';
    });
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    // Export also carries the Catalog tab's item manifest, which walks every
    // game table (~4 s in jsdom). It is that tab's subject, with its own spec
    // (`item-manifest.spec.ts`), so here it is one stand-in row.
    vi.spyOn(
        DebugAssetMapComponent.prototype as unknown as { catalogEntries(): unknown[] },
        'catalogEntries',
    ).mockReturnValue([{ key: 'manifest-stand-in' }]);
    try {
        const exportButton = [...el.querySelectorAll<HTMLButtonElement>('.map-head button')].find(
            button => button.textContent?.trim() === 'Export JSON',
        )!;
        exportButton.click();
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(el.querySelector('.map-status')).not.toBeNull();
        });
        expect(texts).toHaveLength(1);
        return JSON.parse(await texts[0]!) as Record<string, unknown>;
    } finally {
        click.mockRestore();
        URL.createObjectURL = original.create;
        URL.revokeObjectURL = original.revoke;
    }
}

afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
});

describe('DebugAssetMapComponent, Exclusive tab (doc 88 §8 EX-7.2)', () => {
    it('lists every one of the 910 source items with its icon from the CDN, look, key and source', () => {
        const { el } = mount();
        const rows = el.querySelectorAll('[data-testid="asset-map-exclusive"] tbody tr');
        expect(rows).toHaveLength(910);
        expect(EXCLUSIVE_ITEM_ART).toHaveLength(910);

        const red = rowNamed(el, SHIPPED_NAME);
        expect(red.querySelector('img')!.getAttribute('src')).toBe(`https://cdn.test/${SHIPPED_KEY}`);
        const cells = [...red.querySelectorAll('td')].map(cell => cell.textContent?.trim());
        expect(cells.slice(1)).toEqual(['Red Silk', 'type', 'Silk', 'Red', SHIPPED_KEY, 'shipped', 'pmdo / name']);
        expect(red.classList).not.toContain('broken');
    });

    it('marks a pending key as pending, not broken, and counts each key once', () => {
        // Every look is on the CDN since 2026-12-22, so one stands in as waiting.
        const pendingArt = EXCLUSIVE_ITEM_ART.find(art => art.key === 'item/Torc_Gold.None.png')!;
        const waiting = EXCLUSIVE_ITEM_ART_PENDING as Set<string>;
        waiting.add(pendingArt.key);
        onTestFinished(() => void waiting.delete(pendingArt.key));
        const { el } = mount();
        const row = rowNamed(el, pendingArt.name);
        expect(row.classList).toContain('pending');
        expect(row.querySelectorAll('td')[6]!.textContent?.trim()).toBe('pending');

        const keys = new Set(EXCLUSIVE_ITEM_ART.map(art => art.key)).size;
        const pending = EXCLUSIVE_ITEM_ART_PENDING.size;
        const counts = el.querySelector('[data-testid="asset-map-exclusive-counts"]')!.textContent!.replace(/\s+/g, ' ');
        expect(counts.trim()).toBe(`${keys} keys: ${keys - pending} shipped, ${pending} pending upload, 0 broken`);
    });

    it('marks a row broken when its icon 404s, and counts the key as broken', () => {
        const { fixture, el } = mount();
        rowNamed(el, SHIPPED_NAME).querySelector('img')!.dispatchEvent(new Event('error'));
        fixture.detectChanges();

        const red = rowNamed(el, SHIPPED_NAME);
        expect(red.classList).toContain('broken');
        expect(red.querySelectorAll('td')[6]!.textContent?.trim()).toBe('broken');
        expect(el.querySelector('[data-testid="asset-map-exclusive-counts"]')!.textContent).toMatch(/1 broken/);
    });

    it('breaks every item drawn with a key that 404s, and counts the key once', () => {
        const { fixture, el } = mount();
        const dusts = EXCLUSIVE_ITEM_ART.filter(art => art.key === 'item/Sack_LightBlue.None.png');
        expect(dusts.length).toBeGreaterThan(1);
        rowNamed(el, dusts[0]!.name).querySelector('img')!.dispatchEvent(new Event('error'));
        fixture.detectChanges();

        for (const dust of dusts) expect(rowNamed(el, dust.name).classList, dust.name).toContain('broken');
        expect(el.querySelector('[data-testid="asset-map-exclusive-counts"]')!.textContent).toMatch(/1 broken/);
    });

    it('includes the tab in Export JSON, its counts and every row with its image and state', async () => {
        const { fixture, el } = mount();
        rowNamed(el, SHIPPED_NAME).querySelector('img')!.dispatchEvent(new Event('error'));
        fixture.detectChanges();

        const doc = await exportDoc(fixture, el);
        const exclusive = doc['exclusiveItems'] as {
            counts: { keys: number; shipped: number; pending: number; broken: number };
            rows: { name: string; group: string; key: string; imageUrl: string; imageMissing: boolean; state: string }[];
        };
        expect(exclusive.rows).toHaveLength(910);
        expect(exclusive.counts.broken).toBe(1);
        expect(exclusive.counts.pending).toBe(EXCLUSIVE_ITEM_ART_PENDING.size);
        expect(exclusive.rows.find(row => row.name === SHIPPED_NAME)).toMatchObject({
            group: 'type',
            key: SHIPPED_KEY,
            imageUrl: `https://cdn.test/${SHIPPED_KEY}`,
            imageMissing: true,
            state: 'broken',
            shapeFrom: 'pmdo',
            tintFrom: 'name',
        });
        expect(doc['catalog']).toEqual([{ key: 'manifest-stand-in' }]);
        expect(el.querySelector('.map-status')?.textContent).toContain('910 exclusive items');
    });
});
