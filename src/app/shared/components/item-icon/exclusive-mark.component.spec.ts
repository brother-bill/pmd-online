import { TestBed } from '@angular/core/testing';
import { environment } from '../../../../environments/environment';
import { PortraitLoaderService } from '../../lib/portraits/portrait-loader.service';
import { ExclusiveMarkComponent } from './exclusive-mark.component';
import { ExclusiveMarkPreviewService } from './exclusive-mark-preview.service';
import type { ExclusiveMarkPlace, ExclusiveMarkStyle } from './exclusive-mark-preview.service';

describe('ExclusiveMarkComponent (a preview, owner 2026-12-22)', () => {
    const portraits = {
        getManifest: vi.fn((id: string) => Promise.resolve({ id, variants: { '0000': { path: '0000', traits: ['Normal'] } } })),
        preloadTraits: vi.fn(() => Promise.resolve()),
        buildImageUrl: (id: string) => `blob:${id}`,
    };

    async function draw(itemId: string, style: ExclusiveMarkStyle, place: ExclusiveMarkPlace) {
        TestBed.configureTestingModule({ providers: [{ provide: PortraitLoaderService, useValue: portraits }] });
        TestBed.inject(ExclusiveMarkPreviewService).use(style);
        const fixture = TestBed.createComponent(ExclusiveMarkComponent);
        fixture.componentRef.setInput('itemId', itemId);
        fixture.componentRef.setInput('place', place);
        await vi.waitFor(async () => {
            await fixture.whenStable();
            if (portraits.getManifest.mock.calls.length > 0) {
                expect(fixture.nativeElement.querySelector('img')).not.toBeNull();
            }
        });
        return fixture.nativeElement as HTMLElement;
    }

    beforeEach(() => portraits.getManifest.mockClear());

    it('is off until the test API turns it on: nothing drawn, nothing requested', async () => {
        const host = await draw('plant_torc', 'off', 'corner');
        expect(TestBed.inject(ExclusiveMarkPreviewService).labelSuffix('plant_torc', key => key)).toBe('');
        expect(host.children.length).toBe(0);
        expect(portraits.getManifest).not.toHaveBeenCalled();
    });

    it('draws the first stage’s portrait, in the one place its option names', async () => {
        const corner = await draw('ivy_claw', 'portrait', 'corner');
        expect(corner.querySelector('img')?.getAttribute('src')).toBe('blob:0001');
        expect(corner.getAttribute('aria-hidden')).toBe('true');
        const marks = TestBed.inject(ExclusiveMarkPreviewService);
        expect(marks.markAt('ivy_claw', 'beside')).toBeNull();
        marks.use('beside');
        expect(marks.markAt('ivy_claw', 'corner')).toBeNull();
        expect(marks.markAt('ivy_claw', 'beside')).not.toBeNull();
    });

    it('draws a type item’s type icon, and asks for no portrait', async () => {
        const host = await draw('grass_silk', 'portrait', 'corner');
        expect(host.querySelector('app-type-icon')?.getAttribute('data-type')).toBe('Grass');
        expect(portraits.getManifest).not.toHaveBeenCalled();
    });

    it('is not on in a build players get', () => {
        expect(environment.debugHooks).not.toBe(true);
    });
});
