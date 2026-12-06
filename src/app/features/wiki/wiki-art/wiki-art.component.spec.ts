import { TestBed } from '@angular/core/testing';
import { PortraitLoaderService } from '../../../shared/lib/portraits/portrait-loader.service';
import type { PortraitManifest } from '../../../shared/lib/portraits/portrait-manifest';
import { getItemDef } from '../../../shared/config/item-registry';
import type { WikiArt } from '../wiki.models';
import { WikiArtComponent } from './wiki-art.component';

/** A manifest with a `Normal` face in every variant the lookup asks for. */
const anyVariant: PortraitManifest = {
    id: '0000',
    default_variant: '0000',
    variants: new Proxy({}, { get: () => ({ path: '0000', traits: ['Normal'] }) }),
};

function loader(manifest: PortraitManifest | null): Partial<PortraitLoaderService> {
    return {
        getManifest: async () => manifest,
        preloadTraits: async () => undefined,
        buildImageUrl: (id: string) => `https://cdn.test/portraits/${id}/Normal.png`,
    };
}

async function render(art: WikiArt, manifest: PortraitManifest | null = anyVariant) {
    TestBed.configureTestingModule({
        imports: [WikiArtComponent],
        providers: [{ provide: PortraitLoaderService, useValue: loader(manifest) }],
    });
    const fixture = TestBed.createComponent(WikiArtComponent);
    fixture.componentRef.setInput('art', art);
    fixture.detectChanges();
    // The portrait lookup is a few awaits deep (the dex, the manifest, the decode).
    for (let i = 0; i < 10; i++) await Promise.resolve();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
}

describe('WikiArtComponent', () => {
    it('draws an item from its own icon, hidden from a screen reader beside its name', async () => {
        const fixture = await render({ kind: 'item', itemId: 'water_stone' });
        const host: HTMLElement = fixture.nativeElement;
        expect(host.getAttribute('aria-hidden')).toBe('true');
        const img = host.querySelector('app-item-icon img')!;
        expect(img.getAttribute('src')).toContain(`item/${getItemDef('water_stone')!.texture}.png`);
        expect(img.getAttribute('alt')).toBe('');
        fixture.destroy();
    });

    it('draws a species from its portrait, once the lookup answers', async () => {
        const fixture = await render({ kind: 'species', species: 'Sylveon' });
        const img = (fixture.nativeElement as HTMLElement).querySelector('img.face')!;
        expect(img.getAttribute('src')).toMatch(/^https:\/\/cdn\.test\/portraits\/0*700\//);
        expect(img.getAttribute('alt')).toBe('');
        fixture.destroy();
    });

    it('leaves the square empty when there is no portrait', async () => {
        const fixture = await render({ kind: 'species', species: 'Sylveon' }, null);
        expect((fixture.nativeElement as HTMLElement).querySelector('img')).toBeNull();
        fixture.destroy();
    });
});
