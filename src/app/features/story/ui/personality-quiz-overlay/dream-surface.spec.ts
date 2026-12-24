import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { PersonalityQuizOverlayComponent } from './personality-quiz-overlay.component';

/**
 * The quiz's animated background is laid out small and scaled up.
 *
 * Its four layers are each a surface of their own, which Safari sizes by
 * layout × device pixel ratio. At the design box's full size they held
 * 241 MiB on an iPhone on its side (`e2e/perf/first-run-memory.spec.ts`
 * measures it). jsdom has no layout, so this holds the two things the saving
 * rests on: every one of them stands in the small box, and the box and its
 * scale undo each other.
 */
describe('the quiz background\'s surfaces', () => {
    const css = (PersonalityQuizOverlayComponent as unknown as { ɵcmp: { styles: string[] } }).ɵcmp.styles.join('\n');
    const rule = (selector: string): string =>
        new RegExp(`${selector.replace('.', '\\.')}[^{,]*\\{([^}]*)\\}`).exec(css.replace(/\/\*[\s\S]*?\*\//g, ''))?.[1] ?? '';

    beforeEach(() => TestBed.configureTestingModule({ imports: [PersonalityQuizOverlayComponent, TranslateModule.forRoot()] }));

    it('keeps every animated or blurring layer inside the small box, and the questions outside it', () => {
        const host: HTMLElement = TestBed.createComponent(PersonalityQuizOverlayComponent).nativeElement;
        for (const layer of ['.infinite-scroll-back', '.infinite-scroll-front', '.blur-overlay', '.glow-overlay']) {
            expect(host.querySelector(layer)?.closest('.dream'), layer).not.toBeNull();
        }
        expect(host.querySelector('.quiz-content')).not.toBeNull();
        expect(host.querySelector('.dream .quiz-content')).toBeNull();
    });

    it('is laid out at a fraction of the screen and scaled back to all of it, its blur with it', () => {
        const shrink = Number(/--dreamShrink:\s*(\d+)/.exec(css)?.[1]);
        expect(shrink).toBeGreaterThanOrEqual(4);
        const dream = rule('.dream');
        expect(dream).toMatch(/width:\s*calc\(100% \/ var\(--dreamShrink\)\)/);
        expect(dream).toMatch(/height:\s*calc\(100% \/ var\(--dreamShrink\)\)/);
        expect(dream).toMatch(/transform:\s*scale\(var\(--dreamShrink\)\)/);
        expect(dream).toMatch(/transform-origin:\s*0 0/);
        expect(rule('.blur-overlay')).toMatch(/backdrop-filter:\s*blur\(calc\(var\(--blurAmount\) \/ var\(--dreamShrink\)\)\)/);
    });
});
