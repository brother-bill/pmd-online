import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { COUNT_BADGE_MAX, CountBadgeComponent, countBadgeText } from './count-badge.component';

describe('countBadgeText', () => {
    it('is the count, nothing at 0 or below, and a cap above COUNT_BADGE_MAX', () => {
        expect(countBadgeText(0)).toBe('');
        expect(countBadgeText(-1)).toBe('');
        expect(countBadgeText(Number.NaN)).toBe('');
        expect(countBadgeText(1)).toBe('1');
        expect(countBadgeText(COUNT_BADGE_MAX)).toBe(String(COUNT_BADGE_MAX));
        expect(countBadgeText(COUNT_BADGE_MAX + 1)).toBe(`${COUNT_BADGE_MAX}+`);
    });
});

@Component({
    imports: [CountBadgeComponent],
    template: `<button type="button" aria-label="Friends, 3 requests waiting">Friends <app-count-badge [count]="count()" /></button>`,
})
class HostComponent {
    readonly count = signal(3);
}

describe('CountBadgeComponent', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('draws the count as text, hidden from assistive tech (its host names it), and nothing at 0', () => {
        const fixture = TestBed.createComponent(HostComponent);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        const badge = root.querySelector('app-count-badge')!;
        expect(badge.getAttribute('aria-hidden')).toBe('true');
        expect(badge.querySelector('.count-badge')?.textContent?.trim()).toBe('3');
        fixture.componentInstance.count.set(0);
        fixture.detectChanges();
        expect(badge.querySelector('.count-badge')).toBeNull();
    });
});
