import { readFileSync } from 'node:fs';
import { dialogDirs, dialogLabel } from '../../../../../testing/dialog-dirs';
import { dirname, join } from 'node:path';
import { appSourceFiles, appSourceText } from '../../../../../testing/app-sources';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PmdDialogFrameComponent } from './pmd-dialog-frame.component';

/**
 * Scroll-ownership contract (double-scrollbar guard): exactly one element
 * per dialog owns vertical scrolling. jsdom has no layout engine, so this
 * can't measure scrollHeight — instead it proves the enforcement chain
 * that makes two nested scrollable elements impossible:
 *
 * 1. The frame really turns `scroll="child"` into a non-scrollable body
 *    (the .scroll-child class plus the overflow-y: hidden override), so a
 *    consumer's scroller can never stack on a body scrollbar — including
 *    the fractional-pixel case where the pane zoom rounds the body a
 *    pixel past its content.
 * 2. Every dialog under shared/components/dialog that declares its own
 *    vertical scroller tells the frame so, and no dialog hides the body
 *    scroll without owning it elsewhere. A new dialog that adds an
 *    `overflow-y: auto` region without `scroll="child"` (the exact recipe
 *    for double scrollbars) fails here.
 * 3. A dialog that WINDOWS its rows (docs/design/29-retro-lists.md) replaces
 *    scrolling rather than owning it: it must declare `scroll="none"` and
 *    must not keep a scroller of its own. Three directives window rows — the
 *    cursor list for one-control rows, the Aria-grid window for rows with
 *    several, and the icon grid for a measured grid of cells (doc 29 §7a,
 *    §6c) — and this branch has to know every name, or a windowed dialog's
 *    `[scroll]=` binding falls into the "no scroller ⇒ must not declare"
 *    branch below and fails for exactly the wrong reason. The list may live
 *    in a sibling component the dialog embeds (the table dialog's prize
 *    wall), so the sibling `./*.component` imports are read with it. The
 *    one named exception is a chooser beside kept prose (doc 29 §8,
 *    `CHOOSER_BESIDE_PROSE`), which declares its single scroller instead.
 *    A windowed dialog MAY keep ONE prose region beside its list (the
 *    bulletin board's pinned notes, #3392 step 4): marked
 *    `appPmdDialogScroll`, its overflow set by `appAutoScrollOverflow`'s
 *    host binding on the y axis, inside an `app-pmd-scroll-shell` — never
 *    a literal `overflow-y: auto`, and never two.
 *    The other named exception is a long text inside a card of a body-scrolled
 *    list (`SCROLLING_CARD_TEXT`).
 * 4. The one scroller is a keyboard stop (WCAG 2.1.1): the frame binds
 *    `appPmdDialogScroll` to its own body, and a `scroll="child"` dialog — whose
 *    scroller the frame cannot see — marks it itself. One that forgets is a
 *    list the d-pad cannot scroll once nothing in it takes focus (the pond's
 *    Rods & Prizes with no tickets, 2026-09-23).
 */

// Specs are bundled for the browser but execute in Node (vitest/jsdom), so
// reach process via globalThis — a bare `process` fails the bundle step.
const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const APP_ROOT = nodeProcess?.cwd() ?? '';
const DIALOG_DIR = join(APP_ROOT, 'src/app/shared/components/dialog');

/** All dialog component sources, recursively. */
function dialogComponentFiles(dir: string): readonly string[] {
    return appSourceFiles(dir, { extensions: ['.component.ts'] });
}

/** A vertical scroller declaration: overflow-y: auto or the shorthand. */
const VERTICAL_SCROLLER = /overflow(?:-y)?\s*:\s*auto/;
/** The frame is told a child owns the scroll (static or bound form). */
const DECLARES_CHILD_SCROLL = /(?:\sscroll="child"|\[scroll\]=)/;
/** The frame is told nobody scrolls (static or bound form). */
const DECLARES_NO_SCROLL = /(?:\sscroll="none"|\[scroll\]=)/;
/** A static `scroll="child"` — the form whose scroller is the consumer's. */
const STATIC_CHILD_SCROLL = /\sscroll="child"/;
/** The consumer's scroller is marked as the frame's scroll region. */
const MARKS_SCROLL_REGION = /<[a-z][^>]*\sappPmdDialogScroll[\s>]/;
/**
 * The dialog windows its rows instead of scrolling them — either pattern:
 * the cursor list, or the icon grid (which also pages the register's box
 * out of its store, doc 29 §6f, the job `appPmdGridWindow` had until it
 * was retired on 2026-10-12).
 */
const WINDOWS_ITS_ROWS = /appPmdCursorList|appPmdIconGrid/;

/** Every opening tag that marks a scroll region, attributes included. */
const MARKED_REGION_TAG = /<[a-z][\w-]*\s[^>]*?\bappPmdDialogScroll\b[^>]*>/g;

