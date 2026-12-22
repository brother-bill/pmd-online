import { TestBed } from '@angular/core/testing';
import { BAG_MARK_GLYPHS, BAG_MARK_ORDER, BagMarkIconComponent, bagMarkCell, type BagMark } from './bag-mark-icon.component';

describe('BagMarkIconComponent (doc 85 §6)', () => {
    it('orders the strip Sticky, then Use in town', () => {
        expect(BAG_MARK_ORDER).toEqual(['sticky', 'town']);
        expect(bagMarkCell('sticky')).toBe(0);
        expect(bagMarkCell('town')).toBe(1);
        expect(Object.keys(BAG_MARK_GLYPHS).sort()).toEqual([...BAG_MARK_ORDER].sort());
    });

    it.each(BAG_MARK_ORDER)('draws the %s glyph in its word’s color, hidden from a screen reader', mark => {
        const fixture = TestBed.createComponent(BagMarkIconComponent);
        fixture.componentRef.setInput('mark', mark satisfies BagMark);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.getAttribute('aria-hidden')).toBe('true');
        expect(host.dataset['mark']).toBe(mark);
        const path = host.querySelector('path')!;
        expect(path.getAttribute('d')).toBe(BAG_MARK_GLYPHS[mark].d);
        expect(path.getAttribute('fill')).toBe('currentColor');
    });
});
