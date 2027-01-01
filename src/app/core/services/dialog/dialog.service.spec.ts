import { Component, InjectionToken, inject } from '@angular/core';
import type { StaticProvider } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibRovingToolbarDirective, LibRovingToolbarItemDirective } from '@singularity/ngx-ui';

import { LostPictures } from '../../../shared/components/item-icon/lost-pictures';
import { DialogService } from './dialog.service';

@Component({ standalone: true, template: '' })
class PictureMemoryDialogComponent {
    readonly lost = inject(LostPictures);
}

@Component({
    standalone: true,
    template: `
        <button type="button" class="before">before</button>
        <div role="grid">
            <div role="row">
                <button type="button" class="cell-a" role="gridcell">a</button>
                <button type="button" class="cell-b" role="gridcell">b</button>
            </div>
        </div>
        <button type="button" class="after">after</button>
    `,
})
class GridDialogComponent {}

@Component({
    standalone: true,
    template: `
        <button type="button" class="one">one</button>
        <button type="button" class="two">two</button>
    `,
})
class PlainDialogComponent {}

/**
 * The frame's header X, standing last in DOM order as the frame renders it.
 * A plain button carrying the marker, so this spec needs no frame.
 */
@Component({
    standalone: true,
    template: `
        <button type="button" class="one">one</button>
        <button type="button" class="two">two</button>
        <button type="button" class="x" data-pmd-frame-close aria-label="Close">x</button>
    `,
})
class FrameCloseDialogComponent {}

/** A picture inside a button, as a guild emblem draws its pixel art: SVG `<image>`s with an `href`. */
@Component({
    standalone: true,
    template: `
        <button type="button" class="one">
            <svg aria-hidden="true"><image href="data:image/png;base64,AA==" /></svg>
            one
        </button>
        <a class="link" href="#two">two</a>
    `,
})
class PictureDialogComponent {}

/** A one-dimensional arrow owner — what an `appPmdCursorList` looks like here. */
@Component({
    standalone: true,
    template: `
        <button type="button" class="outside">outside</button>
        <ul role="list" data-pmd-arrow-owner>
            <li><button type="button" class="row-a">a</button></li>
            <li><button type="button" class="row-b">b</button></li>
        </ul>
    `,
})
class CursorListDialogComponent {}

/** ngx-ui's menu with every row refused: the listbox is the Tab stop, its focused row is not. */
@Component({
    standalone: true,
    template: `
        <button type="button" class="before">before</button>
        <div role="listbox" tabindex="0" data-pmd-arrow-owner aria-label="team">
            <button type="button" role="option" aria-selected="false" tabindex="-1" class="refused">a</button>
        </div>
        <button type="button" class="beside">beside</button>
    `,
})
class RefusedListDialogComponent {}

/**
 * A horizontal toolbar (ngx-ui's roving one: one Tab stop, every other item
 * `tabindex="-1"`) between a control above and a control below, and a
 * vertical toolbar, which claims Up/Down and not Left/Right.
 */
@Component({
    standalone: true,
    imports: [LibRovingToolbarDirective, LibRovingToolbarItemDirective],
    template: `
        <button type="button" class="above">above</button>
        <div libRovingToolbar aria-label="shelf">
            <button type="button" libRovingToolbarItem class="first">first</button>
            <button type="button" libRovingToolbarItem class="second">second</button>
        </div>
        <button type="button" class="below">below</button>
        <div role="toolbar" aria-orientation="vertical" aria-label="column">
            <button type="button" class="column">column</button>
        </div>
        <button type="button" class="last">last</button>
    `,
})
class ToolbarDialogComponent {}

/**
 * A listbox that does NOT handle arrows — partner-select-dialog was exactly
 * this until it became an icon grid, and any such dialog depends on the walk.
 */
@Component({
    standalone: true,
    template: `
        <div role="listbox" aria-label="candidates">
            <button type="button" role="option" class="card-a">a</button>
            <button type="button" role="option" class="card-b">b</button>
        </div>
    `,
})
class PlainListboxDialogComponent {}

/**
 * The input zoo the walk has to tell apart. Tag name says INPUT for all of
 * them; only `type` says which ones do something with an arrow.
 */
