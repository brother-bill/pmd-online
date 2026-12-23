import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { logText } from '../../../../../testing/log-text';
import { DungeonMoveWheelComponent } from './dungeon-move-wheel.component';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import type { MoveSlotSnapshot } from '../../lib/turn-system';
import { DungeonActionService } from '../../services/dungeon-action.service';
import { MoveRestoreRequestService } from '../../services/move-restore/move-restore-request.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { PageOwnerService } from '../../../../core/services/input/page-owner.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { padGlyph } from '../../../../core/services/input/pad-glyphs';
import { LibGamepadButton } from '@singularity/ngx-ui';

/**
 * What a screen reader hears on the quick move wheel.
 *
 * Each spoke's aria-label REPLACES its content, and it used to be the move
 * name alone — so the PP left, a Seal Trap's "(sealed)" and the friendly-fire
 * warning, all drawn on the card, never reached assistive tech, and a sealed
 * move sounded exactly like a ready one (WCAG 2.5.3 label in name, 1.3.1).
 * Translated through the real en pack, so the sentence is what is checked.
 */

/** The phone bar's "More" card asks through this counter (doc 69 §7, H10). */
const wheelRequests = signal(0);
/** The store's one wheel flag, which the item wheel holds too (#6105). */
const wheelFlag = signal(false);
/** The device the prompts are written for. */
const device = signal<'keyboard' | 'gamepad' | 'touch'>('keyboard');
/** What the wheel registered with the pad, by action. */
const registered = new Map<string, { gamepad: { buttons: number[] } }>();

function render(slots: MoveSlotSnapshot[]) {
    TestBed.resetTestingModule();
    wheelFlag.set(false);
    device.set('keyboard');
    registered.clear();
    const buttons = new Subject<{ action: string; type: 'down' | 'up' }>();
    const submitAction = vi.fn();
    TestBed.configureTestingModule({
        imports: [DungeonMoveWheelComponent],
        providers: [
            { provide: DungeonTurnStore, useValue: {
                playerEntity: signal({ id: 'player', moveSlots: slots }),
                dungeonActive: () => true,
                isPlayerTurn: () => true,
                groundMenuOpen: () => false,
                hudFocusActive: () => false,
                moveWheelRequests: wheelRequests,
                moveWheelOpen: wheelFlag,
                setMoveWheelOpen: (open: boolean) => wheelFlag.set(open),
            } },
            { provide: DungeonActionService, useValue: { submitAction } },
            { provide: SceneService, useValue: { getCurrentScene: () => null } },
            { provide: DialogService, useValue: { hasOpenDialogs: () => false } },
            // No pager holds focus: LT is the wheel's (doc 86 §6 row 5 is
            // dungeon-item-wheel.component.spec.ts's, with both wheels).
            { provide: PageOwnerService, useValue: { active: () => null } },
            { provide: InputDeviceService, useValue: {
                isTouch: signal(false),
                choose: (keyboard: string, gamepad: string, touch = '') =>
                    device() === 'touch' ? touch : device() === 'gamepad' ? gamepad : keyboard,
                padGlyph: (button: number) => padGlyph(button, 'xbox'),
            } },
            { provide: TranslationService, useValue: {
                instant: (key: string, params?: Record<string, string | number>) => logText(key, params),
            } },
            { provide: LibGamepadService, useValue: {
                registerAction: (action: string, binding: { gamepad: { buttons: number[] } }) =>
                    registered.set(action, binding),
                unregisterAction: vi.fn(),
                buttonEvents: () => buttons, analog: () => new Subject(),
            } },
        ],
    });
    const fixture = TestBed.createComponent(DungeonMoveWheelComponent);
    fixture.detectChanges();
    // Q held = the wheel fans out.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'q', bubbles: true }));
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const spoke = (dir: 'up' | 'right' | 'down' | 'left') =>
        host.querySelector<HTMLButtonElement>(`.spoke.${dir}`)!;
    const name = (dir: 'up' | 'right' | 'down' | 'left') => spoke(dir).getAttribute('aria-label') ?? '';
    const visible = (dir: 'up' | 'right' | 'down' | 'left', part: string) =>
        spoke(dir).querySelector(part)?.textContent?.trim() ?? '';
    const close = () => {
        document.dispatchEvent(new KeyboardEvent('keyup', { key: 'q', bubbles: true }));
        fixture.destroy();
    };
    const pad = (action: string, type: 'down' | 'up') => {
        buttons.next({ action, type });
        fixture.detectChanges();
    };
    const key = (type: 'keydown' | 'keyup', k: string) => {
        document.dispatchEvent(new KeyboardEvent(type, { key: k, bubbles: true, cancelable: true }));
        fixture.detectChanges();
    };
    const shown = () => host.querySelectorAll('.spoke').length > 0;
    const requests = TestBed.inject(MoveRestoreRequestService);
    return { host, name, visible, close, fixture, pad, key, shown, spoke, requests, submitAction };
}

