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
import type { UnstuckReport } from '../../../lib/dungeon/turn-system/unstuck';

/**
 * The ground (Tab) menu's half of the 2026-10-06 co-op ticket:
 *
 *  - Esc, and pad B, with the menu CLOSED take back a buffered action
 *    first — the "existing cancel/back binding" — and only open the menu
 *    (Esc) when there is nothing to take back;
 *  - the main page lost Wait, Throw, Status and Unstuck (owner
 *    2026-11-03): Unstuck lives in Options (`unstuck-row.component.spec`),
 *    Throw in the item submenu and Status in Party.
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
                isPlayerTurn: () => true, moveWheelOpen: () => false, hudFocusActive: () => false,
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

describe('the main page (owner, playtest 2026-11-03)', () => {
    const labels = (view: ReturnType<typeof render>) => view.rows().map(row => row.textContent?.trim() ?? '');

    it('is Moves, Items, Party, Co-op, Options: no Wait, Throw, Status or Unstuck', () => {
        const view = render();
        view.key('Tab');
        const rows = labels(view);
        expect(rows.slice(0, 5)).toEqual(['Moves', 'Items', 'Party', 'dungeon.hud.menu.coop', 'Options']);
        for (const gone of ['Wait', 'Throw', 'story.status.open', 'story.party.status.open', 'dungeon.hud.menu.unstuck']) {
            expect(rows.some(row => row.includes(gone))).toBe(false);
        }
        expect(view.unstuckRow()).toBeUndefined();
    });

    it('still ends on Rest when a run can be parked', () => {
        const view = render({ canRest: true });
        view.key('Tab');
        expect(labels(view)[5]).toContain('Rest');
    });

    it('greys Items out while the bag is empty (Throw lives in the item submenu now)', () => {
        const view = render();
        view.key('Tab');
        const items = view.rows()[1];
        expect(items.textContent).toContain('Items');
        expect(items.matches('[aria-disabled="true"], :disabled, .disabled')).toBe(true);
    });
});
