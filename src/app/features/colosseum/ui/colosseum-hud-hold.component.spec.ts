import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { enTranslation } from '../../../../testing/fakes/translation';
import { ColosseumHudStore, type ColosseumHudActions, type ColosseumWatch } from '../services/colosseum-hud.store';
import { ColosseumRunService } from '../services/colosseum-run.service';
import { InputDeviceService } from '../../../core/services/input/input-device.service';
import { ColosseumHudComponent } from './colosseum-hud.component';

/**
 * The hold on the winners from the HUD (owner 2026-12-22): any key, pad
 * button or tap skips it and does nothing else, and a key held through it
 * does not press the result's Continue.
 */

const SIDE = { standing: 1, total: 1, hp: 20, maxHp: 20 };
const WATCH: ColosseumWatch = { title: 'Bout 1', turn: 4, turnLimit: 40, backed: 'red', red: SIDE, blue: { ...SIDE, standing: 0, hp: 0 }, speed: 3, exhibition: false };

function mount() {
    TestBed.configureTestingModule({
        // ngx-translate for the move preview card the HUD always mounts.
        imports: [ColosseumHudComponent, TranslateModule.forRoot()],
        providers: [
            { provide: TranslationService, useValue: enTranslation() },
            { provide: InputDeviceService, useValue: { device: signal('keyboard').asReadonly() } },
            {
                provide: ColosseumRunService,
                useValue: { receipt: signal(null), money: signal(500), nextMatchup: () => null, phase: () => null, book: () => 'open', refusal: () => null },
            },
        ],
    });
    const store = TestBed.inject(ColosseumHudStore);
    const asked: string[] = [];
    store.bind({
        skipHold: () => asked.push('skip'),
        setPaused: () => asked.push('pause'),
        continueAfterSettle: () => asked.push('continue'),
    } as Partial<ColosseumHudActions> as ColosseumHudActions);
    store.setStage('watching');
    store.setWatch(WATCH);
    const fixture = TestBed.createComponent(ColosseumHudComponent);
    const root = fixture.nativeElement as HTMLElement;
    document.body.appendChild(root);
    store.setHolding(true);
    fixture.detectChanges();
    return {
        fixture, store, asked,
        at: (id: string) => root.querySelector<HTMLElement>(`[data-testid=${id}]`)!,
        /** What the scene does once the hold is over. */
        showResult: () => {
            store.setHolding(false);
            store.setSettled({ bout: 0, winner: 'red', outcome: 'win', prize: 50 } as never);
            store.setStage('settled');
            fixture.detectChanges();
        },
    };
}

function key(k: string, init: KeyboardEventInit = {}, target: EventTarget = document.body): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    return event;
}

describe('ColosseumHudComponent: the hold on the winners', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        document.body.innerHTML = '';
    });

    it('any key skips it, the HUD\'s own hotkeys included, and does nothing else', () => {
        const { store, asked } = mount();
        for (const k of ['Enter', ' ', 'Escape', 'p', 'l', 'ArrowDown', 'z']) expect(key(k).defaultPrevented).toBe(true);
        expect(asked).toEqual(Array(7).fill('skip'));
        expect(store.panel()).toBeNull();
    });

    it('a held key, a lone modifier and the browser\'s own keys are not presses', () => {
        const { asked } = mount();
        // Held from before the hold: kept from the focused button, but no skip.
        expect(key('Enter', { repeat: true }).defaultPrevented).toBe(true);
        expect(key('Shift').defaultPrevented).toBe(false);
        expect(key('F5').defaultPrevented).toBe(false);
        expect(key('r', { ctrlKey: true }).defaultPrevented).toBe(false);
        expect(asked).toEqual([]);
    });

    it('a pad button skips it and does nothing else', () => {
        const { store, asked } = mount();
        const pad = TestBed.inject(LibGamepadService);
        for (const button of [LibGamepadButton.A, LibGamepadButton.B, LibGamepadButton.X, LibGamepadButton.START]) {
            pad.setVirtualButton(button, true);
            pad.setVirtualButton(button, false);
        }
        expect(asked).toEqual(Array(4).fill('skip'));
        expect(store.panel()).toBeNull();
    });

    it('a tap skips it, and its click presses nothing, not even what has appeared under it', () => {
        const { asked, at, showResult } = mount();
        const tap = (target: HTMLElement) => target.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
        const click = (target: HTMLElement) => target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
        tap(at('colosseum-log-toggle'));
        expect(asked).toEqual(['skip']);
        showResult();
        click(at('colosseum-continue'));
        expect(asked).toEqual(['skip']);
        // The next one is the player's answer.
        tap(at('colosseum-continue'));
        click(at('colosseum-continue'));
        expect(asked).toEqual(['skip', 'continue']);
    });

    it('a key held through it does not press Continue; the next press does', () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        try {
            const { asked, at, showResult } = mount();
            key('Enter');
            showResult();
            const button = at('colosseum-continue');
            expect(document.activeElement).toBe(button);
            vi.setSystemTime(Date.now() + 5000);
            // `defaultPrevented` is the browser's click on Enter called off.
            expect(key('Enter', { repeat: true }, button).defaultPrevented).toBe(true);
            expect(key('Enter', {}, button).defaultPrevented).toBe(false);
            expect(asked).toEqual(['skip']);
        } finally {
            vi.useRealTimers();
        }
    });

    it('hears nothing once it is over', () => {
        const { asked, showResult } = mount();
        showResult();
        key('z');
        expect(asked).toEqual([]);
    });
});
