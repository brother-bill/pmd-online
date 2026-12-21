import { TestBed } from '@angular/core/testing';
import {
    MOVE_CATEGORY_GLYPHS,
    MOVE_CATEGORY_ICON_ORDER,
    MoveCategoryIconComponent,
    moveCategoryIconCell,
} from './move-category-icon.component';
import type { MoveCategory } from './move-category-icon.component';

describe('MoveCategoryIconComponent (doc 85 §6)', () => {
    function render(category: MoveCategory): HTMLElement {
        TestBed.configureTestingModule({ imports: [MoveCategoryIconComponent] });
        const fixture = TestBed.createComponent(MoveCategoryIconComponent);
        fixture.componentRef.setInput('category', category);
        fixture.detectChanges();
        return fixture.nativeElement as HTMLElement;
    }

    it.each(MOVE_CATEGORY_ICON_ORDER)('draws %s as its own vector glyph, hidden from a screen reader', category => {
        const host = render(category);
        expect(host.getAttribute('aria-hidden')).toBe('true');
        expect(host.dataset['category']).toBe(category);
        const path = host.querySelector('svg path')!;
        expect(path.getAttribute('d')).toBe(MOVE_CATEGORY_GLYPHS[category].d);
        expect(path.getAttribute('fill-rule')).toBe(MOVE_CATEGORY_GLYPHS[category].rule);
        expect(host.style.color).not.toBe('');
    });

    it('gives each category a different shape and color', () => {
        const glyphs = MOVE_CATEGORY_ICON_ORDER.map(category => MOVE_CATEGORY_GLYPHS[category]);
        expect(new Set(glyphs.map(glyph => glyph.d)).size).toBe(3);
        expect(new Set(glyphs.map(glyph => glyph.color)).size).toBe(3);
    });

    it('keeps the art strip\'s cell order: Physical, Special, Status (the PixelLab order)', () => {
        expect(MOVE_CATEGORY_ICON_ORDER).toEqual(['Physical', 'Special', 'Status']);
        expect(MOVE_CATEGORY_ICON_ORDER.map(moveCategoryIconCell)).toEqual([0, 1, 2]);
    });

    it('draws every glyph on the 16-unit grid', () => {
        for (const glyph of Object.values(MOVE_CATEGORY_GLYPHS)) {
            const numbers = glyph.d.match(/-?\d*\.?\d+/g)!.map(Number);
            expect(Math.min(...numbers)).toBeGreaterThanOrEqual(-16);
            expect(Math.max(...numbers)).toBeLessThanOrEqual(16);
        }
    });
});
