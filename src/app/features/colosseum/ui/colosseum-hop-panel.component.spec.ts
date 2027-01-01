import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { enTranslation } from '../../../../testing/fakes/translation';
import { ColosseumHudStore, type ColosseumHopPrompt } from '../services/colosseum-hud.store';
import { InputDeviceService, type PadFamily } from '../../../core/services/input/input-device.service';
import { MovePreviewController } from '../../../shared/components/move-details/move-preview.controller';
import { ColosseumHopPanelComponent } from './colosseum-hop-panel.component';

/**
 * The hop-in's prompt names the input the player last used (owner
 * 2026-10-26): the real keys on a keyboard, the real buttons on a pad, what
 * to tap on a touch screen. Read in English, as the player sees it.
 */

type Device = 'keyboard' | 'gamepad' | 'touch';

const PILOT = { id: 'r0', species: 'Machop', label: 'Machop #1', hp: 60, maxHp: 67 };
const TWIN = { id: 'r1', species: 'Machop', label: 'Machop #2', hp: 41, maxHp: 67 };
const PICK: ColosseumHopPrompt = { phase: 'pick', turn: 2, fighters: [{ ...PILOT, n: 1 }, { ...TWIN, n: 2 }], current: null };
const ORDER: ColosseumHopPrompt = {
    phase: 'order',
    turn: 2,
    pilot: PILOT,
    facing: 'right',
    canSwitch: true,
    moves: [
        {
            move: 'Karate Chop',
            usable: true,
            pp: 1,
            self: false,
            targets: [{ id: 'b0', n: 1, species: 'Onix', label: 'Onix', hp: 30, maxHp: 40, reach: 'hit', distance: 1, face: 'right' }],
        },
    ],
};

function mount(device: Device, prompt: ColosseumHopPrompt, family: PadFamily = 'xbox'): HTMLElement {
    const current = signal<Device>(device);
    TestBed.configureTestingModule({
        imports: [ColosseumHopPanelComponent],
        providers: [
            { provide: TranslationService, useValue: enTranslation() },
            { provide: InputDeviceService, useValue: { device: current.asReadonly(), padFamily: signal(family).asReadonly() } },
        ],
    });
    TestBed.inject(ColosseumHudStore).setHop(prompt);
    const fixture = TestBed.createComponent(ColosseumHopPanelComponent);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
}

const keysOf = (el: HTMLElement) => el.querySelector('[data-testid=colosseum-hop-keys]')?.textContent?.trim() ?? '';

describe('ColosseumHopPanelComponent — the prompt names the input in use', () => {
    afterEach(() => TestBed.inject(ColosseumHudStore).setHop(null));

    it('a pad: the D-pad, A, B, the face button (Y) and the control button', () => {
        const pick = keysOf(mount('gamepad', PICK));
        expect(pick).toContain('D-pad');
        expect(pick).toMatch(/A button/);
        expect(pick).toMatch(/B button/);
        expect(pick).not.toMatch(/Enter|Esc|Arrow/);
        TestBed.resetTestingModule();
        const order = keysOf(mount('gamepad', ORDER));
        expect(order).toMatch(/Y button/);
        expect(order).toMatch(/RB|Right bumper|R1/i);
        expect(order).toMatch(/hand back to the AI/);
    });

    it('a PlayStation pad: Cross, Circle, Triangle and R1, never the Xbox letters', () => {
        const pick = keysOf(mount('gamepad', PICK, 'playstation'));
        expect(pick).toMatch(/Cross button/);
        expect(pick).toMatch(/Circle button/);
        expect(pick).not.toMatch(/\b[AB] button/);
        TestBed.resetTestingModule();
        const order = keysOf(mount('gamepad', ORDER, 'playstation'));
        expect(order).toMatch(/Triangle button/);
        expect(order).toMatch(/R1 button/);
    });

    it('a Nintendo pad: the bottom button is B and the right one A, as printed', () => {
        const pick = keysOf(mount('gamepad', PICK, 'nintendo'));
        // Confirm is index 0 (the bottom button), Back index 1 (the right one).
        expect(pick.indexOf('B button')).toBeLessThan(pick.indexOf('A button'));
        TestBed.resetTestingModule();
        const order = keysOf(mount('gamepad', ORDER, 'nintendo'));
        expect(order).toMatch(/hold X button/); // the face-in-place button, index 3
        expect(order).toMatch(/\bR button/);
    });

    it('a keyboard: the arrow keys, Enter, Escape, Z to turn and H to hand back', () => {
        const pick = keysOf(mount('keyboard', PICK));
        expect(pick).toMatch(/Arrow keys/);
        expect(pick).toMatch(/Enter/);
        expect(pick).not.toMatch(/button/);
        TestBed.resetTestingModule();
        const order = keysOf(mount('keyboard', ORDER));
        expect(order).toMatch(/hold Z/);
        expect(order).toMatch(/\bH\b/);
        expect(order).toMatch(/Esc/);
    });

    it('touch: what to tap, no keys', () => {
        expect(keysOf(mount('touch', ORDER))).toBe('Tap a move, then a target, or turn and use it facing that way.');
        TestBed.resetTestingModule();
        expect(keysOf(mount('touch', PICK))).toMatch(/^Tap a fighter/);
    });
});

