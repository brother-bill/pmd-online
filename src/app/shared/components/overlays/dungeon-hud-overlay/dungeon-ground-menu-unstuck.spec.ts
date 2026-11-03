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
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system/dungeon-turn.store';
import { DungeonActionService } from '../../../../core/services/dungeon-action/dungeon-action.service';
import { UnstuckService } from '../../../../core/services/dungeon-action/unstuck.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DungeonRunService } from '../../../../core/services/dungeon-run/dungeon-run.service';
import { BALANCE } from '../../../config/balance.config';
import type { UnstuckReport } from '../../../lib/dungeon/turn-system/unstuck';

/**
 * The ground (Tab) menu's half of the 2026-10-06 co-op ticket:
 *
 *  - Esc, and pad B, with the menu CLOSED take back a buffered action
 *    first — the "existing cancel/back binding" — and only open the menu
 *    (Esc) when there is nothing to take back;
 *  - Unstuck is a main-page row: it closes the menu and runs, and while it
 *    cools down it stays readable but refuses, saying how long is left.
 */
function render(opts: { canRest?: boolean } = {}) {
    const pad = new Subject<{ type: string; action: string }>();
    const report: UnstuckReport = { outcome: 'nothing', line: { key: 'dungeon.log.unstuck.nothing' }, detail: '' };
    const runner = vi.fn(() => Promise.resolve(report));
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DungeonGroundMenuComponent],
        providers: [
            { provide: DungeonTurnStore, useValue: {
                inventory: signal([]),
                playerEntity: signal(null),
                allyEntities: signal([]),
                downedTeammates: signal([]),
                floorNumber: signal(3),
                addMessage: vi.fn(),
                isPlayerTurn: () => true, moveWheelOpen: () => false,
                setGroundMenuOpen: vi.fn(), onShopCarpet: signal(false), shopHostile: signal(false),
            } },
            { provide: SceneService, useValue: { getCurrentScene: () => null } },
            { provide: DialogService, useValue: { hasOpenDialogs: () => false } },
            { provide: DungeonRunService, useValue: { isActive: () => opts.canRest ?? false } },
            { provide: TranslationService, useValue: {
                instant: (key: string, params?: Record<string, unknown>) =>
                    params ? `${key} ${JSON.stringify(params)}` : key,
            } },
            { provide: LibGamepadService, useValue: {
                registerAction: vi.fn(), unregisterAction: vi.fn(), buttonEvents: () => pad,
                analog: () => new Subject(),
            } },
        ],
    });
    const actions = TestBed.inject(DungeonActionService);
    const unstuck = TestBed.inject(UnstuckService);
    unstuck.register(runner);
    const fixture = TestBed.createComponent(DungeonGroundMenuComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const key = (name: string) => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));
        fixture.detectChanges();
    };
    const press = (action: string) => {
        pad.next({ type: 'down', action });
        fixture.detectChanges();
    };
    return {
        fixture, actions, unstuck, runner, key, press,
        open: () => host.querySelector('.ground-menu') !== null,
        rows: () => [...host.querySelectorAll<HTMLElement>('.menu-item, .lib-game-menu-item')],
        unstuckRow: () =>
            [...host.querySelectorAll<HTMLElement>('.menu-item, .lib-game-menu-item')].find(row =>
                row.textContent?.includes('dungeon.hud.menu.unstuck'),
            ),
    };
}

describe('the ground menu cancels a buffered action on Esc / pad B', () => {
    it('Esc with the menu closed takes the buffered pick back and does NOT open the menu', () => {
        const view = render();
        view.actions.park({ type: 'attack', moveName: 'Tackle' });
        view.key('Escape');
        expect(view.actions.buffered()).toBeNull();
        expect(view.actions.cancelled()?.action).toEqual({ type: 'attack', moveName: 'Tackle' });
        expect(view.open()).toBe(false);
        // Nothing left to take back: Esc is the menu key again.
        view.key('Escape');
        expect(view.open()).toBe(true);
    });

    it('pad B with the menu closed takes it back; with nothing buffered it does nothing', () => {
        const view = render();
        view.actions.park({ type: 'useItem', itemKey: 'apple' });
        view.press('dungeonGroundMenuBack');
        expect(view.actions.buffered()).toBeNull();
        expect(view.open()).toBe(false);
        view.press('dungeonGroundMenuBack');
        expect(view.open()).toBe(false);
    });

    it('with the menu OPEN, Esc closes the menu and leaves the buffered pick alone', () => {
        const view = render();
        view.key('Tab');
        expect(view.open()).toBe(true);
        view.actions.park({ type: 'wait' });
        view.key('Escape');
        expect(view.open()).toBe(false);
        expect(view.actions.buffered()).toEqual({ type: 'wait' });
    });
});

describe('Unstuck in the ground menu', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('is the main page’s ninth row, after Co-op Status, and Enter on it closes the menu and runs it', async () => {
        const view = render({ canRest: true });
        view.key('Tab');
        expect(view.rows()[8]).toBe(view.unstuckRow());
        expect(view.rows()[9].textContent).toContain('Rest');
        for (let i = 0; i < 8; i++) view.key('ArrowDown');
        view.key('Enter');
        expect(view.open()).toBe(false);
        await vi.advanceTimersByTimeAsync(0);
        expect(view.runner).toHaveBeenCalledOnce();
        // Rest is still reachable, one row further down.
        view.key('Tab');
        for (let i = 0; i < 9; i++) view.key('ArrowDown');
        expect(view.rows()[9].matches('.selected, .active')).toBe(true);
    });

    it('cools down: readable, aria-disabled, says how long, refuses, then is ready again', async () => {
        const view = render();
        view.key('Tab');
        view.unstuckRow()!.click();
        view.fixture.detectChanges();
        await vi.advanceTimersByTimeAsync(0);
        expect(view.runner).toHaveBeenCalledOnce();

        view.key('Tab');
        const row = view.unstuckRow()!;
        expect(row.getAttribute('aria-disabled')).toBe('true');
        expect(row.hasAttribute('disabled')).toBe(false);
        expect(row.textContent).toContain(
            `dungeon.hud.unstuck.cooldown ${JSON.stringify({ seconds: BALANCE.unstuckCooldownMs / 1000 })}`,
        );
        row.click();
        view.fixture.detectChanges();
        expect(view.runner).toHaveBeenCalledOnce();
        expect(view.open()).toBe(true);

        await vi.advanceTimersByTimeAsync(BALANCE.unstuckCooldownMs + 1_000);
        view.fixture.detectChanges();
        expect(view.unstuckRow()!.getAttribute('aria-disabled')).toBe('false');
        view.unstuckRow()!.click();
        await vi.advanceTimersByTimeAsync(0);
        expect(view.runner).toHaveBeenCalledTimes(2);
    });
});