/**
 * Doc 29 §8's chooser/transcript split inside ONE framed dialog: a windowed
 * chooser beside a prose pane that keeps its bar (the chat widget's shape).
 * Such a dialog is windowed AND has a scroller, so the windowed branch below
 * would fail it; instead it must hand the frame that one scroller the
 * ordinary way (static `scroll="child"`, marked `appPmdDialogScroll`).
 * Named rather than inferred, so a windowed dialog that grows a scroller by
 * accident still fails the windowed rule.
 */
const CHOOSER_BESIDE_PROSE = new Set<string>([
    // Empty since 2026-11-14: its one member, the ?debug Pokémon picker,
    // was folded into the sprite viewer and deleted.
]);

/**
 * A dialog whose frame body scrolls a LIST OF CARDS, whose texts may
 * themselves be long: each scrolls inside its card, so the card's buttons
 * stay on screen (owner, 2026-12-21: a gift's message runs to 1,000
 * characters; a reply to a report also quotes the report). The body keeps
 * the frame's ownership; those two texts are the only other scrollers, each
 * capped by a `max-height` in `dvh`, marked
 * `appPmdDialogScroll` in an `app-pmd-scroll-shell` so the keyboard and pad
 * reach it. Named rather than inferred, so a dialog that nests a scroller by
 * accident still fails.
 */
const SCROLLING_CARD_TEXT = new Set<string>([
    'features/town/ui/dialog/gifts-dialog/gifts-dialog.component.ts',
]);

/**
 * A chooser that SCROLLS beside prose that scrolls (doc 29 §8a, owner
 * 2026-12-23: the crafting window's list and right side could not be
 * scrolled). Its list is `pageSize="all"` in a marked region of its own, and
 * the prose is a second; each stands in its scroll shell, and the frame still
 * scrolls nothing. A region bound to a condition is one the panel swaps to
 * when it is too short for both. Named rather than inferred, so a windowed
 * dialog that grows a scroller by accident still fails.
 */
const SCROLLING_CHOOSER = new Set<string>([
    'features/town/ui/dialog/crafting-dialog/crafting-dialog.component.ts',
]);

/**
 * One column that scrolls, with a long list in it that pages (doc 57 §2,
 * 2026-12-27): the make-room panel's arrivals, bag and storage, where storage
 * can be a thousand rows. The list declares its count, since a list in a
 * column has no box of its own to measure, and a row past the fold is one
 * scroll away. Named rather than inferred, as above.
 */
const PAGED_LIST_IN_COLUMN = new Set<string>([
    'make-room-dialog/make-room-dialog.component.ts',
]);

/**
 * The sources of the components a dialog imports from its own folder, or a
 * folder under it, that window rows themselves: an embedded windowed list is
 * the dialog's windowed list, and its host has to tell the frame so all the
 * same. The Trade Post's counters are the folder-under-it case
 * (`./stall-counter/stall-counter.component`).
 */
function embeddedWindowedSources(file: string, source: string): string[] {
    return [...source.matchAll(/from '\.\/((?:[\w-]+\/)*[\w-]+\.component)'/g)]
        .map(match => readFileSync(join(dirname(file), `${match[1]}.ts`), 'utf8'))
        .filter(embedded => WINDOWS_ITS_ROWS.test(embedded));
}

/**
 * The components a dialog composes from its feature's `ui/` that scroll
 * themselves, marked for the keyboard: the dialog hands them the scroll.
 */
function embeddedScrollers(file: string, source: string): string[] {
    return [...source.matchAll(/from '(\.\.\/\.\.\/[\w-]+\/[\w-]+\.component)'/g)]
        .map(match => readFileSync(join(dirname(file), `${match[1]}.ts`), 'utf8'))
        .filter(embedded => VERTICAL_SCROLLER.test(embedded) && MARKS_SCROLL_REGION.test(embedded));
}

