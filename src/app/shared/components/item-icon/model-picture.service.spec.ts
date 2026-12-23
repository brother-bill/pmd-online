import { TestBed } from '@angular/core/testing';
import { AssetService } from '../../../core/services/asset.service';
import { FURNITURE_REGISTRY } from '../../config/furniture-registry';
import { WARES_CATALOG } from '@singularity/pmd-contracts';
import { FurniturePictureComponent } from './furniture-picture.component';
import { ModelPictureService, pictureModelId } from './model-picture.service';

/** Furniture as its 3D model in a list (owner, 2026-12-21). */
describe('pictureModelId', () => {
    it('finds the model a standing piece stands as', () => {
        expect(pictureModelId('bench')).toBe('bench');
        expect(pictureModelId('apple')).toBeNull();
        expect(pictureModelId('no_such_piece')).toBeNull();
    });

    it('covers every standing piece the Wares sell: only flat ones keep a picture', () => {
        const sold = new Set(WARES_CATALOG.filter(row => row.kind === 'furniture').map(row => row.id));
        const flat = Object.values(FURNITURE_REGISTRY)
            .filter(def => sold.has(def.id) && pictureModelId(def.id) === null);
        expect(sold.size).toBeGreaterThan(50);
        expect(flat.filter(def => def.layer === 'object').map(def => def.id)).toEqual([]);
    });
});

describe('FurniturePictureComponent', () => {
    let picture: ReturnType<typeof vi.fn>;
    async function render(itemId: string): Promise<HTMLElement> {
        TestBed.configureTestingModule({
            providers: [
                { provide: ModelPictureService, useValue: { picture } },
                { provide: AssetService, useValue: { getAssetUrl: (path: string) => `cdn/${path}` } },
            ],
        });
        const fixture = TestBed.createComponent(FurniturePictureComponent);
        fixture.componentRef.setInput('itemId', itemId);
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        return fixture.nativeElement as HTMLElement;
    }

    beforeEach(() => (picture = vi.fn(async () => 'blob:bench')));

    it('shows the model, and no sprite beside it', async () => {
        const el = await render('bench');
        expect(el.querySelector('img')!.getAttribute('src')).toBe('blob:bench');
        expect(el.querySelector('app-item-icon')).toBeNull();
    });

    it('falls back to the icon when the model cannot be drawn', async () => {
        picture.mockResolvedValue(null);
        const el = await render('bench');
        expect(el.getAttribute('data-picture')).toBe('icon');
        expect(el.querySelector('app-item-icon')).not.toBeNull();
    });

    it('never asks for a model for anything else', async () => {
        const el = await render('apple');
        expect(picture).not.toHaveBeenCalled();
        expect(el.querySelector('app-item-icon')).not.toBeNull();
    });
});
