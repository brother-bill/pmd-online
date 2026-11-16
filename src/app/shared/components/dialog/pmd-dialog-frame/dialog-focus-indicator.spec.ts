import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dialogDirs, dialogLabel } from '../../../../../testing/dialog-dirs';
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
 * 4. Every control leaves the ring ROOM. Inset means the ring is painted in
 *    the band just inside each control's border edge, so a control with
 *    less clearance than the band is deep paints the cursor through its own
 *    text — reported at the dungeon gate on 2026-09-14 and, once measured,
 *    true of 50 rules across 26 dialogs.
 */

// Specs are bundled for the browser but execute in Node (vitest/jsdom), so
// reach process via globalThis — a bare `process` fails the bundle step.
const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const APP_ROOT = nodeProcess?.cwd() ?? '';
/** Rendered INSIDE panes by the dialogs above (the rail's page chevrons). */
const CURSOR_LIST_DIR = join(APP_ROOT, 'src/app/shared/components/cursor-list');
const GLOBAL_STYLES = join(APP_ROOT, 'src/styles.scss');

function componentFiles(dir: string): string[] {
    const out: string[] = [];
    for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) out.push(...componentFiles(full));
        else if (entry.endsWith('.component.ts')) out.push(full);
    }
    return out;
}

/**
 * ngx-ui's game focus ring, as pmd-online gets it. The ring is a lib mixin
 * (`game-focus-ring()` in ngx-ui's _game-focus.scss) that src/styles.scss
 * includes once, and its width, inset and colour are tokens styles.scss may
 * set. So the contract is read from both: the mixin's selector list and
 * declarations, the include's arguments, and the token values after PMD's
 * overrides. Whitespace-normalised so the assertions lock the rule's
 * MEANING and not prettier's line breaks.
 */
const LIB_FOCUS_SCSS = join(APP_ROOT, 'node_modules/@singularity/ngx-ui/src/lib/styles/components/_game-focus.scss');
const LIB_BUTTON_SCSS = join(APP_ROOT, 'node_modules/@singularity/ngx-ui/src/lib/styles/components/_game-button.scss');

function stripComments(scss: string): string {
    return scss.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

interface CanonicalRule {
    /** The mixin's target list, `$within` scopes from the include, and its :focus selector. */
    selectors: string;
    /** The ring's declarations. */
    body: string;
    /** Resolved for PMD: px width, px offset, colour expression. */
    width: number;
    offset: number;
    colour: string;
}

/**
 * An authored px length: `2px`, or a chrome length `calc(2px * var(--ui-chrome))`
 * (styles.scss "Chrome sizing"). The ring, its clearance and every control's
 * padding are multiplied by the SAME --ui-chrome, so comparing the authored
 * numbers is comparing the rendered ones.
 */
function authoredPx(value: string): number {
    return Number(/^(?:calc\(\s*)?(-?[\d.]+)px(?:\s*\*\s*var\(--ui-chrome(?:, 1)?\)\))?$/.exec(value.trim())?.[1]);
}

const CLEARANCE = /--lib-game-ring-clearance:\s*((?:calc\()?[\d.]+px[^;]*);/;

function canonicalRule(globalCss: string): CanonicalRule {
    const lib = stripComments(readFileSync(LIB_FOCUS_SCSS, 'utf8')).replace(/\s+/g, ' ');
    const css = stripComments(globalCss);
    const include = /@include theme\.game-focus-ring\(([^;]*)\);/.exec(css)?.[1] ?? '';
    const mixin = lib.slice(lib.indexOf('@mixin game-focus-ring'));
    const targets = /\$targets: \(([^)]*(?:\)[^)]*)*?)\);/.exec(mixin)?.[1] ?? '';
    const ring = /:focus:not\(#\{-join\(\$skip\)\}\)'\);[\s\S]*?#\{-join\(\$rings\)\} \{([^}]*)\}/.exec(mixin);
    const body = ring?.[1].trim() ?? '';
    /** A token's value: PMD's own (styles.scss, or generated from brand.config.json), else the lib's fallback. */
    const generated = readFileSync(join(APP_ROOT, 'src/generated-colors.scss'), 'utf8');
    const resolve = (name: string, fallback: string) =>
        new RegExp(`^\\s*${name}:\\s*([^;]+);`, 'm').exec(css)?.[1].trim() ??
        new RegExp(`'${name}': (?:#\\{"([^"]+)"\\}|([^,\\n]+)),`).exec(generated)?.slice(1).find(Boolean)?.trim() ??
        fallback;
    const width = authoredPx(resolve('--lib-game-ring-width', /var\(--lib-game-ring-width, ([^)]+)\)/.exec(body)?.[1] ?? ''));
    const offset = authoredPx(resolve('--lib-game-ring-offset', /var\(--lib-game-ring-offset, ([^)]+)\)/.exec(body)?.[1] ?? ''));
    return {
        selectors: `${targets} within ${include} :focus`,
        body,
        width,
        offset,
        colour: resolve('--lib-game-ring-color', ''),
    };
}

