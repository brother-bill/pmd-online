import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TranslationService } from '@singularity/ngx-utils';
import { AssetService } from '../../../../../core/services/asset.service';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { GateThumbComponent } from './gate-thumb.component';

/** A row's thumbnail (doc 69 G7): decorative, and down the fallback chain while thumbnails are unpublished. */
describe('GateThumbComponent', () => {
    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                // The region icon names itself through translation; decorative here, so a stub.
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                { provide: AssetService, useValue: { getAssetUrl: (path: string) => `cdn/${path}` } },
                {
                    provide: PortraitLoaderService,
                    useValue: { getManifest: async () => null, preloadTraits: async () => undefined, buildImageUrl: () => '' },
                },
            ],
        });
    });

    afterEach(() => TestBed.resetTestingModule());

    async function render(inputs: Record<string, unknown>): Promise<HTMLElement> {
        const fixture = TestBed.createComponent(GateThumbComponent);
        for (const [key, value] of Object.entries(inputs)) fixture.componentRef.setInput(key, value);
        for (let i = 0; i < 4; i++) {
            TestBed.tick();
            await new Promise(resolve => setTimeout(resolve, 0));
        }
        return fixture.nativeElement as HTMLElement;
    }

    it('an uncleared place shows its region icon, hidden from assistive tech', async () => {
        const host = await render({ tileset: 'TinyWoods', bossSpecies: 'Pikachu', regionId: 'the-hometown-wilds' });
        expect(host.getAttribute('aria-hidden')).toBe('true');
        expect(host.getAttribute('data-source')).toBe('region');
        expect(host.querySelector('app-region-icon svg')!.getAttribute('data-icon')).toBe('the-hometown-wilds');
    });

    it('a cleared place whose boss has no portrait falls on to the region icon; no region, the glyph', async () => {
        const cleared = await render({ bossSpecies: 'Pikachu', cleared: true, regionId: 'the-sealed-coast' });
        expect(cleared.getAttribute('data-source')).toBe('region');
        const bare = await render({ glyph: '∞' });
        expect(bare.getAttribute('data-source')).toBe('glyph');
        expect(bare.textContent).toContain('∞');
    });
});
