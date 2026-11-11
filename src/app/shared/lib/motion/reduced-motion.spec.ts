import { TestBed } from '@angular/core/testing';
import { LIB_MOTION_REDUCED_CLASS, LibMotionService, reducedMotion } from '@singularity/ngx-ui';
import {
    onReducedMotionChange,
    prefersReducedMotion,
    setReducedMotionOverride,
    systemPrefersReducedMotion,
} from './reduced-motion';

describe('reduced motion', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('allows animation when the media API is absent', () => {
        vi.stubGlobal('matchMedia', undefined);
        expect(prefersReducedMotion()).toBe(false);
        setReducedMotionOverride(true);
        expect(prefersReducedMotion()).toBe(true);
        expect(systemPrefersReducedMotion()).toBe(false);
    });

    it('notifies mounted surfaces of OS and toggle changes and removes both listeners', () => {
        const media = new EventTarget();
        let os = false;
        vi.stubGlobal('matchMedia', vi.fn(() => Object.assign(media, { matches: os })));
        const answers: boolean[] = [];
        const stop = onReducedMotionChange(() => answers.push(prefersReducedMotion()));
        os = true;
        media.dispatchEvent(new Event('change'));
        setReducedMotionOverride(false);
        setReducedMotionOverride(false);
        setReducedMotionOverride(undefined);
        expect(answers).toEqual([true, false, true]);
        stop();
        setReducedMotionOverride(true);
        media.dispatchEvent(new Event('change'));
        expect(answers).toEqual([true, false, true]);
    });

    // LIB-10: the in-game setting IS ngx-ui's store, so the lib's motion
    // service and the CSS tokens follow the game's toggle, not only the OS.
    it('drives ngx-ui: the store, LibMotionService.enabled and the html class', () => {
        const html = document.documentElement;
        try {
            const motion = TestBed.inject(LibMotionService);
            setReducedMotionOverride(true);
            TestBed.tick();
            expect(reducedMotion.get()).toBe(true);
            expect(motion.enabled()).toBe(false);
            expect(html.classList.contains(LIB_MOTION_REDUCED_CLASS)).toBe(true);
            setReducedMotionOverride(false);
            TestBed.tick();
            expect(reducedMotion.override()).toBe(false);
            expect(motion.enabled()).toBe(true);
            expect(html.classList.contains(LIB_MOTION_REDUCED_CLASS)).toBe(false);
        } finally {
            html.classList.remove(LIB_MOTION_REDUCED_CLASS);
        }
    });

    // The cross-file order probe runs this file before worker-state's guard.
    // Deliberately leave the preference dirty: the next FILE must see the OS.
    it('leaves an explicit opposite choice for the cross-file cleanup probe', () => {
        setReducedMotionOverride(!systemPrefersReducedMotion());
        expect(prefersReducedMotion()).toBe(!systemPrefersReducedMotion());
    });
});
