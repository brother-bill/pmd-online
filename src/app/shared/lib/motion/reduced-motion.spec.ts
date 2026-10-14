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

    // The cross-file order probe runs this file before worker-state's guard.
    // Deliberately leave the preference dirty: the next FILE must see the OS.
    it('leaves an explicit opposite choice for the cross-file cleanup probe', () => {
        setReducedMotionOverride(!systemPrefersReducedMotion());
        expect(prefersReducedMotion()).toBe(!systemPrefersReducedMotion());
    });
});
