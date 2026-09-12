import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibSoundFxService } from '@singularity/ngx-ui';
import { DialogService } from '../../../../core/services/dialog/dialog.service';

/**
 * Focus-visible contract (WCAG 2.2 AA — 2.4.7 Focus Visible, 2.4.11 Focus
 * Not Obscured). The reported bug: dialog selection was AUDIBLE but not
 * visible — the cursor moved and the nav blip played, and nothing was
 * painted, so the player steered by ear.
 *
 * Focus was never the problem: it landed on a real element every time. The
 * ring was drawn and then thrown away. `outline` paints OUTSIDE the border
 * box, so a ring at a positive offset lands in an ancestor's overflow
 * region, and a dialog is nested overflow regions — `.frame-body` plus
 * whatever the consumer nests in it. A control flush against a scroller's
 * padding box lost the ring on every flush side; a full-width list row,
 * flush on three, lost it outright.
 *
 * jsdom has no layout engine and cannot measure a clipped outline, so this
 * proves the chain that makes clipping impossible instead:
 *
 * 1. The one canonical rule exists, keys off `:focus` (not the
 *    `:focus-visible` modality heuristic, which does not model a gamepad),
 *    uses the gold token, and is INSET.
 * 2. Its driver is the SFX's driver: the control the nav blip announces is
 *    the control that carries DOM focus, so the two cannot disagree.
 * 3. No dialog re-inlines a focus ring — the recipe that produced three
 *    invisible copies of it.
 */

// Specs are bundled for the browser but execute in Node (vitest/jsdom), so
// reach process via globalThis — a bare `process` fails the bundle step.
const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const APP_ROOT = nodeProcess?.cwd() ?? '';
const DIALOG_DIR = join(APP_ROOT, 'src/app/shared/components/dialog');
const GLOBAL_STYLES = join(APP_ROOT, 'src/styles.scss');

/**
 * The canonical focus rule, split into its selector list and its
 * declarations. Whitespace-normalised so the assertions below lock the
 * rule's MEANING and not prettier's line breaks.
 */
function canonicalRule(source: string): { selectors: string; body: string } {
    const css = source.replace(/\s+/g, ' ');
    const start = css.indexOf('.pmd-dialog-pane :focus');
    if (start < 0) return { selectors: '', body: '' };
    const open = css.indexOf('{', start);
    const close = css.indexOf('}', open);
    return {
        selectors: css.slice(start, open).trim(),
        body: css.slice(open + 1, close).trim(),
    };
}

