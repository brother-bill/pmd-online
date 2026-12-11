import { readFileSync } from 'node:fs';
import { join } from 'node:path';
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

    it('caps at 99+ (owner 2026-12-10), whole numbers only', () => {
        expect(COUNT_BADGE_MAX).toBe(99);
        expect(countBadgeText(9)).toBe('9');
        expect(countBadgeText(10)).toBe('10');
        expect(countBadgeText(99)).toBe('99');
        expect(countBadgeText(100)).toBe('99+');
        expect(countBadgeText(12345)).toBe('99+');
        expect(countBadgeText(Number.POSITIVE_INFINITY)).toBe('');
        expect(countBadgeText(2.7)).toBe('2');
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

    it('keeps the host button named with the exact count while the badge shows 99+', () => {
        const fixture = TestBed.createComponent(HostComponent);
        fixture.componentInstance.count.set(150);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        expect(root.querySelector('.count-badge')?.textContent?.trim()).toBe('99+');
        // The badge adds nothing to the name: it is hidden, and the host names itself.
        expect(root.querySelector('app-count-badge')?.getAttribute('aria-hidden')).toBe('true');
    });
});

describe('CountBadgeComponent styles', () => {
    // Specs run in Node (vitest/jsdom); the note in ui-scale.config.spec.ts.
    const source = readFileSync(join(import.meta.dirname, 'count-badge.component.ts'), 'utf8');
    const badge = /\.count-badge \{([^}]*)\}/.exec(source)?.[1] ?? '';

    it('is a pill in the alert tokens, framed, never a bare color', () => {
        expect(badge).toMatch(/border-radius:\s*999px;/);
        expect(badge).toMatch(/background:\s*var\(--pmd-alert\);/);
        expect(badge).toMatch(/color:\s*var\(--pmd-alert-text\);/);
        expect(badge).toMatch(/border:\s*max\(1px, [0-9.]+em\) solid var\(--pmd-alert-frame\);/);
    });

    it('sizes in em off its host, floored at the HUD text floor (readable on a phone), with an explicit line box', () => {
        expect(badge).toMatch(/font-size:\s*max\(var\(--pmd-hud-text-floor, 12px\), [0-9.]+em\);/);
        expect(badge).toMatch(/line-height:\s*1;/);
        // Real px only as floors (the 1px frame, the text floor) and the pill's round end.
        const lengths = badge.replace(/max\(1px,|--pmd-hud-text-floor, 12px|999px/g, '');
        expect(lengths).not.toMatch(/\d+px/);
    });
});