describe('dialog scroll ownership', () => {
    describe('frame enforcement', () => {
        @Component({
            standalone: true,
            imports: [PmdDialogFrameComponent],
            template: `
                <app-pmd-dialog-frame [scroll]="scroll">
                    <div class="inner">content</div>
                </app-pmd-dialog-frame>
            `,
        })
        class HostComponent {
            scroll: 'body' | 'child' | 'none' = 'body';
        }

        function render(scroll: 'body' | 'child' | 'none') {
            const fixture = TestBed.createComponent(HostComponent);
            fixture.componentInstance.scroll = scroll;
            fixture.detectChanges();
            const frame: HTMLElement =
                fixture.nativeElement.querySelector('app-pmd-dialog-frame');
            const body: HTMLElement = frame.querySelector('.frame-body')!;
            return { frame, body };
        }

        beforeEach(async () => {
            await TestBed.configureTestingModule({
                imports: [HostComponent],
            }).compileComponents();
        });

        it('body mode: the body is the scroller and carries no override class', () => {
            const { frame } = render('body');
            expect(frame.classList.contains('scroll-child')).toBe(false);
        });

        it('only the scroll owner is a scroll region: the body in body mode, never otherwise', () => {
            expect(render('body').body.hasAttribute('data-pmd-scroll-region')).toBe(true);
            expect(render('child').body.hasAttribute('data-pmd-scroll-region')).toBe(false);
            expect(render('none').body.hasAttribute('data-pmd-scroll-region')).toBe(false);
        });

        it('child mode: the frame marks the body non-scrollable', () => {
            const { frame } = render('child');
            expect(frame.classList.contains('scroll-child')).toBe(true);
        });

        it('the stylesheet backs the class: scroll-child forces overflow-y: hidden on the body', () => {
            // jsdom applies component styles to the document but cannot
            // compute layout, so assert the rule pair at the source: the
            // base body scrolls, the scroll-child override pins it shut.
            const frameSource = readFileSync(
                join(DIALOG_DIR, 'pmd-dialog-frame/pmd-dialog-frame.component.ts'),
                'utf8',
            );
            expect(frameSource).toMatch(
                /\.frame-body\s*\{[^}]*overflow-y:\s*auto/,
            );
            expect(frameSource).toMatch(
                /:host\(\.scroll-child\)\s+\.frame-body\s*\{[^}]*overflow-y:\s*hidden/,
            );
        });

        it('none mode: the frame marks the body non-scrollable too', () => {
            const { frame } = render('none');
            expect(frame.classList.contains('scroll-none')).toBe(true);
            // …and does NOT borrow the child mode's class: the two modes mean
            // different things to the consumer audit below.
            expect(frame.classList.contains('scroll-child')).toBe(false);
        });

        it('scroll-none has its OWN stylesheet rule, not a grouped selector', () => {
            // Grouping it with .scroll-child would satisfy the sibling
            // assertion above for the wrong reason, so both rules are
            // asserted per-selector and must stay separate.
            const frameSource = readFileSync(
                join(DIALOG_DIR, 'pmd-dialog-frame/pmd-dialog-frame.component.ts'),
                'utf8',
            );
            expect(frameSource).toMatch(
                /:host\(\.scroll-none\)\s+\.frame-body\s*\{[^}]*overflow-y:\s*hidden/,
            );
            // …and no bar can appear sideways either.
            expect(frameSource).toMatch(
                /:host\(\.scroll-none\)\s+\.frame-body\s*\{[^}]*overflow-x:\s*hidden/,
            );
        });
    });

    describe('consumer audit', () => {
        const files = dialogDirs(APP_ROOT).flatMap(dialogComponentFiles).filter(
            f => !f.includes('pmd-dialog-frame'),
        );

        it('finds the dialog components (audit is not scanning an empty dir)', () => {
            expect(files.length).toBeGreaterThan(10);
        });

        for (const file of files) {
            const source = appSourceText(file);
            const usesFrame = source.includes('<app-pmd-dialog-frame');
            if (!usesFrame) continue;
            const name = dialogLabel(APP_ROOT, file);
            const hasOwnScroller = VERTICAL_SCROLLER.test(source);
            const declaresChild = DECLARES_CHILD_SCROLL.test(source);

            // Checked FIRST: a windowed dialog has no scroller, and the
            // "no scroller ⇒ must not declare" branch below would otherwise
            // fire on its `[scroll]=` binding (DECLARES_CHILD_SCROLL matches
            // the bound form too, since the bound value isn't readable here).
            const embedded = embeddedWindowedSources(file, source);
            if (CHOOSER_BESIDE_PROSE.has(name)) {
                it(`${name}: a windowed chooser beside kept prose (doc 29 §8) hands the frame its ONE scroller`, () => {
                    expect(WINDOWS_ITS_ROWS.test(source)).toBe(true);
                    expect(source.match(new RegExp(VERTICAL_SCROLLER.source, 'g'))?.length).toBe(1);
                    expect(STATIC_CHILD_SCROLL.test(source)).toBe(true);
                    expect(MARKS_SCROLL_REGION.test(source)).toBe(true);
                });
                continue;
            }
            if (SCROLLING_CHOOSER.has(name)) {
                it(`${name}: a list that scrolls beside prose that scrolls (doc 29 §8a), each a marked region in its own shell`, () => {
                    expect(source).toMatch(/pageSize="all"/);
                    expect(source).toMatch(/\sscroll="none"/);
                    const marked = source.match(/<div class="[\w-]+"[^>]*?\bappPmdDialogScroll\b[^>]*>/g) ?? [];
                    expect(marked.map(tag => /class="([\w-]+)"/.exec(tag)![1])).toEqual(['stage', 'recipe-scroll', 'about-body']);
                    for (const tag of marked) {
                        const before = source.slice(0, source.indexOf(tag));
                        expect(before.slice(before.lastIndexOf('<app-pmd-scroll-shell')), tag).toMatch(/^<app-pmd-scroll-shell[^>]*>\s*$/);
                    }
                    // A shell inside the panel never takes the bleed the frame hands down for its own edge.
                    expect(source).toMatch(/\.tab-panel \{[^}]*--pmd-scroll-shell-bleed: 0px;/);
                });
                continue;
            }
            if (PAGED_LIST_IN_COLUMN.has(name)) {
                it(`${name}: one marked column scrolls, and the one list in it pages by a declared count, with a rail`, () => {
                    expect(source.match(new RegExp(VERTICAL_SCROLLER.source, 'g'))).toHaveLength(1);
                    expect(STATIC_CHILD_SCROLL.test(source)).toBe(true);
                    expect(source.match(MARKED_REGION_TAG)).toHaveLength(1);
                    expect(source.match(/\[appPmdCursorList\]=/g)).toHaveLength(1);
                    expect(source).toMatch(/\[pageSize\]="storageRows"/);
                    expect(source).toContain('<app-pmd-cursor-rail');
                });
                continue;
            }
            if (WINDOWS_ITS_ROWS.test(source) || embedded.length > 0) {
                it(`${name}: a windowed list replaces scrolling, so nothing in the dialog may scroll`, () => {
                    expect(hasOwnScroller).toBe(false);
                    expect(embedded.filter(child => VERTICAL_SCROLLER.test(child))).toEqual([]);
                    expect(DECLARES_NO_SCROLL.test(source)).toBe(true);
                });
                const marked = source.match(MARKED_REGION_TAG) ?? [];
                if (marked.length > 0) {
                    it(`${name}: a windowed dialog keeps at most ONE prose region, scrolled by the directive in a scroll shell`, () => {
                        expect(marked).toHaveLength(1);
                        const tag = marked[0] ?? '';
                        // Or bound, both on one condition: off, the region is plain content of the frame's column
                        // (Set Out on a short screen).
                        const bound = /\s\[appPmdDialogScroll\]="([^"]+)"/.exec(tag)?.[1];
                        if (bound) expect(tag).toContain(`[appAutoScrollOverflow]="${bound}"`);
                        else expect(tag).toMatch(/\sappAutoScrollOverflow[\s>]/);
                        expect(tag).toMatch(/\sautoScrollAxis="y"/);
                        const shellOpen = source.lastIndexOf('<app-pmd-scroll-shell', source.indexOf(tag));
                        expect(shellOpen).toBeGreaterThan(-1);
                        expect(source.slice(shellOpen, source.indexOf(tag))).not.toContain('</app-pmd-scroll-shell>');
                    });
                }
                continue;
            }

            if (SCROLLING_CARD_TEXT.has(name)) {
                it(`${name}: the body scrolls the cards, and a card's two texts, the quoted report and the message, each scroll capped and marked`, () => {
                    expect(declaresChild).toBe(false);
                    const rules = source.match(/\{[^{}]*overflow-y:\s*auto[^{}]*\}/g) ?? [];
                    expect(rules).toHaveLength(2);
                    for (const rule of rules) expect(rule).toMatch(/max-height:\s*calc\(\d+dvh \* var\(--ui-dialog-zoom-inv/);
                    const marked = source.match(MARKED_REGION_TAG) ?? [];
                    expect(marked).toHaveLength(2);
                    expect(marked[0]).toContain('class="quote"');
                    expect(marked[1]).toContain("'letter-body' : 'message'");
                    for (const tag of marked) {
                        const before = source.slice(0, source.indexOf(tag));
                        expect(before.slice(before.lastIndexOf('<app-pmd-scroll-shell')), tag).toMatch(/^<app-pmd-scroll-shell[^>]*>\s*$/);
                    }
                });
                continue;
            }

            if (hasOwnScroller) {
                it(`${name}: declares its own scroller, so it must hand the frame scroll ownership (scroll="child")`, () => {
                    expect(declaresChild).toBe(true);
                });
                if (STATIC_CHILD_SCROLL.test(source)) {
                    it(`${name}: marks its scroller appPmdDialogScroll, so the keyboard and pad can scroll it`, () => {
                        expect(MARKS_SCROLL_REGION.test(source)).toBe(true);
                    });
                }
            } else if (embeddedScrollers(file, source).length > 0) {
                it(`${name}: a part of it scrolls itself, so it must hand the frame scroll ownership (scroll="child")`, () => {
                    expect(declaresChild).toBe(true);
                });
            } else {
                it(`${name}: has no scroller of its own, so the body must stay the scroll owner (no scroll="child")`, () => {
                    expect(declaresChild).toBe(false);
                });
            }
        }
    });
});