/** Any focus-ring declaration a component might re-inline. */
const INLINED_FOCUS_RING = /:focus(?:-visible)?[^{]*\{[^}]*\boutline\s*:/;

describe('dialog focus indicator', () => {
    describe('the canonical rule', () => {
        const rule = canonicalRule(readFileSync(GLOBAL_STYLES, 'utf8'));

        it('covers CDK dialog panes, bare frames and .pmd-button in ONE rule', () => {
            // One rule, three scopes: dialogs in a CDK pane, an
            // app-pmd-dialog-frame used outside one (the home editor's
            // palette), and .pmd-button wherever else it is used.
            expect(rule.selectors).not.toBe('');
            expect(rule.selectors).toContain('app-pmd-dialog-frame :focus');
            expect(rule.selectors).toContain('.pmd-button:focus');
        });

        it('keys off :focus, not the :focus-visible modality heuristic', () => {
            // A gamepad press is neither a key nor a pointer event, so
            // :focus-visible is free not to match the focus() the pad drives —
            // which is precisely the reported "sound but no outline".
            expect(rule.selectors).not.toContain(':focus-visible');
        });

        it('draws INSIDE the border box, so no ancestor overflow can clip it', () => {
            const offset = /outline-offset:\s*(-?[\d.]+)px/.exec(rule.body);
            expect(offset, 'canonical rule states no outline-offset').not.toBeNull();
            expect(Number(offset![1])).toBeLessThan(0);
        });

        it('is a solid ring in the gold token, not a hard-coded colour', () => {
            expect(rule.body).toMatch(/outline:\s*[\d.]+px\s+solid\s+var\(--pmd-gold\)/);
        });

        it('inset far enough that the control background is the adjacent colour', () => {
            // 2.4.11 measures the ring against what touches it. At an inset
            // deeper than the ring is thick, that is the control's own
            // background on both flanks (~8.9:1 for --pmd-gold on the standard
            // .pmd-button fill) rather than its 1px light border (~3.1:1).
            const width = Number(/outline:\s*([\d.]+)px/.exec(rule.body)![1]);
            const offset = Number(/outline-offset:\s*(-?[\d.]+)px/.exec(rule.body)![1]);
            expect(-offset).toBeGreaterThan(width - 1);
        });
    });

    /**
     * The indicator and the blip must be driven by the same thing, which is
     * why the rule keys off `:focus`: DialogService.moveFocus() plays the
     * blip and calls focus() on the same element in the same step.
     */
    describe('one driver for the sound and the ring', () => {
        @Component({
            standalone: true,
            template: `
                <button type="button" class="one">one</button>
                <button type="button" class="two">two</button>
            `,
        })
        class TwoButtonDialogComponent {}

        let service: DialogService;
        let played: string[];

        beforeEach(() => {
            played = [];
            TestBed.configureTestingModule({
                providers: [
                    {
                        provide: LibSoundFxService,
                        useValue: { play: (key: string) => played.push(key) },
                    },
                ],
            });
            service = TestBed.inject(DialogService);
        });

        afterEach(() => {
            service.closeAll();
            document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        });

        /** A real keypress: dispatched on the focused control, as the browser
         *  does — DialogService reads event.target to decide arrow ownership. */
        function arrow(key: string): void {
            (document.activeElement ?? document.body).dispatchEvent(
                new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
            );
        }

        /**
         * DialogService skips controls with a null offsetParent, which is how
         * it ignores hidden ones. jsdom has no layout engine and returns null
         * for EVERY element, so without this the roving walk finds nothing to
         * walk and the whole behaviour is untestable here.
         */
        function layOut(...elements: HTMLElement[]): void {
            for (const el of elements) {
                Object.defineProperty(el, 'offsetParent', {
                    get: () => el.parentElement,
                    configurable: true,
                });
            }
        }

        it('the control the blip announces is the control that carries focus', () => {
            service.open(TwoButtonDialogComponent);
            const one = document.querySelector<HTMLElement>('.one')!;
            const two = document.querySelector<HTMLElement>('.two')!;
            layOut(one, two);

            one.focus();
            played.length = 0;

            arrow('ArrowDown');
            expect(played).toEqual(['menuSelect']);
            expect(document.activeElement).toBe(two);
            expect(two.matches(':focus')).toBe(true);

            arrow('ArrowUp');
            expect(played).toEqual(['menuSelect', 'menuSelect']);
            expect(document.activeElement).toBe(one);
            expect(one.matches(':focus')).toBe(true);
        });

        it('stays silent when the cursor does not move, so silence means no ring moved', () => {
            service.open(TwoButtonDialogComponent);
            // A single-control walk wraps onto itself: nothing moved, so
            // nothing should sound and nothing should re-render.
            const one = document.querySelector<HTMLElement>('.one')!;
            document.querySelector<HTMLElement>('.two')!.remove();
            layOut(one);
            one.focus();
            played.length = 0;

            arrow('ArrowDown');
            expect(played).toEqual([]);
            expect(document.activeElement).toBe(one);
        });
    });

    /**
     * The bug was five separate declarations of "the focus ring" — the
     * global .pmd-button rule plus four component copies — four of them
     * drawn outside the border box where a scroller ate them. One owner, or
     * the next dialog reintroduces it.
     */
    describe('no dialog re-inlines the ring', () => {
        function dialogComponentFiles(dir: string): string[] {
            const out: string[] = [];
            for (const entry of readdirSync(dir)) {
                const full = join(dir, entry);
                if (statSync(full).isDirectory()) out.push(...dialogComponentFiles(full));
                else if (entry.endsWith('.component.ts')) out.push(full);
            }
            return out;
        }

        const files = dialogComponentFiles(DIALOG_DIR);

        it('finds the dialog components (audit is not scanning an empty dir)', () => {
            expect(files.length).toBeGreaterThan(10);
        });

        for (const file of files) {
            const name = file.slice(DIALOG_DIR.length + 1);
            it(`${name}: no focus outline of its own`, () => {
                expect(INLINED_FOCUS_RING.test(readFileSync(file, 'utf8'))).toBe(false);
            });
        }
    });
});
