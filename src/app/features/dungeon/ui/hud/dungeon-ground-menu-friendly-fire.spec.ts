import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject, of } from 'rxjs';
import { LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { enTranslation } from '../../../../../testing/fakes/translation';
import { DungeonGroundMenuComponent } from './dungeon-ground-menu.component';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import { DungeonActionService } from '../../services/dungeon-action.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DungeonRunService } from '../../services/dungeon-run.service';
import { fakeGamepadService } from '../../../../../testing/fake-gamepad';

/**
 * Friendly-fire warnings in the ground menu (doc 07 §3.5; was
 * `e2e/tests/friendly-fire.spec.ts`, second half). Room-wide `target: 'all'`
 * moves hit teammates too — that is canon and stays — so the Moves page says
 * so on the row, and picking one ASKS when a teammate is actually standing
 * in the blast. Cancelling spends no turn: nothing is submitted.
 *
 * The slot flags themselves (`hitsAllies`, `alliesInBlast`) are the ENGINE's
 * answer, pinned in `friendly-fire.spec.ts`; here they arrive on the store
 * snapshot exactly as the engine publishes them.
 */

/** A Squirtle leader with Surf in slot 1, `inBlast` teammates in range. */
function leader(inBlast: number) {
    return {
        id: 'player',
        speciesName: 'Squirtle',
        isPlayer: true,
        moves: ['Surf', 'Tackle'],
        moveSlots: [
            { name: 'Surf', currentPp: 10, maxPp: 10, hitsAllies: true, alliesInBlast: inBlast },
            { name: 'Tackle', currentPp: 35, maxPp: 35 },
        ],
        statuses: [],
        stats: {
            hp: 20, maxHp: 40, level: 12, atk: 10, def: 10, spAtk: 10, spDef: 10,
            speed: 10, travelSpeed: 1, iq: 0,
        },
    } as never;
}

function render(inBlast: number, answer: boolean) {
    const pad = new Subject<{ type: string; action: string }>();
    const submitAction = vi.fn();
    // The prompt (`FriendlyFireDialogComponent`), answered at once; its own
    // spec renders it, and the guard's pins the 24-hour snooze.
    const ask = vi.fn((_component: unknown, _config: { data: { move: string; alliesInBlast: number } }) => ({
        closed: of({ go: answer, snooze: false }),
    }));
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DungeonGroundMenuComponent],
        providers: [
            { provide: DungeonTurnStore, useValue: {
                // The main page's purse: Poké picked up on this run
                runMoney: () => 0,
                inventory: signal([]),
                looseCount: () => 0,
                strikeFloor: signal({ weather: null, conditions: [] }),
                playerEntity: signal(leader(inBlast)),
                allyEntities: signal([]),
                downedTeammates: signal([]),
                floorNumber: signal(3),
                addMessage: vi.fn(),
                isPlayerTurn: () => true, moveWheelOpen: () => false, hudFocusActive: () => false,
                setGroundMenuOpen: vi.fn(), onShopCarpet: signal(false),
                shopHostile: signal(false),
            } },
            { provide: DungeonActionService, useValue: { submitAction, cancelBuffered: () => false, stairsHere: () => false } },
            { provide: SceneService, useValue: { getCurrentScene: () => null } },
            { provide: DialogService, useValue: { hasOpenDialogs: () => false, handledPadPress: () => false, open: ask } },
            { provide: DungeonRunService, useValue: { isActive: () => false, runInstanceId: () => 'run-1' } },
            { provide: TranslationService, useValue: enTranslation() },
            { provide: LibGamepadService, useValue: fakeGamepadService({ buttonEvents: pad }) },
        ],
    });
    const fixture = TestBed.createComponent(DungeonGroundMenuComponent);
    fixture.detectChanges();
    const host = () => fixture.nativeElement as HTMLElement;
    const button = (label: string) =>
        [...host().querySelectorAll('button')].find(b => b.textContent?.trim().startsWith(label));
    function click(label: string) {
        const found = button(label);
        expect(found, label).toBeDefined();
        found!.click();
        fixture.detectChanges();
    }
    // Esc opens the ground menu; then the Moves page.
    function openMoves() {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        fixture.detectChanges();
        click('Moves');
    }
    openMoves();
    return { click, button, submitAction, ask, openMoves };
}

/** Let the prompt's promise settle. */
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

describe('the ground menu warns before a room-wide move catches the team', () => {
    it('tags Surf "hits allies" on its row, and leaves Tackle alone', () => {
        const view = render(1, false);
        expect(view.button('Surf')?.textContent).toMatch(/hits allies/i);
        expect(view.button('Tackle')?.textContent).not.toMatch(/hits allies/i);
    });

    it('asks first when a teammate is in the blast — and cancelling spends no turn', async () => {
        const view = render(1, false);
        view.click('Surf');
        await settle();

        expect(view.ask).toHaveBeenCalledOnce();
        expect(view.ask.mock.calls[0][1].data).toEqual({ move: 'Surf', alliesInBlast: 1 });
        expect(view.submitAction).not.toHaveBeenCalled();
    });

    it('confirming the warning casts the move', async () => {
        const view = render(1, true);
        view.click('Surf');
        await settle();

        expect(view.submitAction).toHaveBeenCalledExactlyOnceWith({
            type: 'attack',
            moveName: 'Surf',
        });
    });

    it('a Yes holds for the rest of the run: the next pick casts without asking', async () => {
        const view = render(1, true);
        view.click('Surf');
        await settle();
        expect(view.ask).toHaveBeenCalledOnce();

        view.openMoves();
        view.click('Surf');
        expect(view.ask).toHaveBeenCalledOnce();
        expect(view.submitAction).toHaveBeenCalledTimes(2);
    });

    it('with "Warn before moves that hit my team" off it never asks', () => {
        localStorage.setItem('pmd:ui-settings', JSON.stringify({ v: 1, scale: 1, warnFriendlyFire: false }));
        try {
            const view = render(2, false);
            view.click('Surf');
            expect(view.ask).not.toHaveBeenCalled();
            expect(view.submitAction).toHaveBeenCalledExactlyOnceWith({ type: 'attack', moveName: 'Surf' });
        } finally {
            localStorage.removeItem('pmd:ui-settings');
        }
    });

    it('with nobody in the blast it casts straight away, no question asked', () => {
        const view = render(0, false);
        view.click('Surf');

        expect(view.ask).not.toHaveBeenCalled();
        expect(view.submitAction).toHaveBeenCalledExactlyOnceWith({
            type: 'attack',
            moveName: 'Surf',
        });
    });
});
