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
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system/dungeon-turn.store';
import type { MoveSlotSnapshot } from '../../../lib/dungeon/turn-system';
import { DungeonActionService } from '../../../../core/services/dungeon-action/dungeon-action.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';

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

function render(slots: MoveSlotSnapshot[]) {
    TestBed.resetTestingModule();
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
                setMoveWheelOpen: vi.fn(),
            } },
            { provide: DungeonActionService, useValue: { submitAction: vi.fn() } },
            { provide: SceneService, useValue: { getCurrentScene: () => null } },
            { provide: DialogService, useValue: { hasOpenDialogs: () => false } },
            { provide: InputDeviceService, useValue: {
                isTouch: signal(false),
                choose: (keyboard: string) => keyboard,
            } },
            { provide: TranslationService, useValue: {
                instant: (key: string, params?: Record<string, string | number>) => logText(key, params),
            } },
            { provide: LibGamepadService, useValue: {
                registerAction: vi.fn(), unregisterAction: vi.fn(),
                buttonEvents: () => new Subject(), analog: () => new Subject(),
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
    return { host, name, visible, close, fixture };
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
        expect(view.name('up')).toBe('Surf, 0 of 15 PP, Hits allies');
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
