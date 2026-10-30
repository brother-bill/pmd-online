import { Component, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { LibGameButtonDirective, LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Subject } from 'rxjs';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { MovePreviewComponent } from './move-preview.component';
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
});
