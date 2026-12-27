import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { LibGamepadService, pressActivationKey } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonGroundMenuComponent } from './dungeon-ground-menu.component';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import { createEntityStats } from '../../lib/turn-system/entity-stats-factory';
import type { DungeonEntitySnapshot } from '../../lib/turn-system/entity-types';
import { DungeonActionService } from '../../services/dungeon-action.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DungeonRunService } from '../../services/dungeon-run.service';
import { PARTY_ROSTER } from '../../../multiplayer/services/party-roster';
import { enNode } from '../../../../../testing/en-pack';
import { fakeGamepadService } from '../../../../../testing/fake-gamepad';

/**
 * The ground menu's Stairs row (#5511 part 2). After a Cancel the leader
 * stands on the stairs, and EoS asks again from the menu, without a step
 * off and back on. The row is there only while the scene says the
 * staircase under the leader would ask (`DungeonActionService.stairsHere`),
 * and choosing it closes the menu, THEN hands the scene its callback. It is
 * not a turn action: nothing is submitted.
 *
 * Keyboard (Enter and Space, through ngx-ui's activation rule), pad (Start,
 * down to the row, Ⓐ) and a click all reach it.
 */

const translations = {
    instant(key: string, params?: Record<string, unknown>) {
        const value = enNode(key);
        if (typeof value !== 'string') return key;
        return value.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params?.[name] ?? ''));
    },
};

function leader(): DungeonEntitySnapshot {
    return {
        id: 'player',
        speciesName: 'Squirtle',
        pokemonId: '0007',
        position: { x: 5, y: 5 },
        direction: 'down',
        stats: createEntityStats('Squirtle', 5),
        moves: ['Tackle'],
        isPlayer: true,
        isAlly: false,
    };
}

async function render(opts: { onStairs?: boolean } = {}) {
    const pad = new Subject<{ type: string; action: string }>();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DungeonGroundMenuComponent],
        providers: [
            { provide: SceneService, useValue: { getCurrentScene: () => null } },
            { provide: DialogService, useValue: { hasOpenDialogs: () => false, handledPadPress: () => false } },
            { provide: DungeonRunService, useValue: { isActive: () => false } },
            { provide: PARTY_ROSTER, useValue: { isActive: () => false, peers: () => [] } },
            { provide: TranslationService, useValue: translations },
            { provide: LibGamepadService, useValue: fakeGamepadService({ buttonEvents: pad }) },
        ],
    });
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.syncEntities([leader()]);
    store.setPhase('player');
    const actions = TestBed.inject(DungeonActionService);
    const submitted = vi.spyOn(actions, 'submitAction');
    const fixture = TestBed.createComponent(DungeonGroundMenuComponent);
    const host = () => fixture.nativeElement as HTMLElement;
    const isOpen = () => host().querySelector('.ground-menu') !== null;
    /** The scene's callback: records whether the menu had already closed. */
    const asked: boolean[] = [];
    actions.setStairsOffer(() => {
        fixture.detectChanges();
        asked.push(isOpen());
    });
    actions.setStairsHere(opts.onStairs ?? true);
    const settle = async () => {
        fixture.detectChanges();
        await fixture.whenStable();
        await Promise.resolve();
        fixture.detectChanges();
    };
    await settle();
    const rows = () => [...host().querySelectorAll<HTMLElement>('.lib-game-menu-item')];
    const labels = () => rows().map(row => row.textContent?.trim() ?? '');
    const focused = () => document.activeElement as HTMLElement | null;
    return {
        actions,
        asked,
        submitted,
        isOpen,
        rows,
        labels,
        focused,
        settle,
        open: async () => {
            pad.next({ type: 'down', action: 'dungeonGroundMenuToggle' });
            await settle();
        },
        press: async (action: string, times = 1) => {
            for (let i = 0; i < times; i++) pad.next({ type: 'down', action });
            await settle();
        },
        stairsRow: () => rows().find(row => row.textContent?.trim() === 'Stairs'),
    };
}

describe('ground menu — the Stairs row (#5511 part 2)', () => {
    it('is there only while the leader stands on stairs that would ask, after Options', async () => {
        const view = await render({ onStairs: false });
        await view.open();
        expect(view.labels()).not.toContain('Stairs');

        view.actions.setStairsHere(true);
        await view.settle();
        expect(view.labels()).toEqual(['Moves', 'Items', 'Team', 'Wiki', 'Options', 'Report a bug', 'Stairs']);

        view.actions.setStairsHere(false);
        await view.settle();
        expect(view.labels()).not.toContain('Stairs');
    });

    it('never shows with no scene to answer it', async () => {
        const view = await render();
        view.actions.setStairsOffer(null);
        await view.open();
        expect(view.labels()).not.toContain('Stairs');
        expect(view.actions.offerStairs()).toBe(false);
    });

    it('by pad: Start, down to Stairs, Ⓐ — the menu closes first, and no turn action is sent', async () => {
        const view = await render();
        await view.open();
        await view.press('dungeonGroundMenuDown', 6);
        expect(view.focused()?.textContent?.trim()).toBe('Stairs');
        await view.press('dungeonGroundMenuConfirm');
        expect(view.asked).toEqual([false]);
        expect(view.isOpen()).toBe(false);
        expect(view.submitted).not.toHaveBeenCalled();
    });

    for (const key of ['Enter', ' '] as const) {
        it(`by keyboard: ${key === ' ' ? 'Space' : key} on the focused row presses it`, async () => {
            const view = await render();
            await view.open();
            await view.press('dungeonGroundMenuDown', 6);
            const row = view.focused();
            expect(row).toBe(view.stairsRow());
            expect(pressActivationKey(row!, key)).toBe(true);
            await view.settle();
            expect(view.asked).toEqual([false]);
            expect(view.isOpen()).toBe(false);
            expect(view.submitted).not.toHaveBeenCalled();
        });
    }

    it('by mouse or touch: a click on the row', async () => {
        const view = await render();
        await view.open();
        view.stairsRow()!.click();
        await view.settle();
        expect(view.asked).toEqual([false]);
        expect(view.isOpen()).toBe(false);
    });
});
