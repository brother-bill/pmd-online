import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { describe, expect, it, vi } from 'vitest';
import { IntroSkipComponent } from './intro-skip.component';
import { TitleVideoService } from '../../../../core/services/title-video/title-video.service';
import type { IntroSkipState } from '../../../../core/services/title-video/title-video.service';
import type { FilmRect } from '../../../../shared/lib/video/film-fit';

/**
 * The intro's Skip button stands in a frame over the film's own picture,
 * so it can never straddle the picture's edge into a bar (owner
 * 2026-11-23). The browser holds its rect inside the picture at 16:10 and
 * 21:9 in `ui-scale-probe.spec.ts`.
 */
function mount(skip: IntroSkipState | null, picture: FilmRect | null) {
    const video = {
        skip: signal(skip),
        picture: signal(picture),
        requestSkip: vi.fn(),
    };
    TestBed.configureTestingModule({
        imports: [IntroSkipComponent],
        providers: [{ provide: TitleVideoService, useValue: video }],
    });
    const fixture = TestBed.createComponent(IntroSkipComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    return { fixture, el, video };
}

const SKIP: IntroSkipState = { text: 'Skip ▸', label: 'Skip the intro: press Enter', leavingMs: null };

describe('IntroSkipComponent', () => {
    it('draws nothing until the film asks for it, nor while there is no picture', () => {
        const { el, video, fixture } = mount(null, { x: 0, y: 0, width: 1920, height: 1080 });
        expect(el.querySelector('button')).toBeNull();
        video.skip.set(SKIP);
        video.picture.set(null);
        fixture.detectChanges();
        expect(el.querySelector('button')).toBeNull();
        video.picture.set({ x: 0, y: 0, width: 1920, height: 1080 });
        fixture.detectChanges();
        expect(el.querySelector('button')).not.toBeNull();
    });

    it('lays its frame exactly over the picture, bars excluded', () => {
        const { el } = mount(SKIP, { x: 300, y: 0, width: 1920, height: 1080 });
        const frame = el.querySelector<HTMLElement>('[data-intro-picture]')!;
        expect([frame.style.left, frame.style.top, frame.style.width, frame.style.height]).toEqual([
            '300px',
            '0px',
            '1920px',
            '1080px',
        ]);
        expect(frame.contains(el.querySelector('[data-intro-skip]'))).toBe(true);
    });

    it('is ngx-ui\'s button, named for every way to skip, with its key and pad glyph', () => {
        const { el } = mount(SKIP, { x: 0, y: 0, width: 1920, height: 1080 });
        const button = el.querySelector<HTMLButtonElement>('button[data-intro-skip]')!;
        expect(button.hasAttribute('libgamebtn')).toBe(true);
        expect(button.type).toBe('button');
        expect(button.getAttribute('aria-label')).toBe(SKIP.label);
        expect(button.getAttribute('aria-keyshortcuts')).toBe('Enter Space Escape');
        expect(button.querySelector('lib-game-glyph')).not.toBeNull();
        expect(button.textContent).toContain('Skip ▸');
    });

    it('skips when pressed', () => {
        const { el, video } = mount(SKIP, { x: 0, y: 0, width: 1920, height: 1080 });
        el.querySelector<HTMLButtonElement>('button')!.click();
        expect(video.requestSkip).toHaveBeenCalledOnce();
    });

    it('fades with the picture on the fade-out', () => {
        const { el, video, fixture } = mount(SKIP, { x: 0, y: 0, width: 1920, height: 1080 });
        video.skip.set({ ...SKIP, leavingMs: 250 });
        fixture.detectChanges();
        const button = el.querySelector<HTMLButtonElement>('button')!;
        expect(button.classList.contains('leaving')).toBe(true);
        expect(button.style.transitionDuration).toBe('250ms');
    });
});