/** Any focus-ring declaration a component might re-inline. */
const INLINED_FOCUS_RING = /:focus(?:-visible)?[^{]*\{[^}]*\boutline\s*:/;

describe('dialog focus indicator', () => {
    describe('the canonical rule', () => {
        const rule = canonicalRule(readFileSync(GLOBAL_STYLES, 'utf8'));

        it('covers CDK dialog panes, bare frames and every game button in ONE ring', () => {
            // One ring, three scopes: dialogs in a CDK pane, an
            // app-pmd-dialog-frame used outside one (the home editor's
            // palette), and libGameBtn wherever else it is used — whose own
            // ring reads the same width and inset tokens, in PMD's gold.
            expect(rule.selectors).toContain("'.pmd-dialog-pane'");
            expect(rule.selectors).toContain("'app-pmd-dialog-frame'");
            const button = stripComments(readFileSync(LIB_BUTTON_SCSS, 'utf8')).replace(/\s+/g, ' ');
            expect(button).toMatch(/&:focus \{ outline: var\(--lib-game-ring-width, 2px\) solid var\(--lib-game-btn-focus-ring/);
            expect(button).toContain('outline-offset: var(--lib-game-ring-offset, -3px) !important');
            const gold = /^\s*--pmd-gold:\s*(#[0-9a-f]{6});/im.exec(readFileSync(GLOBAL_STYLES, 'utf8'))?.[1];
            const generated = readFileSync(join(APP_ROOT, 'src/generated-colors.scss'), 'utf8');
            expect(/'--lib-game-btn-focus-ring': (#[0-9a-f]{6}),/i.exec(generated)?.[1]).toBe(gold);
        });

        it('reaches EVERY focusable element, not just dialogs (the Colosseum HUD, 2026-10-26)', () => {
            // An overlay is not a pane; scoping the ring to panes is what let
            // a HUD ship with a cursor nobody could see.
            for (const target of ["'button'", "'a[href]'", "'input'", '"[tabindex]:not([tabindex=\'-1\'])"', "'[data-lib-cursor]'"]) {
                expect(rule.selectors).toContain(target);
            }
            expect(rule.body).toMatch(/!important/);
        });

        it('keys off :focus, not the :focus-visible modality heuristic', () => {
            // A gamepad press is neither a key nor a pointer event, so
            // :focus-visible is free not to match the focus() the pad drives —
            // which is precisely the reported "sound but no outline".
            expect(rule.body).not.toBe('');
            expect(stripComments(readFileSync(LIB_FOCUS_SCSS, 'utf8'))).not.toContain(':focus-visible');
        });

        it('draws INSIDE the border box, so no ancestor overflow can clip it', () => {
            expect(rule.offset).toBeLessThan(0);
        });

        it('is a solid ring in the gold token, not a hard-coded colour', () => {
            expect(rule.body).toMatch(/outline: var\(--lib-game-ring-width, [\d.]+px\) solid var\(--lib-game-ring-color,/);
            const gold = /^\s*--pmd-gold:\s*(#[0-9a-f]{6});/im.exec(readFileSync(GLOBAL_STYLES, 'utf8'))?.[1];
            expect(rule.colour).toBe(gold);
        });

        it('inset far enough that the control background is the adjacent colour', () => {
            // 2.4.11 measures the ring against what touches it. At an inset
            // deeper than the ring is thick, that is the control's own
            // background on both flanks (~8.9:1 for --pmd-gold on the standard
            // game-button fill) rather than its 1px light border (~3.1:1).
            expect(rule.width).toBeGreaterThan(0);
            expect(-rule.offset).toBeGreaterThan(rule.width - 1);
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
     * global button rule plus four component copies — four of them
     * drawn outside the border box where a scroller ate them. One owner, or
     * the next dialog reintroduces it.
     */
    describe('no dialog re-inlines the ring', () => {
        const files = dialogDirs(APP_ROOT).flatMap(componentFiles);

        it('finds the dialog components (audit is not scanning an empty dir)', () => {
            expect(files.length).toBeGreaterThan(10);
        });

        for (const file of files) {
            const name = dialogLabel(APP_ROOT, file);
            it(`${name}: no focus outline of its own`, () => {
                expect(INLINED_FOCUS_RING.test(readFileSync(file, 'utf8'))).toBe(false);
            });
        }
    });

    /**
     * The other half of "inset": the ring needs somewhere to go.
     *
     * At `outline: 2px` / `outline-offset: -3px` the ring occupies the band
     * 3-5px inside a control's border edge. A control whose content starts
     * closer than 5px has the cursor painted ON its text — the dungeon gate's
     * rows (6px padding, 1px border, so 2px of clearance once the ring's
     * 3px offset is counted) are what the owner reported on 2026-09-14, and
     * measuring the rest found 50 rules across 26 components in the same
     * shape. Hence a floor rather than a row fix.
     *
     * This audits the DECLARATIONS, not the layout: jsdom has no layout
     * engine, and the padding a control ships with is a source fact anyway.
     * `styles.scss` states the floor for controls that declare nothing (at
     * zero specificity, so it can only ever be a default); this is what
     * stops a component from declaring its way back under it.
     *
     * Deliberately flat — no exemption list. A control that centres a small
     * glyph in a large fixed box (a board cell) was never at risk, but with
     * `box-sizing: border-box` the padding costs it nothing, and an
     * exemption list is a thing that rots.
     */
    describe('every control clears the ring', () => {
        const globalCss = readFileSync(GLOBAL_STYLES, 'utf8');
        const rule = canonicalRule(globalCss);
        /** How far in from the border edge the ring's INNER edge lands. */
        const ringExtent = Math.abs(rule.offset) + rule.width;

        it('states the floor as a token, at least as deep as the ring', () => {
            const declared = CLEARANCE.exec(globalCss);
            expect(declared, 'styles.scss states no --lib-game-ring-clearance').not.toBeNull();
            expect(authoredPx(declared![1])).toBeGreaterThanOrEqual(ringExtent);
        });

        it('applies that floor at ZERO specificity, so declared padding still wins', () => {
            // `:where()` and nothing else: a (0,2,0) selector here would beat
            // a game button's own `6px 16px` and square every button down.
            const floor = /:where\([^)]*\.pmd-dialog-pane[^)]*\)\s*:where\(button,[^)]*\)\s*\{([^}]*)\}/.exec(globalCss);
            expect(floor, 'no zero-specificity clearance rule').not.toBeNull();
            expect(floor![1]).toContain('var(--lib-game-ring-clearance)');
        });

        type Side = 'top' | 'right' | 'bottom' | 'left';
        /** `null` = a padding this audit cannot size (see `px` below). */
        type Sides = Partial<Record<Side, number | null>>;

        /** Every rule a control's own component declares padding in. */
        interface PaddedRule {
            selector: string;
            sides: Sides;
        }

        /**
         * Which classes in a template land on something focusable. A class is
         * how these components address their controls (`.action`, `.tab`,
         * `.dungeon-row`), so the audit follows the same route: template says
         * which classes are controls, styles say what padding they carry.
         */
        function controlClasses(template: string): Set<string> {
            const classes = new Set<string>();
            for (const tag of template.match(/<[a-zA-Z][^>]*>/gs) ?? []) {
                const name = /^<([a-zA-Z0-9-]+)/.exec(tag)![1];
                const focusable =
                    /^(button|input|select|textarea)$/.test(name) ||
                    /\btabindex\b/.test(tag) ||
                    (name === 'a' && /\bhref\b/.test(tag));
                if (!focusable) continue;
                for (const c of /\bclass="([^"]*)"/.exec(tag)?.[1].split(/\s+/) ?? [])
                    if (c) classes.add(c);
                // libGameBtn puts .lib-game-btn on its host.
                if (/\blibGameBtn\b/.test(tag)) classes.add('lib-game-btn');
                for (const bound of tag.match(/\[class\.([a-zA-Z0-9_-]+)\]/g) ?? [])
                    classes.add(/\[class\.([a-zA-Z0-9_-]+)\]/.exec(bound)![1]);
            }
            return classes;
        }

        /** The backticked `template:` / `styles:` block, comments stripped. */
        function literal(source: string, key: string): string {
            const at = source.indexOf(key);
            if (at < 0) return '';
            const open = source.indexOf('`', at);
            if (open < 0) return '';
            let end = open + 1;
            while (end < source.length && source[end] !== '`') end += source[end] === '\\' ? 2 : 1;
            return source.slice(open + 1, end).replace(/\/\*[\s\S]*?\*\//g, ' ');
        }

        /**
         * px for the value forms these styles actually use. `null` means "not
         * a px length" — an em/%/unknown padding on a control is reported
         * rather than silently passed, since the audit cannot size it.
         */
        function px(value: string): number | null {
            const v = value.trim();
            if (v === '0') return 0;
            if (v === 'var(--lib-game-ring-clearance)')
                return authoredPx(CLEARANCE.exec(globalCss)![1]);
            // A chrome token (styles.scss): --ui-space-N is 2, 4, 6, 8, 12, 16.
            const space = /^var\(--ui-space-(\d)(?:, [\d.]+px)?\)$/.exec(v);
            if (space) return [2, 4, 6, 8, 12, 16][Number(space[1]) - 1] ?? null;
            const plain = /^(-?[\d.]+)px$/.exec(v);
            if (plain) return Number(plain[1]);
            // calc(13px * var(--ui-font-scale, 1)) — the scale is >= 1 at the
            // legibility floor, so the authored px is the worst case.
            const scaled = /^calc\(\s*(-?[\d.]+)px\s*\*/.exec(v);
            return scaled ? Number(scaled[1]) : null;
        }

        function paddingSides(body: string): Sides | null {
            const sides: Sides = {};
            for (const decl of body.split(';')) {
                const at = decl.indexOf(':');
                if (at < 0) continue;
                const prop = decl.slice(0, at).trim();
                const value = decl.slice(at + 1).trim();
                // Split on spaces OUTSIDE parens: calc() values contain both,
                // and a chrome length nests var() inside calc().
                const parts: string[] = [];
                let depth = 0;
                let part = '';
                for (const ch of value) {
                    if (ch === '(') depth++;
                    if (ch === ')') depth--;
                    if (/\s/.test(ch) && depth === 0) {
                        if (part) parts.push(part);
                        part = '';
                    } else part += ch;
                }
                if (part) parts.push(part);
                if (prop === 'padding') {
                    const [t, r = t, b = t, l = r] = parts;
                    Object.assign(sides, { top: px(t), right: px(r), bottom: px(b), left: px(l) });
                } else if (/^padding-(top|right|bottom|left)$/.test(prop)) {
                    sides[prop.slice(8) as Side] = px(value);
                } else if (prop === 'padding-block') {
                    Object.assign(sides, { top: px(parts[0]), bottom: px(parts[1] ?? parts[0]) });
                } else if (prop === 'padding-inline') {
                    Object.assign(sides, { left: px(parts[0]), right: px(parts[1] ?? parts[0]) });
                }
            }
            return Object.keys(sides).length ? sides : null;
        }

        /** Only the LAST compound decides: `.dungeon-row .boss` is not a control. */
        function subject(selector: string): string {
            const parts = selector.trim().split(/\s*[>+~]\s*|\s+/);
            return (parts[parts.length - 1] ?? '').replace(/:{1,2}[a-z-]+(\([^)]*\))?/g, '');
        }

        function paddedControlRules(source: string): PaddedRule[] {
            const classes = controlClasses(literal(source, 'template:'));
            const out: PaddedRule[] = [];
            const ruleRe = /([^{}]+)\{([^{}]*)\}/g;
            let match: RegExpExecArray | null;
            const css = literal(source, 'styles:');
            while ((match = ruleRe.exec(css))) {
                const sides = paddingSides(match[2]);
                if (!sides) continue;
                for (const selector of match[1].split(',')) {
                    const compound = subject(selector);
                    const isControl =
                        /^(button|input|select|textarea)$/.test(compound) ||
                        [...classes].some(c => new RegExp(`\\.${c}(?![\\w-])`).test(compound));
                    if (isControl) out.push({ selector: selector.trim(), sides });
                }
            }
            return out;
        }

        const files = [...dialogDirs(APP_ROOT).flatMap(componentFiles), ...componentFiles(CURSOR_LIST_DIR)];

        it('finds control rules to audit (not scanning an empty corpus)', () => {
            const total = files.reduce(
                (n, f) => n + paddedControlRules(readFileSync(f, 'utf8')).length,
                0,
            );
            expect(total).toBeGreaterThan(40);
        });

        for (const file of files) {
            const name = file.slice(APP_ROOT.length + 1);
            it(`${name}: every control's padding clears the ring`, () => {
                for (const { selector, sides } of paddedControlRules(readFileSync(file, 'utf8'))) {
                    for (const [side, value] of Object.entries(sides)) {
                        expect(
                            value,
                            `${selector} states a non-px padding-${side}; ` +
                                'the ring clearance cannot be checked',
                        ).not.toBeNull();
                        expect(
                            value,
                            `${selector} leaves ${value}px on the ${side}; the focus ring is ` +
                                `painted ${ringExtent}px in from the border edge and would ` +
                                'land on this control’s content',
                        ).toBeGreaterThanOrEqual(ringExtent);
                    }
                }
            });
        }
    });
});
