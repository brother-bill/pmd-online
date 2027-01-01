import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonGroundMenuComponent } from './dungeon-ground-menu.component';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import { DungeonActionService } from '../../services/dungeon-action.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DungeonRunService } from '../../services/dungeon-run.service';
import { AppEvents, EventBus } from '../../../../shared/events';
import { moveSlot } from '../../lib/progression';
import { fakeGamepadService } from '../../../../../testing/fake-gamepad';

/**
 * Moves → Reorder (owner, 2026-12-04): links only join neighboring moves, so
 * a player who wants slots 1 and 4 linked brings them together here. Every
 * input moves a move: the ▲ / ▼ buttons (mouse, touch), the arrow keys and
 * Enter on the focused row (keyboard), the d-pad and A / B (pad). The engine
 * owns the moveset; this page asks it (`MOVE_MOVE_SLOT`) and re-renders off
 * the next entity sync, which the fake store below plays back with the same
 * pure `moveSlot` the engine applies.
 */

function snapshot(moves: string[], links: boolean[]) {
    return {
        id: 'player',
        speciesName: 'Charmander',
        isPlayer: true,
        moves,
        moveSlots: moves.map((name, i) => ({
            name,
            currentPp: 10 + i,
            maxPp: 20,
            linkedToNext: links[i] === true,
        })),
        statuses: [],
        stats: {
            hp: 20, maxHp: 40, level: 12, atk: 10, def: 10, spAtk: 10, spDef: 10,
            speed: 10, travelSpeed: 1, iq: 0,
        },
    };
}

function render(initialMoves: string[], initialLinks: boolean[]) {
    const pad = new Subject<{ type: string; action: string }>();
    let moves = [...initialMoves];
    let links = [...initialLinks];
    const player = signal(snapshot(moves, links) as never);
    const asked: { index: number; step: number }[] = [];
    vi.spyOn(EventBus, 'emit').mockImplementation(((event: string, payload: unknown) => {
        if (event !== AppEvents.MOVE_MOVE_SLOT) return true;
        const { index, step } = payload as { index: number; step: -1 | 1 };
        asked.push({ index, step });
        // The engine's half, played back: the same pure step, then a sync.
        const moved = moveSlot(moves, links, undefined, index, step);
        if (moved) {
            moves = moved.moves;
            links = moved.links;
            player.set(snapshot(moves, links) as never);
        }
        return true;
    }) as never);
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
                playerEntity: player,
                allyEntities: signal([]),
                downedTeammates: signal([]),
                floorNumber: signal(3),
                addMessage: vi.fn(),
                isPlayerTurn: () => true, moveWheelOpen: () => false, hudFocusActive: () => false,
                setGroundMenuOpen: vi.fn(), onShopCarpet: signal(false),
                shopHostile: signal(false),
            } },
            { provide: DungeonActionService, useValue: { submitAction: vi.fn(), cancelBuffered: () => false, stairsHere: () => false } },
            { provide: SceneService, useValue: { getCurrentScene: () => null } },
            { provide: DialogService, useValue: { hasOpenDialogs: () => false, handledPadPress: () => false, claimInput: () => () => undefined } },
            { provide: DungeonRunService, useValue: { isActive: () => false } },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            { provide: LibGamepadService, useValue: fakeGamepadService({ buttonEvents: pad }) },
        ],
    });
    const fixture = TestBed.createComponent(DungeonGroundMenuComponent);
    fixture.detectChanges();
    const host = () => fixture.nativeElement as HTMLElement;
    const settle = () => fixture.detectChanges();
    function click(label: string) {
        const button = [...host().querySelectorAll('button')].find(b =>
            b.textContent?.trim().startsWith(label),
        );
        expect(button, label).toBeDefined();
        button!.click();
        settle();
    }
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    settle();
    click('dungeon.hud.menu.moves');
    return {
        fixture,
        asked,
        settle,
        click,
        hasRow: (label: string) =>
            [...host().querySelectorAll('button')].some(b => b.textContent?.trim().startsWith(label)),
        names: () => [...host().querySelectorAll('.move-name')].map(el => el.textContent?.trim()),
        picks: () => [...host().querySelectorAll<HTMLButtonElement>('.reorder-pick')],
        arrows: (row: number) =>
            [...host().querySelectorAll('.reorder-row')][row]!.querySelectorAll<HTMLButtonElement>('.reorder-arrow'),
        live: () => host().querySelector('app-move-reorder-list [aria-live]')?.textContent?.trim() ?? '',
        title: () => host().querySelector('.menu-title')?.textContent?.trim() ?? '',
        info: () => host().querySelector('.menu-info')?.textContent?.trim() ?? '',
        press: (action: string) => {
            pad.next({ type: 'down', action });
            settle();
        },
    };
}

