import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, describe, expect, it } from 'vitest';

import { View3dHandoverService, type View3dHold } from '../../services/view-3d-handover.service';
import { View3dHandoverComponent } from './view-3d-handover.component';

/**
 * The held picture of a Decorate swap in 3D (owner playtest 2026-11-29):
 * the outgoing view's frame where its canvas stood, dimmed, the loading
 * indicator from the curtain's half second, and every pointer taken while
 * it holds. The service's timing is `view-3d-handover.service.spec.ts`'s.
 */
function render(initial: View3dHold | null) {
    const hold = signal<View3dHold | null>(initial);
    TestBed.configureTestingModule({
        imports: [View3dHandoverComponent],
        providers: [
            { provide: View3dHandoverService, useValue: { hold } },
            { provide: TranslationService, useValue: { instant: (key: string) => `[${key}]` } },
        ],
    });
    const fixture = TestBed.createComponent(View3dHandoverComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const set = (next: View3dHold | null): void => {
        hold.set(next);
        fixture.detectChanges();
    };
    return { el, set };
}

function held(over: Partial<View3dHold> = {}): View3dHold {
    return { id: 1, frame: null, rect: null, phase: 'holding', indicator: false, slow: false, reducedMotion: false, ...over };
}

describe('View3dHandoverComponent', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('renders nothing between swaps', () => {
        const { el } = render(null);
        expect(el.querySelector('[data-testid="view-3d-handover"]')).toBeNull();
    });

    it('draws the held picture where the outgoing canvas stood, decorative, with no line before the indicator\'s beat', () => {
        const frame = document.createElement('canvas');
        const { el } = render(held({ frame, rect: { left: 12, top: 34, width: 640, height: 360 } }));
        const freeze = el.querySelector<HTMLElement>('.freeze')!;
        expect(freeze.style.left).toBe('12px');
        expect(freeze.style.top).toBe('34px');
        expect(freeze.style.width).toBe('640px');
        expect(freeze.style.height).toBe('360px');
        const picture = el.querySelector('.picture')!;
        expect(picture.firstChild).toBe(frame);
        expect(picture.getAttribute('aria-hidden')).toBe('true');
        expect(el.querySelector('[role="status"]')?.textContent?.trim()).toBe('');
        expect(el.querySelector('.hold')!.classList.contains('lifting')).toBe(false);
    });

    it('says Loading, then that the connection is slow, in the curtain\'s own words', () => {
        const { el, set } = render(held({ indicator: true }));
        expect(el.querySelector('[role="status"] .line')?.textContent).toBe('[story.loading.status.loading]');
        expect(el.querySelector('[role="status"] lib-spinner')).not.toBeNull();
        set(held({ indicator: true, slow: true }));
        expect(el.querySelector('[role="status"] .line')?.textContent).toBe('[story.loading.status.slow]');
    });

    it('lets the pointer through and drops the line once the incoming view draws; reduced motion is a cut', () => {
        const { el, set } = render(held({ indicator: true }));
        set(held({ indicator: true, phase: 'lifting' }));
        expect(el.querySelector('.hold')!.classList.contains('lifting')).toBe(true);
        expect(el.querySelector('[role="status"] .line')).toBeNull();
        set(held({ reducedMotion: true }));
        expect(el.querySelector('.hold')!.classList.contains('reduced')).toBe(true);
        set(null);
        expect(el.querySelector('.hold')).toBeNull();
    });
});
