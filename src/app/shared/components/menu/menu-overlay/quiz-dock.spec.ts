import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { MenuOverlayComponent } from './menu-overlay.component';
import { MenuControllerService } from '../../../../core/services/menu/menu-controller.service';
import type { MenuOption } from '../menu-option.model';

/**
 * The personality quiz's answer dock — `dock="above-description"`.
 *
 * The report (2026-09-22): "Personality quiz on portrait mobile/iPad: options
 * overflow the panel."
 *
 * ## What broke, and why this file is about STRUCTURE
 *
 * The default dock went flex when the main menu's two panels were found
 * painted on top of each other (#200). This dock was left absolutely
 * positioned, on the argument that its panels are stacked by construction —
 * the answers hang off the question's own top edge — so they cannot overlap.
 * That is true, and it is only half of fitting: the pair grew UPWARD from
 * `bottom: 24px` with nothing bounding the top, so on a box too short to hold
 * it the answers left the top of the design box instead of landing on the
 * question. Clipped off the top and painted over each other are the same bug
 * with different debris.
 *
 * The fix is a flex column, which jsdom cannot measure — it has no layout
 * engine. So the split across the three files that guard this is:
 *
 * - **here:** the DOM the flex rules need. A flex/shrink/scroll declaration
 *   is attached to an element, and the old dock's first move was to delete
 *   that element from the layout (`display: contents` on `.menu-region`), so
 *   "the box exists, holds the answers, and is a sibling of the question
 *   rather than its parent" is the precondition every one of those rules has.
 *   Plus: the dock is not allowed to cope with a long question by dropping
 *   answers, so every option the controller pushes has to reach the DOM.
 * - `ui-scale.config.spec.ts`: the arithmetic — the longest shipped question
 *   plus its answers against the design box each target device computes.
 * - `e2e/tests/quiz-fit.spec.ts`: the same claim through real layout.
 */

// Specs are bundled for the browser but execute in Node (vitest/jsdom), so
// reach process via globalThis — a bare `process` fails the bundle step.
const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const APP_ROOT = nodeProcess?.cwd() ?? '';
const read = (path: string) => readFileSync(join(APP_ROOT, path), 'utf8');

const MENU_SCSS = read(
    'src/app/shared/components/menu/menu-overlay/menu-overlay.component.scss',
);

/**
 * The real quiz questions, from the shipped pack — the same source the scene
 * reads at runtime (`personality-quiz.scene.ts` maps each option's `text` to
 * a label and the question's `title` to every option's description).
 */
const QUIZ_QUESTIONS = Object.values(
    (
        JSON.parse(read('public/i18n/en.json')) as {
            personality_quiz: {
                questions: Record<
                    string,
                    { title: string; options: Record<string, { text: string }> }
                >;
            };
        }
    ).personality_quiz.questions,
);

/** A question as the scene pushes it: one option per answer, title on each. */
const asMenu = (question: { title: string; options: Record<string, { text: string }> }) =>
    Object.values(question.options).map(
        (option): MenuOption => ({
            label: option.text,
            description: question.title,
            action: () => undefined,
        }),
    );

/** The widest question in the pack, by answer count then by title length. */
const worstQuestion = QUIZ_QUESTIONS.reduce((worst, question) =>
    Object.keys(question.options).length > Object.keys(worst.options).length ||
    (Object.keys(question.options).length === Object.keys(worst.options).length &&
        question.title.length > worst.title.length)
        ? question
        : worst,
);

interface Rendered {
    overlay: HTMLElement;
    dock: HTMLElement;
    region: HTMLElement;
    description: HTMLElement;
    options: HTMLElement[];
}

type Fixture = ComponentFixture<MenuOverlayComponent>;

function mount(dock: 'top-left' | 'above-description'): Fixture {
    const fixture = TestBed.createComponent(MenuOverlayComponent);
    fixture.componentRef.setInput('dock', dock);
    return fixture;
}

/**
 * Push `menu` through the controller into an overlay that is already mounted
 * — the quiz's own path: `personality-quiz.scene.ts` calls `openMenu` once
 * per question on the one overlay it stood up, it never builds a new one.
 */
function show(fixture: Fixture, menu: MenuOption[]): Rendered {
    TestBed.inject(MenuControllerService).openMenu(menu);
    fixture.detectChanges();

    const host: HTMLElement = fixture.nativeElement;
    return {
        overlay: host.querySelector('.menu-overlay')!,
        dock: host.querySelector('.dock')!,
        region: host.querySelector('.menu-region')!,
        description: host.querySelector('.menu-overlay-description')!,
        // The lib renders each option as a native <button> carrying the
        // Listbox pattern's role; match on the class so this does not also
        // depend on @angular/aria's attribute timing under jsdom.
        options: [...host.querySelectorAll<HTMLElement>('.lib-game-menu-item')],
    };
}

const render = (dock: 'top-left' | 'above-description', menu: MenuOption[]): Rendered =>
    show(mount(dock), menu);