afterEach(() => vi.restoreAllMocks());

describe('Moves → Reorder in the dungeon ground menu', () => {
    it('is a row on the Moves page with two moves or more, and not with one', () => {
        expect(render(['Ember', 'Scratch'], [false]).hasRow('story.moves.reorder.open')).toBe(true);
        expect(render(['Ember'], []).hasRow('story.moves.reorder.open')).toBe(false);
    });

    it('opens a page of the moves, each with up and down buttons, and says how', () => {
        const view = render(['Ember', 'Scratch', 'Growl'], [false, false]);
        view.click('story.moves.reorder.open');
        expect(view.title()).toBe('story.moves.reorder.title');
        expect(view.info()).toBe('story.moves.reorder.hint');
        expect(view.names()).toEqual(['Ember', 'Scratch', 'Growl']);
        // The ends: nothing above slot 1, nothing below the last.
        expect(view.arrows(0)[0].disabled).toBe(true);
        expect(view.arrows(0)[1].disabled).toBe(false);
        expect(view.arrows(2)[1].disabled).toBe(true);
        expect(view.arrows(1)[0].getAttribute('aria-label')).toBe('story.moves.reorder.up');
    });

    it('moves a row by its arrow (mouse, touch), and announces where it went', () => {
        const view = render(['Ember', 'Scratch', 'Growl'], [false, false]);
        view.click('story.moves.reorder.open');
        view.arrows(2)[0].click();
        view.settle();
        expect(view.asked).toEqual([{ index: 2, step: -1 }]);
        expect(view.names()).toEqual(['Ember', 'Growl', 'Scratch']);
        expect(view.live()).toBe('story.moves.reorder.moved');
    });

    it('carries a linked chain as one block, and jumps a move over one', () => {
        const view = render(['Ember', 'Scratch', 'Growl'], [false, true]);
        view.click('story.moves.reorder.open');
        // Ember steps down past the Scratch + Growl chain in one step.
        view.arrows(0)[1].click();
        view.settle();
        expect(view.names()).toEqual(['Scratch', 'Growl', 'Ember']);
        // The chain is the moved block when one of its moves is moved.
        view.arrows(1)[1].click();
        view.settle();
        expect(view.names()).toEqual(['Ember', 'Scratch', 'Growl']);
        expect(view.live()).toBe('story.moves.reorder.moved_chain');
    });

    it('keyboard: Enter picks the focused move up, the arrows move it, Escape leaves', () => {
        const view = render(['Ember', 'Scratch', 'Growl'], [false, false]);
        view.click('story.moves.reorder.open');
        const first = view.picks()[0];
        // Down walks the cursor while nothing is held: no step is asked.
        first.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
        view.settle();
        expect(view.asked).toEqual([]);
        // Enter on a button is its click.
        view.picks()[1].click();
        view.settle();
        expect(view.picks()[1].getAttribute('aria-pressed')).toBe('true');
        expect(view.live()).toBe('story.moves.reorder.picked');
        view.picks()[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
        view.settle();
        expect(view.asked).toEqual([{ index: 1, step: 1 }]);
        expect(view.names()).toEqual(['Ember', 'Growl', 'Scratch']);
        // The cursor went with it: the held row is Scratch, now slot 3.
        expect(view.picks()[2].getAttribute('aria-pressed')).toBe('true');
        view.picks()[2].dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        view.settle();
        // Back on the Moves page, menu still open.
        expect(view.title()).toBe('dungeon.hud.menu.moves');
        expect(view.hasRow('story.moves.reorder.open')).toBe(true);
    });

    it('pad: the d-pad walks, A picks up, the d-pad moves it, B leaves', () => {
        const view = render(['Ember', 'Scratch', 'Growl'], [false, false]);
        view.click('story.moves.reorder.open');
        view.press('dungeonGroundMenuDown');
        expect(view.asked).toEqual([]);
        view.press('dungeonGroundMenuConfirm');
        expect(view.picks()[1].getAttribute('aria-pressed')).toBe('true');
        view.press('dungeonGroundMenuUp');
        expect(view.asked).toEqual([{ index: 1, step: -1 }]);
        expect(view.names()).toEqual(['Scratch', 'Ember', 'Growl']);
        // At the top a step is refused, said, and asks the engine nothing.
        view.press('dungeonGroundMenuUp');
        expect(view.asked).toHaveLength(1);
        expect(view.live()).toBe('story.moves.reorder.blocked');
        view.press('dungeonGroundMenuBack');
        expect(view.title()).toBe('dungeon.hud.menu.moves');
    });
});