describe('the move wheel names each spoke with everything its card shows', () => {
    it('says the PP left, not just the move', () => {
        const view = render([{ name: 'Tackle', currentPp: 12, maxPp: 35 }]);
        expect(view.name('up')).toBe('Tackle, 12 of 35 PP');
        view.close();
    });

    it('says a sealed move is sealed, starting from the label drawn on the card', () => {
        const view = render([
            { name: 'Tackle', currentPp: 12, maxPp: 35 },
            { name: 'Ember', currentPp: 25, maxPp: 25, sealed: true },
        ]);
        expect(view.visible('right', '.move')).toBe('Ember (sealed)');
        expect(view.name('right')).toBe('Ember (sealed), 25 of 25 PP');
        // Label in name: the visible text is where the accessible name starts.
        expect(view.name('right').startsWith(view.visible('right', '.move'))).toBe(true);
        expect(view.name('up')).not.toMatch(/sealed/i);
        view.close();
    });

    it('carries the friendly-fire warning of a room-wide move', () => {
        const view = render([
            { name: 'Surf', currentPp: 0, maxPp: 15, hitsAllies: true, alliesInBlast: 1 },
        ]);
        expect(view.visible('up', '.ally-warn')).toBe('Hits allies');
        expect(view.name('up')).toBe('Surf, 0 of 15 PP, press to restore, Hits allies');
        view.close();
    });

    it('names the wheel and its empty slots in the player’s language', () => {
        const view = render([{ name: 'Tackle', currentPp: 12, maxPp: 35 }]);
        expect(view.host.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe(
            'Quick move wheel',
        );
        expect(view.name('down')).toBe('Empty move slot');
        expect(view.host.querySelector('.hint')?.textContent?.trim()).toBe('Q · pick a move');
        view.close();
    });
});

describe('each spoke shows its move’s rank (doc 87 §7; player request 2026-12-18)', () => {
    it('draws the chip and bar, compact, beside the PP, and says the rank in the spoke’s name', () => {
        const view = render([{ name: 'Tackle', currentPp: 12, maxPp: 35, rankPoints: 32 }]);
        const meter = view.spoke('up').querySelector('.facts app-move-rank-meter')!;
        expect(meter).not.toBeNull();
        expect(meter.classList).toContain('compact');
        expect(meter.querySelector('.chip')?.textContent?.trim()).toBe('R2');
        expect(view.visible('up', '.pp')).toBe('12/35');
        expect(view.name('up')).toBe('Tackle, 12 of 35 PP, Rank 2 of 5, 32 of 50 points');
        view.close();
    });

    it('shows no rank without the team’s points, nor on a move that does not rank', () => {
        const view = render([
            { name: 'Tackle', currentPp: 12, maxPp: 35 },
            { name: 'Growl', currentPp: 40, maxPp: 40, rankPoints: 40 },
        ]);
        for (const dir of ['up', 'right'] as const) {
            expect(view.spoke(dir).querySelector('app-move-rank-meter')).toBeNull();
            expect(view.name(dir)).not.toContain('Rank');
        }
        view.close();
    });
});

describe('the wheel opened from the phone bar’s More card (doc 69 §7, H10)', () => {
    it('opens latched: releasing Q does not close it, a spoke or Escape does', () => {
        const { host, fixture, close } = render([{ name: 'Tackle', currentPp: 10, maxPp: 10 }]);
        const shown = () => host.querySelectorAll('.spoke').length > 0;
        document.dispatchEvent(new KeyboardEvent('keyup', { key: 'q', bubbles: true }));
        fixture.detectChanges();
        expect(shown()).toBe(false);

        wheelRequests.update(n => n + 1);
        TestBed.tick();
        fixture.detectChanges();
        expect(shown()).toBe(true);
        document.dispatchEvent(new KeyboardEvent('keyup', { key: 'q', bubbles: true }));
        fixture.detectChanges();
        expect(shown()).toBe(true);

        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        fixture.detectChanges();
        expect(shown()).toBe(false);
        close();
    });
});

describe('the move wheel holds LT only, beside the item wheel on RT (#6105)', () => {
    const shown = (host: HTMLElement) => host.querySelectorAll('.spoke').length > 0;

    it('is held open by LT alone: RT is the quick item wheel', () => {
        const view = render([{ name: 'Tackle', currentPp: 10, maxPp: 10 }]);
        expect(registered.get('moveWheelHold')?.gamepad.buttons).toEqual([LibGamepadButton.LT]);
        view.close();
    });

    it('teaches both wheels on the pad: "LT · moves (RT · items)"', () => {
        const view = render([{ name: 'Tackle', currentPp: 10, maxPp: 10 }]);
        device.set('gamepad');
        view.fixture.componentRef.changeDetectorRef.markForCheck();
        view.fixture.detectChanges();
        expect(view.host.querySelector('.hint')?.textContent?.trim()).toBe('LT · moves (RT · items)');
        view.close();
    });

    it('never opens while the item wheel holds the flag, and an LT release never clears that flag', () => {
        const view = render([{ name: 'Tackle', currentPp: 10, maxPp: 10 }]);
        // Let go of the Q render() held, then hand the flag to the item wheel.
        document.dispatchEvent(new KeyboardEvent('keyup', { key: 'q', bubbles: true }));
        view.fixture.detectChanges();
        expect(wheelFlag()).toBe(false);
        wheelFlag.set(true);

        view.pad('moveWheelHold', 'down');
        expect(shown(view.host)).toBe(false);
        view.pad('moveWheelHold', 'up');
        expect(wheelFlag(), 'the item wheel still holds it').toBe(true);

        // Once the item wheel lets go, LT opens it again, and its own release clears it.
        wheelFlag.set(false);
        view.pad('moveWheelHold', 'down');
        expect(shown(view.host)).toBe(true);
        expect(wheelFlag()).toBe(true);
        view.pad('moveWheelHold', 'up');
        expect(shown(view.host)).toBe(false);
        expect(wheelFlag()).toBe(false);
        view.close();
    });
});

describe('a spoke out of PP asks for its restore page (#6373 part 2)', () => {
    const DRY = { name: 'Ember', currentPp: 0, maxPp: 25 };
    const READY = { name: 'Tackle', currentPp: 12, maxPp: 35 };

    it('says "press to restore" in the spoke’s name, and only on a dry one', () => {
        const view = render([READY, DRY]);
        expect(view.name('right')).toBe('Ember, 0 of 25 PP, press to restore');
        expect(view.name('up')).not.toMatch(/restore/);
        view.close();
    });

    it('hides the wheel and records the move, holding input until Q is released', () => {
        const view = render([READY, DRY]);
        view.requests.take();
        view.key('keydown', 'ArrowRight');
        expect(view.shown()).toBe(false);
        expect(view.requests.requested()).toBe('Ember');
        expect(view.submitAction).not.toHaveBeenCalled();
        // Capture holds until the hold lets go, as after a cast: the overlay
        // waits on this flag before it opens the page.
        expect(wheelFlag()).toBe(true);
        // One pick per hold: a second press while Q is still down does nothing.
        view.key('keydown', 'ArrowUp');
        expect(view.submitAction).not.toHaveBeenCalled();
        view.key('keyup', 'q');
        expect(wheelFlag()).toBe(false);
        expect(view.requests.requested()).toBe('Ember');
        view.close();
    });

    it('the pad: the spoke’s face button while LT is held, then the release', () => {
        const view = render([READY, DRY]);
        view.key('keyup', 'q');
        view.requests.take();
        view.pad('moveWheelHold', 'down');
        expect(view.shown()).toBe(true);
        view.pad('moveWheelRight', 'down');
        expect(view.shown()).toBe(false);
        expect(view.requests.requested()).toBe('Ember');
        expect(wheelFlag()).toBe(true);
        view.pad('moveWheelHold', 'up');
        expect(wheelFlag()).toBe(false);
        view.close();
    });

    it('a sealed or locked spoke out of PP still refuses, and the wheel stays up', () => {
        const view = render([
            { ...DRY, sealed: true },
            { name: 'Growl', currentPp: 0, maxPp: 40, lockedBy: 'taunt' as const },
        ]);
        view.requests.take();
        view.key('keydown', 'ArrowUp');
        view.key('keydown', 'ArrowRight');
        expect(view.shown()).toBe(true);
        expect(view.requests.requested()).toBeNull();
        view.close();
    });

    it('a wheel closed with no pick asks for nothing', () => {
        const view = render([READY, DRY]);
        view.requests.take();
        view.key('keyup', 'q');
        expect(wheelFlag()).toBe(false);
        expect(view.requests.requested()).toBeNull();
        view.close();
    });

    it('latched (a tap, or opened from More), a dry spoke closes the wheel and lets input go at once', () => {
        const view = render([READY, DRY]);
        view.key('keyup', 'q');
        view.requests.take();
        wheelRequests.update(n => n + 1);
        TestBed.tick();
        view.fixture.detectChanges();
        expect(view.shown()).toBe(true);
        view.spoke('right').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
        view.fixture.detectChanges();
        expect(view.shown()).toBe(false);
        expect(wheelFlag()).toBe(false);
        expect(view.requests.requested()).toBe('Ember');
        view.close();
    });
});
