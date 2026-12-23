import { TestBed } from '@angular/core/testing';
import { FlowerPictureComponent } from './flower-picture.component';
import { ModelPictureService } from './model-picture.service';

describe('FlowerPictureComponent', () => {
    let flower: ReturnType<typeof vi.fn>;
    async function render(known: boolean): Promise<HTMLElement> {
        TestBed.configureTestingModule({ providers: [{ provide: ModelPictureService, useValue: { flower } }] });
        const fixture = TestBed.createComponent(FlowerPictureComponent);
        fixture.componentRef.setInput('species', 'rose');
        fixture.componentRef.setInput('colour', 'gold');
        fixture.componentRef.setInput('known', known);
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        return fixture.nativeElement as HTMLElement;
    }

    beforeEach(() => (flower = vi.fn(async () => 'blob:rose')));

    it('shows a grown flower in its color, hidden from a screen reader', async () => {
        const el = await render(true);
        expect(flower).toHaveBeenCalledWith('rose', 'gold');
        expect(el.querySelector('img')!.classList).not.toContain('unknown');
        expect(el.getAttribute('aria-hidden')).toBe('true');
    });

    it('never asks for the color of one not grown yet: a plain shape of the species', async () => {
        const el = await render(false);
        expect(flower).toHaveBeenCalledWith('rose', null);
        expect(el.querySelector('img')!.classList).toContain('unknown');
    });

    it('stays empty when nothing can be drawn', async () => {
        flower.mockResolvedValue(null);
        expect((await render(true)).querySelector('img')).toBeNull();
    });
});
