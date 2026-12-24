import { Component, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { LibGameButtonDirective, LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Subject } from 'rxjs';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { MovePreviewComponent } from './move-preview.component';
import { BALANCE } from '../../config/balance.config';
import { MovePreviewController, placeMovePreview, type PreviewRect } from './move-preview.controller';
import { MovePreviewDirective } from './move-preview.directive';

/**
 * The move preview by every input the owner named (2026-10-29: "keyboard /
 * controller / touchscreen / hover on mouse"): a mouse pointing, keyboard
 * focus, the pad's d-pad walk through `DialogService.claimInput` (the same
 * seam the Colosseum HUD claims), and a finger's tap with a tap elsewhere to
 * put it away. Rendered against the English pack, so the words asserted are
 * the words shipped.
 */

const EN = JSON.parse(
    readFileSync(
        ['public/i18n', 'apps/pmd-online/public/i18n']
            .map(base => join(process.cwd(), base, 'en.json'))
            .find(existsSync)!,
        'utf8',
    ),
) as Record<string, unknown>;

@Component({
    standalone: true,
    imports: [LibGameButtonDirective, MovePreviewDirective, MovePreviewComponent],
    template: `
        <div class="layer" style="position: relative; width: 1920px; height: 1080px">
            <ul data-move-list>
                @for (move of moves(); track move) {
                    <li>
                        <button type="button" libGameBtn variant="secondary" [attr.data-move]="move" [appMovePreview]="move">{{ move }}</button>
                    </li>
                }
            </ul>
            <button type="button" libGameBtn data-testid="other">Other</button>
            <p data-testid="elsewhere">Not a control</p>
            <p data-testid="marked" data-move-preview-avoid>Keep clear</p>
            <app-move-preview />
        </div>
    `,
})
class HostComponent {
    readonly moves = signal(['Ember', 'Growl', 'Flamethrower']);
}

const PAD_DOWN = 'pmdDialogDown';

describe('MovePreview', () => {
    const padButtons = new Subject<{ action: string; type: 'down' | 'up' }>();
    let fixture: ComponentFixture<HostComponent>;
    let el: HTMLElement;

    beforeEach(async () => {
        TestBed.configureTestingModule({
            imports: [HostComponent, TranslateModule.forRoot()],
            providers: [
                {
                    provide: LibGamepadService,
                    useValue: {
                        registerAction: () => undefined,
                        unregisterAction: () => undefined,
                        buttonEvents: () => padButtons.asObservable(),
                    },
                },
                { provide: LibSoundFxService, useValue: { play: () => undefined } },
            ],
        });
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', EN);
        translate.use('en');
        fixture = TestBed.createComponent(HostComponent);
        el = fixture.nativeElement as HTMLElement;
        document.body.appendChild(el);
        fixture.detectChanges();
        await fixture.whenStable();
    });

    afterEach(() => {
        el.remove();
        TestBed.resetTestingModule();
    });

    const move = (name: string) => el.querySelector<HTMLButtonElement>(`button[data-move="${name}"]`)!;
    const card = () => el.querySelector<HTMLElement>('app-move-preview')!;
    /** The move the card shows, or null while it is hidden. */
    const shown = () => (card().hidden ? null : card().getAttribute('data-move'));
    const field = (name: string) => card().querySelector(`[data-field="${name}"] dd`)!.textContent!.trim();
    const pointer = (target: Element, type: string, pointerType: string, relatedTarget: Element | null = null) => {
        target.dispatchEvent(new PointerEvent(type, { pointerType, relatedTarget, bubbles: type !== 'pointerenter' && type !== 'pointerleave' }));
        fixture.detectChanges();
    };
    const focus = (target: HTMLElement) => {
        target.focus();
        fixture.detectChanges();
    };

    it('is hidden until asked, and is a tooltip every move button is described by', () => {
        expect(shown()).toBeNull();
        expect(card().getAttribute('role')).toBe('tooltip');
        const details = card().querySelector('app-move-details')!;
        for (const name of ['Ember', 'Growl', 'Flamethrower']) {
            expect(move(name).getAttribute('aria-describedby')).toBe(details.id);
        }
        // Hidden, but still in the DOM: the description always resolves.
        expect(document.getElementById(details.id)).toBe(details);
        expect(el.querySelector('[data-testid="other"]')!.hasAttribute('aria-describedby')).toBe(false);
    });

    describe('mouse', () => {
        it('pointing at a move shows its type, power, accuracy and effect; leaving hides it', () => {
            pointer(move('Flamethrower'), 'pointerenter', 'mouse');
            expect(shown()).toBe('Flamethrower');
            expect(field('power')).toBe('90');
            expect(field('accuracy')).toBe('100%');
            expect(card().querySelector('[data-field="type"] app-type-chip')).not.toBeNull();
            expect(field('description').length).toBeGreaterThan(0);

            pointer(move('Flamethrower'), 'pointerleave', 'mouse', el.querySelector('[data-testid="elsewhere"]'));
            expect(shown()).toBeNull();
        });

        it('the pointer may rest on the card: it stays, and goes once the pointer leaves the card', () => {
            pointer(move('Ember'), 'pointerenter', 'mouse');
            pointer(move('Ember'), 'pointerleave', 'mouse', card());
            expect(shown()).toBe('Ember');
            pointer(card(), 'pointerleave', 'mouse', el.querySelector('[data-testid="elsewhere"]'));
            expect(shown()).toBeNull();
        });

        it('pointing wins over focus, and focus is back when the pointer goes', () => {
            focus(move('Ember'));
            pointer(move('Growl'), 'pointerenter', 'mouse');
            expect(shown()).toBe('Growl');
            pointer(move('Growl'), 'pointerleave', 'mouse', null);
            expect(shown()).toBe('Ember');
        });
    });

    describe('keyboard', () => {
        it('focus shows the move (Tab and the arrows both move focus), blur hides it', () => {
            focus(move('Ember'));
            expect(shown()).toBe('Ember');
            expect(field('power')).toBe('40');
            focus(move('Growl'));
            expect(shown()).toBe('Growl');
            focus(el.querySelector<HTMLButtonElement>('[data-testid="other"]')!);
            expect(shown()).toBeNull();
        });

        it('Escape puts the card away without moving focus, and only that press', () => {
            focus(move('Ember'));
            const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
            move('Ember').dispatchEvent(escape);
            fixture.detectChanges();
            expect(shown()).toBeNull();
            expect(document.activeElement).toBe(move('Ember'));
            // The screen's own Escape (the HUD's back) does not also fire.
            expect(escape.defaultPrevented).toBe(true);
            // With the card away, the next Escape is the screen's again.
            const again = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
            move('Ember').dispatchEvent(again);
            expect(again.defaultPrevented).toBe(false);
            // The next focus brings it back.
            focus(move('Growl'));
            expect(shown()).toBe('Growl');
        });

        it('the focus ring is the lib button\'s: every move is a libGameBtn', () => {
            for (const name of ['Ember', 'Growl', 'Flamethrower']) {
                expect(move(name).classList).toContain('lib-game-btn');
            }
        });
    });

    describe('controller', () => {
        it('the d-pad walks the moves through a claimed surface, and the card follows the cursor', () => {
            // jsdom pins offsetParent to null, and the roving walk filters its
            // ring by it; restored after (a prototype patch is worker-wide).
            const descriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent');
            Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
                configurable: true,
                get(this: HTMLElement) {
                    return this.parentElement;
                },
            });
            onTestFinished(() => {
                if (descriptor) Object.defineProperty(HTMLElement.prototype, 'offsetParent', descriptor);
                else delete (HTMLElement.prototype as unknown as Record<string, unknown>)['offsetParent'];
            });
            const release = TestBed.inject(DialogService).claimInput({
                element: el.querySelector<HTMLElement>('.layer')!,
                cancel: () => undefined,
            });
            onTestFinished(release);

            focus(move('Ember'));
            expect(shown()).toBe('Ember');
            padButtons.next({ action: PAD_DOWN, type: 'down' });
            fixture.detectChanges();
            expect(document.activeElement).toBe(move('Growl'));
            expect(shown()).toBe('Growl');
            padButtons.next({ action: PAD_DOWN, type: 'down' });
            fixture.detectChanges();
            expect(shown()).toBe('Flamethrower');
            // Off the moves, onto another control: the card goes.
            padButtons.next({ action: PAD_DOWN, type: 'down' });
            fixture.detectChanges();
            expect(document.activeElement).toBe(el.querySelector('[data-testid="other"]'));
            expect(shown()).toBeNull();
        });
    });

    describe('touch', () => {
        it('a tap shows the move and it stays when the finger lifts; a tap elsewhere hides it', () => {
            const ember = move('Ember');
            pointer(ember, 'pointerenter', 'touch');
            pointer(ember, 'pointerdown', 'touch');
            pointer(ember, 'pointerup', 'touch');
            // A lifted finger leaves the button: that is not the tap ending.
            pointer(ember, 'pointerleave', 'touch', null);
            expect(shown()).toBe('Ember');
            expect(field('power')).toBe('40');

            // Tapping the card itself keeps it.
            pointer(card().querySelector('[data-field="name"]')!, 'pointerdown', 'touch');
            expect(shown()).toBe('Ember');

            pointer(el.querySelector('[data-testid="elsewhere"]')!, 'pointerdown', 'touch');
            expect(shown()).toBeNull();
        });

        it('the tap outlives the button handing focus on (the hop-in moves focus to the first target)', () => {
            const ember = move('Ember');
            focus(ember);
            pointer(ember, 'pointerup', 'touch');
            focus(el.querySelector<HTMLButtonElement>('[data-testid="other"]')!);
            expect(shown()).toBe('Ember');
            // A tap on the next move moves the card to it.
            pointer(move('Growl'), 'pointerdown', 'touch');
            pointer(move('Growl'), 'pointerup', 'touch');
            expect(shown()).toBe('Growl');
        });
    });

    describe('laid out (jsdom has no layout, so the boxes are given)', () => {
        const at = (target: Element, left: number, top: number, width: number, height: number) => {
            target.getBoundingClientRect = () => new DOMRect(left, top, width, height);
        };
        const layer = () => el.querySelector<HTMLElement>('.layer')!;

        beforeEach(() => {
            const size = { offsetWidth: [440, 1920], offsetHeight: [420, 1080], clientWidth: [440, 1920], clientHeight: [420, 1080] };
            for (const [name, [ofCard, ofLayer]] of Object.entries(size)) {
                Object.defineProperty(card(), name, { configurable: true, value: ofCard });
                Object.defineProperty(layer(), name, { configurable: true, value: ofLayer });
            }
            Object.defineProperty(card(), 'offsetParent', { configurable: true, value: layer() });
            // The overlay at two thirds, as on a 1280x720 screen.
            at(layer(), 0, 0, 1280, 720);
            at(el.querySelector('[data-move-list]')!, 40, 260, 240, 80);
            at(move('Ember'), 40, 260, 120, 40);
        });

        it('keeps clear of what the screen marked, in the overlay\'s own px', () => {
            at(el.querySelector('[data-testid="marked"]')!, 0, 400, 1280, 40);
            focus(move('Ember'));
            // Level with the move (390) it would run to 810, over the row at 600: it slides up to end there.
            expect(card().dataset['side']).toBe('right');
            expect([card().style.left, card().style.top]).toEqual(['420px', '180px']);
        });

        it('a marked area that is not drawn moves nothing', () => {
            at(el.querySelector('[data-testid="marked"]')!, 0, 0, 0, 0);
            focus(move('Ember'));
            expect([card().style.left, card().style.top]).toEqual(['420px', '390px']);
        });

        it('a card standing apart from its list waits for the pointer to cross, and goes if it does not', () => {
            vi.useFakeTimers();
            onTestFinished(() => void vi.useRealTimers());
            at(card(), 40, 0, 293, 200);
            const elsewhere = el.querySelector('[data-testid="elsewhere"]');

            pointer(move('Ember'), 'pointerenter', 'mouse');
            pointer(move('Ember'), 'pointerleave', 'mouse', elsewhere);
            expect(shown()).toBe('Ember');
            pointer(card(), 'pointerenter', 'mouse');
            vi.advanceTimersByTime(BALANCE.movePreviewCrossMs * 2);
            fixture.detectChanges();
            expect(shown()).toBe('Ember');

            pointer(card(), 'pointerleave', 'mouse', elsewhere);
            vi.advanceTimersByTime(BALANCE.movePreviewCrossMs);
            fixture.detectChanges();
            expect(shown()).toBeNull();
        });

        it('another move takes the card over at once, and the first one\'s wait does not end it', () => {
            vi.useFakeTimers();
            onTestFinished(() => void vi.useRealTimers());
            at(card(), 40, 0, 293, 200);
            pointer(move('Ember'), 'pointerenter', 'mouse');
            pointer(move('Ember'), 'pointerleave', 'mouse', move('Growl'));
            pointer(move('Growl'), 'pointerenter', 'mouse');
            vi.advanceTimersByTime(BALANCE.movePreviewCrossMs * 2);
            fixture.detectChanges();
            expect(shown()).toBe('Growl');
        });
    });

    it('a move button that goes away takes its card with it', () => {
        focus(move('Growl'));
        expect(shown()).toBe('Growl');
        fixture.componentInstance.moves.set(['Ember']);
        fixture.detectChanges();
        expect(shown()).toBeNull();
        expect(TestBed.inject(MovePreviewController).active()).toBeNull();
    });
});