describe('the quiz answer dock', () => {
    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [MenuOverlayComponent],
        }).compileComponents();
    });

    afterEach(() => {
        TestBed.inject(MenuControllerService).clear();
    });

    it('marks the overlay so the dock rules can find it — and only for the quiz', () => {
        // The whole of the layout difference between the two docks hangs off
        // this one class; every `.menu-overlay.dock-above …` rule is dead
        // without it, and the main menu would inherit the quiz's shape with
        // it.
        expect(render('above-description', asMenu(worstQuestion)).overlay.classList).toContain(
            'dock-above',
        );
        expect(
            render('top-left', asMenu(worstQuestion)).overlay.classList.contains('dock-above'),
        ).toBe(false);
    });

    it('gives the answers a box of their own, as a SIBLING of the question', () => {
        // `.menu-region` is where `flex: 0 1 auto`, `min-height: 0` and
        // `overflow-y: auto` live — i.e. the shrink and the scroll. It has to
        // be a real element that holds the menu and nothing else, and the
        // question has to be outside it, or the question scrolls away with
        // the answers instead of staying put beneath them.
        const { dock, region, description } = render(
            'above-description',
            asMenu(worstQuestion),
        );
        expect(region.querySelector('lib-game-menu')).not.toBeNull();
        expect(region.contains(description)).toBe(false);
        expect(dock.contains(region)).toBe(true);
        expect(dock.contains(description)).toBe(true);

        // Two layout children, answers first. The order is what
        // `justify-content: flex-end` turns into "answers stacked on the
        // question" rather than the reverse.
        const children = [...dock.children];
        expect(children).toHaveLength(2);
        expect(children[0]).toBe(region);
        expect(children[1]).toBe(description);
    });

    it('renders every answer the question offers, at every count it offers', () => {
        // The failure this rules out is the quiet one: a dock that "fits" a
        // long question by rendering fewer answers than were pushed. Whatever
        // will not fit is the scroller's problem, never the template's — so
        // the DOM count tracks the menu exactly, including counts the pack
        // does not ship today.
        //
        // ONE overlay, every question pushed through it in turn, as the quiz
        // does. This used to mount a fresh overlay per question — 65 full
        // component trees (listbox, gamepad and sound wiring, a cursor
        // image) in one test — which is why it took 6-7s against the 5s
        // limit on a loaded box while taking 0.4s on a quiet one. It is also
        // the stricter check: going from a four-answer question to a
        // two-answer one has to REMOVE rows, which a fresh mount never tested.
        const fixture = mount('above-description');
        for (const question of QUIZ_QUESTIONS) {
            const menu = asMenu(question);
            const { options } = show(fixture, menu);
            expect(options.map(option => option.textContent?.trim())).toEqual(
                menu.map(option => option.label),
            );
        }
        // ...and past the pack: six answers render as six rows.
        const six = Array.from({ length: 6 }, (_, index) => ({
            label: `Answer ${index + 1}`,
            description: worstQuestion.title,
            action: () => undefined,
        }));
        expect(show(fixture, six).options).toHaveLength(6);
    });

    it('puts the question in the description box, and announces it', () => {
        // In this dock the description is the QUESTION, not a caption for the
        // option above it — the scene sets the same title on every option, so
        // it reads the same whichever answer the cursor is on.
        const { description } = render('above-description', asMenu(worstQuestion));
        expect(description.textContent?.trim()).toBe(worstQuestion.title);
        expect(description.getAttribute('aria-live')).toBe('polite');
    });

    it('sizes nothing from the template, at any answer count', () => {
        // The layout is the only thing allowed to cope with a box too small.
        // An inline height/width here would be a per-count hack that the
        // scroll valve and the design-box budget both stop being able to see.
        const fixture = mount('above-description');
        for (const count of [2, 3, 4, 6]) {
            const menu = Array.from({ length: count }, (_, index) => ({
                label: `Answer ${index + 1}`,
                description: worstQuestion.title,
                action: () => undefined,
            }));
            const { dock, region, description } = show(fixture, menu);
            for (const element of [dock, region, description]) {
                expect(element.getAttribute('style'), `${count} answers`).toBeNull();
            }
        }
    });

    it('lays the dock out as a flex column that degrades into a scroll', () => {
        // jsdom has no flex, so the rules themselves are checked as source
        // text — and what matters is that they are the SAME mechanism the
        // default dock uses, not a second one. The absolute positioning and
        // the `display: contents` are the two things whose return would
        // silently undo everything above.
        expect(MENU_SCSS).toMatch(/\.menu-overlay\.dock-above \.dock\s*\{[^}]*display:\s*flex/);
        expect(MENU_SCSS).toMatch(/\.menu-overlay\.dock-above \.dock\s*\{[^}]*min-height:\s*0/);
        expect(MENU_SCSS).toMatch(/\.menu-region\s*\{[^}]*flex:\s*0 1 auto/);
        expect(MENU_SCSS).toMatch(/\.menu-region\s*\{[^}]*min-height:\s*0/);
        expect(MENU_SCSS).toMatch(/\.menu-region\s*\{[^}]*overflow-y:\s*auto/);
        expect(MENU_SCSS).not.toMatch(/\.dock-above[^{]*\{[^}]*position:\s*absolute/);
        expect(MENU_SCSS).not.toMatch(/\.dock-above \.menu-region\s*\{[^}]*display:\s*contents/);
        // The question never shrinks; the answers do. If both could, a long
        // question would eat the answers instead of scrolling them.
        expect(MENU_SCSS).toMatch(/\.menu-overlay-description\s*\{[^}]*flex:\s*0 0 auto/);
    });

    it('is what the quiz asks for, and the quiz still brings no layout of its own', () => {
        // The wiring the whole fix hangs on, and the reason the fix belongs
        // in the shared component: the quiz overlay is a background and a
        // dock attribute. A private copy of any of this here is how the two
        // docks drift apart again.
        const quiz = read(
            'src/app/shared/components/overlays/personality-quiz-overlay/' +
                'personality-quiz-overlay.component.ts',
        );
        expect(quiz).toMatch(/<app-menu-overlay dock="above-description">/);
        expect(quiz).not.toMatch(/menu-overlay-menu|menu-overlay-description|\.menu-region/);
    });
});