describe('ColosseumHopPanelComponent — the panel', () => {
    afterEach(() => TestBed.inject(ColosseumHudStore).setHop(null));

    it('numbers each fighter as the field does, so two of a kind are told apart', () => {
        const el = mount('keyboard', PICK);
        const cards = [...el.querySelectorAll('[data-testid^=colosseum-hop-fighter-]')].map(c => [
            c.querySelector('.num')?.textContent?.trim(),
            c.querySelector('.name')?.textContent?.trim(),
        ]);
        expect(cards).toEqual([
            ['1', 'Machop #1'],
            ['2', 'Machop #2'],
        ]);
        // No bell and no count of hop-ins: control is always there to take.
        expect(el.querySelector('#colosseum-hop-title')?.textContent?.trim()).toBe('Take control of a fighter in your army.');
        expect(el.querySelector('.lede')?.textContent?.trim()).toBe('Before turn 2. The bout waits on each of its turns for your order.');
        // Not under control yet: back keeps watching, nothing to hand back.
        expect(el.querySelector('[data-testid=colosseum-hop-release]')).toBeNull();
    });

    it('on a switch, marks the fighter under control and offers to hand back', () => {
        const el = mount('keyboard', { ...PICK, current: 'r0' } as ColosseumHopPrompt);
        expect(el.querySelector('[data-testid=colosseum-hop-fighter-0]')?.getAttribute('aria-current')).toBe('true');
        expect(el.querySelector('[data-testid=colosseum-hop-release]')).not.toBeNull();
    });

    it('tells the card whose move it is, for the type its form gives the move', () => {
        const el = mount('keyboard', ORDER);
        document.body.appendChild(el);
        onTestFinished(() => el.remove());
        el.querySelector<HTMLButtonElement>('[data-testid=colosseum-hop-move-0]')!.focus();
        expect(TestBed.inject(MovePreviewController).user()).toMatchObject({ species: 'Machop' });
    });

    it('each move on an order shows what it does by focus or pointer, in the card above the panel', () => {
        const el = mount('keyboard', ORDER);
        document.body.appendChild(el);
        onTestFinished(() => el.remove());
        const preview = TestBed.inject(MovePreviewController);
        const move = el.querySelector<HTMLButtonElement>('[data-testid=colosseum-hop-move-0]')!;
        expect(move.getAttribute('aria-describedby')).toBe(preview.id);
        expect(move.closest('[data-move-list]')).not.toBeNull();
        move.focus();
        expect(preview.move()).toBe('Karate Chop');
        // Above the panel, so the card never covers the targets column.
        expect(preview.active()!.sides()[0]).toBe('above');
        // And past the title and the keys line, which are between it and the
        // moves, without stepping onto the rest of the panel instead.
        for (const kept of ['#colosseum-hop-title', '[data-testid=colosseum-hop-keys]', '.targets', '.aim', '[data-testid=colosseum-hop-release]']) {
            expect(el.querySelector(kept)!.closest('[data-move-preview-avoid]'), kept).not.toBeNull();
        }
        expect(move.closest('[data-move-preview-avoid]')).toBeNull();
        move.blur();
        expect(preview.move()).toBeNull();
        move.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
        expect(preview.move()).toBe('Karate Chop');
    });

    it('offers wait, switch and hand back on an order, the facing, and the aimed use of the move', () => {
        const el = mount('keyboard', ORDER);
        expect(el.querySelector('[data-testid=colosseum-hop-wait]')).not.toBeNull();
        expect(el.querySelector('[data-testid=colosseum-hop-switch]')).not.toBeNull();
        expect(el.querySelector('[data-testid=colosseum-hop-release]')).not.toBeNull();
        expect(el.querySelector('[data-testid=colosseum-hop-facing]')?.textContent?.trim()).toBe('→');
        expect(el.querySelector('[data-testid=colosseum-hop-aim]')?.textContent).toMatch(/Karate Chop facing →/);
    });

    describe('the target list with a full side standing', () => {
        const FOES = ['Suicune', 'Celebi', 'Aerodactyl', 'Masquerain', 'Fletchinder #1', 'Fletchinder #2'];
        const targets = FOES.map((label, i) => ({
            id: `b${i}`, n: i + 1, species: label, label, hp: 30, maxHp: 40, reach: 'step' as const, distance: 2, face: 'right' as const,
        }));
        const move = { usable: true, pp: 1, self: false, targets };
        const full = { ...ORDER, moves: [{ ...move, move: 'Karate Chop' }, { ...move, move: 'Low Kick' }] } as ColosseumHopPrompt;

        function open(): { el: HTMLElement; list: HTMLElement } {
            const el = mount('keyboard', full);
            document.body.appendChild(el);
            onTestFinished(() => el.remove());
            return { el, list: el.querySelector<HTMLElement>('.target-list')! };
        }

        // Finding 9 (owner 2026-12-22): five foes squashed the rows to 31px,
        // their borders through the names. jsdom has no layout, so this holds
        // the rule that decides it; the declared styles do cascade.
        it('scrolls rather than squeezing a row or the title over it', () => {
            const { el, list } = open();
            const rows = [...list.querySelectorAll<HTMLElement>('.target')];
            expect(rows.map(row => row.querySelector('.name')?.textContent)).toEqual(FOES);
            for (const row of [...rows, el.querySelector<HTMLElement>('.targets .col-title')!]) {
                expect(getComputedStyle(row).flexShrink).toBe('0');
            }
            expect(getComputedStyle(list).overflowY).toBe('auto');
            // The game's scrollbar, drawn on a touch screen too.
            expect(list.parentElement?.tagName).toBe('APP-PMD-SCROLL-SHELL');
        });

        it('a move picked while the list is scrolled down shows the first target it focuses', () => {
            const { el, list } = open();
            list.scrollTop = 120;
            el.querySelector<HTMLButtonElement>('[data-testid=colosseum-hop-move-1]')!.click();
            TestBed.tick();
            expect(document.activeElement?.getAttribute('data-testid')).toBe('colosseum-hop-target-0');
            expect(list.scrollTop).toBe(0);
        });
    });
});