describe('placeMovePreview', () => {
    const rect = (left: number, top: number, width: number, height: number): PreviewRect => ({ left, top, width, height });
    const bounds = { width: 1920, height: 1080 };
    const size = { width: 440, height: 200 };

    it('stands right of the move list, level with the move, covering none of the moves', () => {
        const list = rect(400, 300, 480, 80);
        const anchor = rect(640, 340, 240, 40);
        expect(placeMovePreview(anchor, list, size, bounds)).toEqual({ side: 'right', left: 880, top: 340 });
    });

    it('goes left of a list at the right edge (the scouting report in the side column)', () => {
        const list = rect(1300, 500, 600, 60);
        const anchor = rect(1300, 500, 120, 30);
        expect(placeMovePreview(anchor, list, size, bounds)).toEqual({ side: 'left', left: 860, top: 500 });
    });

    it('stays inside the screen: a move near the bottom lifts the card', () => {
        const list = rect(100, 1000, 300, 60);
        const anchor = rect(100, 1030, 140, 30);
        expect(placeMovePreview(anchor, list, size, bounds)).toEqual({ side: 'right', left: 400, top: 880 });
    });

    it('takes the sides in the order asked (the hop-in: above, clear of its targets)', () => {
        const list = rect(40, 800, 600, 100);
        const anchor = rect(340, 800, 300, 50);
        expect(placeMovePreview(anchor, list, size, bounds, ['above', 'left', 'right', 'below'])).toEqual({
            side: 'above',
            left: 340,
            top: 600,
        });
    });

    it('with no side that fits whole, the roomiest, clamped into the screen', () => {
        const small = { width: 600, height: 400 };
        const list = rect(100, 50, 400, 300);
        const anchor = rect(100, 50, 200, 40);
        const p = placeMovePreview(anchor, list, size, small);
        // Below has 50px of the 200 it needs, more than either side's 100 of 440.
        expect(p).toEqual({ side: 'below', left: 100, top: 200 });
    });

    describe('with areas to keep clear', () => {
        /** The Colosseum's own boxes, measured at 1920x1080 (2026-12-24). */
        const card = { width: 440, height: 427 };
        const topBar = rect(16, 16, 1888, 52);
        const overlaps = (p: { left: number; top: number }, s: typeof card, area: PreviewRect) =>
            p.left < area.left + area.width && area.left < p.left + s.width && p.top < area.top + area.height && area.top < p.top + s.height;

        it('an area the card does not reach changes nothing', () => {
            const list = rect(400, 300, 480, 80);
            const anchor = rect(640, 340, 240, 40);
            const plain = placeMovePreview(anchor, list, size, bounds);
            expect(placeMovePreview(anchor, list, size, bounds, undefined, [rect(0, 900, 1920, 60)])).toEqual(plain);
        });

        it('the picker: beside the last starter\'s moves, lifted to end at the Confirm row', () => {
            const foot = rect(106, 609, 1708, 59);
            const list = rect(904, 396, 386, 103);
            const anchor = rect(1099, 449, 191, 50);
            const before = placeMovePreview(anchor, list, card, bounds);
            expect(overlaps(before, card, foot)).toBe(true);
            expect(placeMovePreview(anchor, list, card, bounds, undefined, [topBar, foot])).toEqual({ side: 'right', left: 1290, top: 182 });
        });

        it('the control panel: still above, past the keys and the title, and off the top bar', () => {
            const areas = [
                topBar,
                rect(40, 603, 1402, 45),
                rect(40, 665, 1840, 39),
                rect(761, 712, 613, 206),
                rect(1390, 712, 490, 206),
                rect(1460, 594, 420, 63),
            ];
            const list = rect(40, 712, 705, 206);
            const anchor = rect(42, 714, 346, 97);
            expect(placeMovePreview(anchor, list, card, bounds, ['above', 'left', 'right', 'below'], areas)).toEqual({
                side: 'above',
                left: 42,
                top: 176,
            });
        });

        it('takes the next side when the first cannot get clear', () => {
            // A column down the right, from the list to the edge.
            const column = rect(880, 0, 1040, 1080);
            const list = rect(480, 300, 400, 80);
            expect(placeMovePreview(list, list, size, bounds, undefined, [column])).toEqual({ side: 'left', left: 40, top: 300 });
        });

        it('slides only as far as it is still beside the move, else steps further out', () => {
            // Clear above the area would leave the card 100px over the move.
            const area = rect(900, 200, 60, 400);
            const list = rect(400, 300, 480, 80);
            expect(placeMovePreview(list, list, size, bounds, ['right'], [area])).toEqual({ side: 'right', left: 960, top: 300 });
        });

        it('with no spot clear, the one that covers least', () => {
            // Both sides are covered from top to bottom, the left by a narrower strip.
            const small = { width: 1400, height: 400 };
            const list = rect(450, 100, 500, 80);
            const areas = [rect(950, 0, 450, 400), rect(200, 0, 100, 400)];
            const tall = { width: 440, height: 390 };
            expect(placeMovePreview(list, list, tall, small, undefined, areas)).toMatchObject({ side: 'left' });
        });

        it('a phone held sideways: with no room for all, the title row goes under, never the top bar or the keys', () => {
            const phone = { width: 1948, height: 900 };
            const keys = rect(40, 496, 1868, 40);
            // The title row, the keys, then the targets, the aim and the actions.
            const areas = [
                { ...topBar, width: 1916 },
                rect(40, 429, 1430, 44),
                keys,
                rect(772, 544, 622, 194),
                rect(1410, 544, 498, 194),
                rect(1488, 414, 420, 74),
            ];
            const list = rect(40, 544, 716, 194);
            const p = placeMovePreview(rect(42, 546, 350, 90), list, card, phone, ['above', 'left', 'right', 'below'], areas);
            expect(p).toEqual({ side: 'above', left: 42, top: 69 });
        });
    });
});