@Component({
    standalone: true,
    template: `
        <button type="button" class="lead">lead</button>
        <input type="checkbox" class="box" aria-label="box" />
        <input type="range" class="range" aria-label="range" />
        <input type="text" class="text" aria-label="text" />
        <input type="number" class="number" aria-label="number" />
        <input type="radio" name="r" class="radio" aria-label="radio" />
        <select class="select" aria-label="select">
            <option>a</option>
            <option>b</option>
        </select>
        <textarea class="area" aria-label="area"></textarea>
        <button type="button" class="tail">tail</button>
    `,
})
class InputZooDialogComponent {}

describe('DialogService', () => {
    let service: DialogService;

    beforeEach(() => {
        TestBed.configureTestingModule({});
        service = TestBed.inject(DialogService);
    });

    it('should be created', () => {
        expect(service).toBeTruthy();
    });

    it('a modal surface that is not a CDK pane counts as open until released, once', () => {
        // Whiscash Pond's full-view lake: every "is the UI up" gate reads this.
        expect(service.hasOpenDialogs()).toBe(false);
        const releaseA = service.holdModal();
        const releaseB = service.holdModal();
        expect(service.hasOpenDialogs()).toBe(true);
        releaseA();
        releaseA();
        expect(service.hasOpenDialogs()).toBe(true);
        releaseB();
        expect(service.hasOpenDialogs()).toBe(false);
    });

    it('says a full view is covered by a pane or by a second modal surface, never by itself', () => {
        const release = service.holdModal();
        expect(service.fullViewCovered()).toBe(false);
        const releaseHub = service.holdModal();
        expect(service.fullViewCovered()).toBe(true);
        releaseHub();
        expect(service.fullViewCovered()).toBe(false);
        const pane = service.open(PlainDialogComponent);
        expect(service.fullViewCovered()).toBe(true);
        pane.close();
        expect(service.fullViewCovered()).toBe(false);
        release();
    });

    it('tells the dialog under another that an Escape was for the one over it', () => {
        const escape = () => {
            const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
            Object.defineProperty(event, 'keyCode', { value: 27 });
            document.body.dispatchEvent(event);
        };
        const under = service.open(PlainDialogComponent);
        const over = service.open(PlainDialogComponent);
        const closed: string[] = [];
        under.closed.subscribe(() => closed.push('under'));
        over.closed.subscribe(() => closed.push('over'));
        // What a menu in `under` hears: the document, after CDK's body listener.
        const heard: boolean[] = [];
        const listen = () => heard.push(service.escapeWasForAnother(under));
        document.addEventListener('keydown', listen);
        escape();
        expect(closed).toEqual(['over']);
        escape();
        document.removeEventListener('keydown', listen);
        expect(closed).toEqual(['over', 'under']);
        expect(heard).toEqual([true, false]);
    });

    /**
     * Arrow-key ownership (doc 26 §5). The dialog layer walks focus between
     * controls with the arrow keys, which is right for a column of buttons
     * and wrong for a board: a `role="grid"` navigates in two dimensions,
     * and "one square up" must not become "eight presses left".
     */
    describe('arrow-key ownership', () => {
        function press(target: Element, key: string): KeyboardEvent {
            const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
            target.dispatchEvent(event);
            return event;
        }

        /**
         * `focusablesIn` filters on `offsetParent !== null` — the cheap
         * "is it visible" test — and jsdom pins `offsetParent` to null for
         * everything, so without this patch the walk finds zero candidates
         * and focus never moves, in every spec, silently. Assertions on
         * `defaultPrevented` alone survive that; assertions on where focus
         * LANDED do not, and where it landed is what the player sees.
         */
        let restoreOffsetParent: (() => void) | null = null;

        function makeElementsVisible(): void {
            const original = Object.getOwnPropertyDescriptor(
                HTMLElement.prototype,
                'offsetParent',
            );
            Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
                configurable: true,
                get(this: HTMLElement) {
                    return this.parentElement;
                },
            });
            restoreOffsetParent = () => {
                if (original) Object.defineProperty(HTMLElement.prototype, 'offsetParent', original);
                else delete (HTMLElement.prototype as { offsetParent?: unknown }).offsetParent;
            };
        }

        afterEach(() => {
            restoreOffsetParent?.();
            restoreOffsetParent = null;
            service.closeAll();
            document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        });

        it('leaves arrow keys alone inside a role="grid" so the grid can use both axes', () => {
            service.open(GridDialogComponent);
            const cell = document.querySelector('.cell-a')!;
            (cell as HTMLElement).focus();
            const event = press(cell, 'ArrowDown');
            // Unhandled by the dialog layer: the grid's own keydown handler
            // is what moves focus, and it needs the event un-consumed.
            expect(event.defaultPrevented).toBe(false);
        });

        it('still walks focus with the arrow keys everywhere else', () => {
            service.open(PlainDialogComponent);
            const first = document.querySelector('.one')!;
            (first as HTMLElement).focus();
            const event = press(first, 'ArrowDown');
            expect(event.defaultPrevented).toBe(true);
        });

        it('walks past an SVG picture’s href to the next control, and stops on a link', () => {
            makeElementsVisible();
            service.open(PictureDialogComponent);
            const one = document.querySelector<HTMLElement>('.one')!;
            const link = document.querySelector<HTMLElement>('.link')!;
            one.focus();
            press(one, 'ArrowDown');
            expect(document.activeElement).toBe(link);
            press(link, 'ArrowUp');
            expect(document.activeElement).toBe(one);
        });

        it('never walks onto the frame’s header X, in either direction', () => {
            // B and Escape already close, so the walk keeps the pad on the
            // controls; Tab and a pointer still reach the X.
            makeElementsVisible();
            service.open(FrameCloseDialogComponent);
            const one = document.querySelector<HTMLElement>('.one')!;
            const two = document.querySelector<HTMLElement>('.two')!;
            two.focus();
            press(two, 'ArrowDown');
            expect(document.activeElement).toBe(one);
            press(one, 'ArrowUp');
            expect(document.activeElement).toBe(two);
            // Even from the X itself (a Tab put it there), the walk lands on
            // a control rather than counting the X as a stop.
            const x = document.querySelector<HTMLElement>('.x')!;
            x.focus();
            press(x, 'ArrowDown');
            expect(document.activeElement).toBe(one);
        });

        it('does not steal arrows from a control outside the grid in the same dialog', () => {
            service.open(GridDialogComponent);
            const before = document.querySelector('.before')!;
            (before as HTMLElement).focus();
            expect(press(before, 'ArrowDown').defaultPrevented).toBe(true);
        });

        it('leaves arrow keys alone inside [data-pmd-arrow-owner] (a cursor list)', () => {
            service.open(CursorListDialogComponent);
            const row = document.querySelector('.row-a')!;
            (row as HTMLElement).focus();
            // A cursor list drives its own window off the cursor; the walk
            // must not move focus out from under it.
            expect(press(row, 'ArrowDown').defaultPrevented).toBe(false);
        });

        /**
         * Trade Post, 2026-11-23: Right on the stall's "Your listings" put
         * focus on the grid below. The walk counts only Tab stops, and the
         * roving toolbar keeps one, so the toolbar's other items were
         * unreachable by arrow. A horizontal toolbar owns Left/Right now;
         * Up/Down are still the walk.
         */
        it('leaves Left/Right to a horizontal toolbar, and still walks Up/Down off it', () => {
            makeElementsVisible();
            service.open(ToolbarDialogComponent);
            TestBed.tick();
            const first = document.querySelector<HTMLElement>('.first')!;
            const second = document.querySelector<HTMLElement>('.second')!;
            expect(second.tabIndex).toBe(-1);
            first.focus();
            press(first, 'ArrowRight');
            expect(document.activeElement).toBe(second);
            press(second, 'ArrowLeft');
            expect(document.activeElement).toBe(first);
            // A typed direction is the same key.
            press(first, 'd');
            expect(document.activeElement).toBe(second);
            expect(press(second, 'ArrowDown').defaultPrevented).toBe(true);
            expect(document.activeElement).toBe(document.querySelector('.below'));
            second.focus();
            press(second, 'ArrowUp');
            expect(document.activeElement).toBe(document.querySelector('.above'));
        });

        it('still walks Left/Right off a vertical toolbar', () => {
            makeElementsVisible();
            service.open(ToolbarDialogComponent);
            const column = document.querySelector<HTMLElement>('.column')!;
            column.focus();
            expect(press(column, 'ArrowRight').defaultPrevented).toBe(true);
            expect(document.activeElement).toBe(document.querySelector('.last'));
        });

        it('still walks focus inside a plain role="listbox" that owns no arrows', () => {
            // THE fence on arrowOwner. A dialog that declares
            // role="listbox" with no keydown handler of its own (the partner
            // pick was one, on character creation): inferring arrow
            // ownership from the ROLE instead of the explicit attribute
            // would make this walk bail, leave nobody handling the keys, and
            // turn every option keyboard-unreachable (2.1.1).
            service.open(PlainListboxDialogComponent);
            const card = document.querySelector('.card-a')!;
            (card as HTMLElement).focus();
            expect(press(card, 'ArrowDown').defaultPrevented).toBe(true);
        });

        /**
         * PLAYTEST 2026-09-14: "the arrow keys stop moving along the grid
         * list when it hits a checkbox". The bail was by TAG NAME, so a
         * checkbox — which has no native arrow behaviour at all — declined
         * the key that nobody else was going to handle. Narrowed to the types
         * that genuinely use arrows; these two tests are the fence, and they
         * must stay a matched pair or the next "simplification" restores
         * either the dead walk or a slider you cannot nudge.
         */
        it('walks focus off a checkbox — it has no arrow behaviour of its own', () => {
            makeElementsVisible();
            service.open(InputZooDialogComponent);
            const box = document.querySelector<HTMLElement>('.box')!;
            box.focus();
            const event = press(box, 'ArrowDown');
            expect(event.defaultPrevented).toBe(true);
            // The next control in the roving order, not "somewhere else"
            expect(document.activeElement).toBe(document.querySelector('.range'));
            // …and backwards off the box lands on the one before it
            box.focus();
            press(box, 'ArrowUp');
            expect(document.activeElement).toBe(document.querySelector('.lead'));
        });

        it('leaves arrows to the controls that DO answer them', () => {
            service.open(InputZooDialogComponent);
            for (const selector of ['.text', '.number', '.select', '.area']) {
                const control = document.querySelector(selector)!;
                (control as HTMLElement).focus();
                expect(
                    press(control, 'ArrowDown').defaultPrevented,
                    `${selector} must keep its own arrow keys`,
                ).toBe(false);
            }
            // A slider or radio keeps Left/Right: they change its value
            for (const selector of ['.range', '.radio']) {
                const control = document.querySelector(selector)!;
                (control as HTMLElement).focus();
                expect(
                    press(control, 'ArrowRight').defaultPrevented,
                    `${selector} must keep Left/Right`,
                ).toBe(false);
            }
        });

        /**
         * Owner, 2026-11-04: Up/Down on a slider moved its VALUE, and players
         * expected the next row. A slider or radio is one row of the list:
         * Up/Down walk on, as the d-pad already did, the value untouched.
         */
        it('walks off a slider or radio on Up/Down, its value untouched', () => {
            makeElementsVisible();
            service.open(InputZooDialogComponent);
            const range = document.querySelector<HTMLInputElement>('.range')!;
            range.value = '50';
            range.focus();
            expect(press(range, 'ArrowDown').defaultPrevented).toBe(true);
            expect(document.activeElement).toBe(document.querySelector('.text'));
            expect(range.value).toBe('50');
            range.focus();
            press(range, 'ArrowUp');
            expect(document.activeElement).toBe(document.querySelector('.box'));
            const radio = document.querySelector<HTMLInputElement>('.radio')!;
            radio.focus();
            expect(press(radio, 'ArrowDown').defaultPrevented).toBe(true);
            expect(document.activeElement).toBe(document.querySelector('.select'));
            expect(radio.checked).toBe(false);
        });

        /**
         * Playtest: "I can pick both options, but WASD doesn't work — only
         * arrow keys/controller." The walker's keys are what a player's left
         * hand is already on, and a dialog that answers two of the three
         * input routes is a dialog they have to look away from. Translated
         * once, here, onto the SAME arrow strings the d-pad already produces
         * — so every branch below (walk, arrow owner, slider) is reached by
         * all three routes or by none.
         */
        describe('W/A/S/D is the same direction the arrows are', () => {
            it('walks focus exactly like the arrow keys', () => {
                makeElementsVisible();
                service.open(PlainDialogComponent);
                const one = document.querySelector<HTMLElement>('.one')!;
                one.focus();

                expect(press(one, 's').defaultPrevented).toBe(true);
                expect(document.activeElement).toBe(document.querySelector('.two'));

                press(document.activeElement!, 'w');
                expect(document.activeElement).toBe(one);
                // …and left/right walk the same order, as the arrows do
                press(one, 'd');
                expect(document.activeElement).toBe(document.querySelector('.two'));
                press(document.activeElement!, 'a');
                expect(document.activeElement).toBe(one);
            });

            it('reaches an arrow owner as the arrow it stands for', () => {
                // A cursor list understands ArrowDown and has never heard of
                // 's'. Re-dispatching keeps ONE key table in the app.
                service.open(CursorListDialogComponent);
                const row = document.querySelector<HTMLElement>('.row-a')!;
                const seen: string[] = [];
                row.addEventListener('keydown', event => seen.push(event.key));
                row.focus();

                const typed = press(row, 's');
                expect(typed.defaultPrevented).toBe(true);
                // Only the arrow reaches the list: the letter is consumed in
                // the capture phase and replaced, so the owner never has to
                // know a second key table exists.
                expect(seen).toEqual(['ArrowDown']);
            });

            it('nudges a focused slider, which has no letters of its own', () => {
                service.open(InputZooDialogComponent);
                const range = document.querySelector<HTMLInputElement>('.range')!;
                range.value = '50';
                range.focus();
                expect(press(range, 'd').defaultPrevented).toBe(true);
                expect(Number(range.value)).toBeGreaterThan(50);
            });

            it('leaves the letters alone wherever they are TEXT', () => {
                // The fence. Eating a keystroke in a name field is not
                // something the player can undo by pressing something else.
                service.open(InputZooDialogComponent);
                for (const selector of ['.text', '.number', '.select', '.area']) {
                    const control = document.querySelector<HTMLElement>(selector)!;
                    control.focus();
                    for (const key of ['w', 'a', 's', 'd']) {
                        expect(
                            press(control, key).defaultPrevented,
                            `${selector} must keep its own "${key}"`,
                        ).toBe(false);
                    }
                }
            });

            it('leaves a letter alone when it is half of a shortcut', () => {
                service.open(PlainDialogComponent);
                const one = document.querySelector<HTMLElement>('.one')!;
                one.focus();
                const event = new KeyboardEvent('keydown', {
                    key: 'a',
                    ctrlKey: true,
                    bubbles: true,
                    cancelable: true,
                });
                one.dispatchEvent(event);
                expect(event.defaultPrevented).toBe(false);
            });
        });

        it('leaves a list whose rows are all refused on the first Right: the walk stands where the list is', () => {
            // Such a list is one Tab stop itself, and the cursor's row is none:
            // counted as nowhere, the first press only moved from row to list.
            makeElementsVisible();
            service.open(RefusedListDialogComponent);
            const at = (selector: string) => document.querySelector<HTMLElement>(selector)!;
            at('.refused').focus();
            service.walkFocus(1);
            expect(document.activeElement).toBe(at('.beside'));
            at('.refused').focus();
            service.walkFocus(-1);
            expect(document.activeElement).toBe(at('.before'));
        });

        it('exposes walkFocus as the decline path for an arrow owner', () => {
            // A cursor list clamps up/down but hands left/right back, which
            // it can only do if the walk is callable from outside. Making
            // this private again re-traps the list.
            expect(typeof service.walkFocus).toBe('function');
            service.open(CursorListDialogComponent);
            expect(() => service.walkFocus(1)).not.toThrow();
        });
    });
});

describe('the pictures a dialog could not load', () => {
    it('are remembered by that dialog alone, so the next one asks again', () => {
        const dialogs = TestBed.inject(DialogService);
        const open = () => dialogs.open(PictureMemoryDialogComponent).componentInstance!.lost;
        const first = open();
        first.add('oran_berry');
        expect(first.has('oran_berry')).toBe(true);
        expect(open().has('oran_berry')).toBe(false);
        dialogs.closeAll();
    });

    it('leave what the caller provides in place', () => {
        const dialogs = TestBed.inject(DialogService);
        const WHO = new InjectionToken<string>('who');
        const who = (providers: StaticProvider[] | (() => StaticProvider[])) =>
            dialogs.open(PictureMemoryDialogComponent, { providers }).componentRef!.injector.get(WHO);
        expect(who([{ provide: WHO, useValue: 'a list' }])).toBe('a list');
        expect(who(() => [{ provide: WHO, useValue: 'a function' }])).toBe('a function');
        dialogs.closeAll();
    });
});
