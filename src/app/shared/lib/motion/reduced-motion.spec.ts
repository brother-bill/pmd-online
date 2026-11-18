import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { LIB_MOTION_REDUCED_CLASS, LibMotionService, reducedMotion } from '@singularity/ngx-ui';
import {
    MOTION_OVERRIDE_ATTRIBUTE,
    onReducedMotionChange,
    prefersReducedMotion,
    setReducedMotionOverride,
    systemPrefersReducedMotion,
} from './reduced-motion';

// Specs are bundled for the browser but execute in Node (vitest/jsdom), so
// reach process via globalThis — a bare `process` fails the bundle step.
const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const GLOBAL_STYLES = join(nodeProcess?.cwd() ?? '', 'src/styles.scss');
const OS_REDUCE_QUERY = '(prefers-reduced-motion: reduce)';

/**
 * Every rule in styles.scss that declares `--ui-motion-shift`, as plain CSS
 * holding only that declaration, with its `@media` wrapper kept. jsdom's
 * cascade skips every `@media` rule, so `osReduces` stands in for a player
 * whose OS asks for less motion by unwrapping that one query's rules.
 */
function motionShiftCss(osReduces: boolean): string {
    const source = readFileSync(GLOBAL_STYLES, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/[^\n]*/g, '');
    const rules: string[] = [];
    for (const match of source.matchAll(/([^{};]+)\{([^{}]*)\}/g)) {
        const value = /--ui-motion-shift:\s*([^;]+);/.exec(match[2])?.[1];
        if (value === undefined) continue;
        const rule = `${match[1].trim()} { --ui-motion-shift: ${value.trim()}; }`;
        const media = /@media\s*([^{]+)\{$/.exec(source.slice(0, match.index).trimEnd())?.[1].trim();
        if (media === undefined || (osReduces && media === OS_REDUCE_QUERY)) rules.push(rule);
        else rules.push(`@media ${media} { ${rule} }`);
    }
    return rules.join('\n');
}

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

    it('marks <html> with the in-game choice, and clears it to follow the OS', () => {
        const html = document.documentElement;
        setReducedMotionOverride(true);
        expect(html.getAttribute(MOTION_OVERRIDE_ATTRIBUTE)).toBe('reduced');
        setReducedMotionOverride(false);
        expect(html.getAttribute(MOTION_OVERRIDE_ATTRIBUTE)).toBe('full');
        setReducedMotionOverride(undefined);
        expect(html.hasAttribute(MOTION_OVERRIDE_ATTRIBUTE)).toBe(false);
    });

    // The bug this pins: the toggle reached ngx-ui and the canvases but never
    // the game's own CSS token, so the dialog scale-in and the RPS and
    // Colosseum slide-ins kept moving for a player who had switched motion off.
    describe('styles.scss --ui-motion-shift', () => {
        let style: HTMLStyleElement | undefined;
        const shiftWith = (osReduces: boolean, choice: boolean | undefined): string => {
            style?.remove();
            style = document.createElement('style');
            style.textContent = motionShiftCss(osReduces);
            document.head.append(style);
            setReducedMotionOverride(choice);
            return getComputedStyle(document.documentElement).getPropertyValue('--ui-motion-shift').trim();
        };
        afterEach(() => {
            style?.remove();
            style = undefined;
        });

        it('follows the OS while the player has not chosen', () => {
            expect(shiftWith(false, undefined)).toBe('1');
            expect(shiftWith(true, undefined)).toBe('0');
        });

        it('is 0 when the player turns Reduce motion on, whatever the OS says', () => {
            expect(shiftWith(false, true)).toBe('0');
            expect(shiftWith(true, true)).toBe('0');
        });

        it('is 1 when the player turns it off, even over an OS that asks for less', () => {
            expect(shiftWith(false, false)).toBe('1');
            expect(shiftWith(true, false)).toBe('1');
        });
    });

    // The cross-file order probe runs this file before worker-state's guard.
    // Deliberately leave the preference dirty: the next FILE must see the OS.
    it('leaves an explicit opposite choice for the cross-file cleanup probe', () => {
        setReducedMotionOverride(!systemPrefersReducedMotion());
        expect(prefersReducedMotion()).toBe(!systemPrefersReducedMotion());
    });
});
