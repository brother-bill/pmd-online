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
import { DungeonFishingSpotService } from '../../services/dungeon-fishing-spot.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DungeonRunService } from '../../services/dungeon-run.service';
import { PARTY_ROSTER } from '../../../multiplayer/services/party-roster';
import { enNode } from '../../../../../testing/en-pack';
import { fakeGamepadService } from '../../../../../testing/fake-gamepad';

/**
 * The ground menu's Fish row (doc 27 §2.3): listed only while the leader can
 * fish from where they stand (`DungeonFishingSpotService.here`). Choosing it
 * closes the menu and submits the `fish` turn action. Pad, keyboard (Enter
 * and Space) and a click all reach it.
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

async function render(here = true) {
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
    const spot = TestBed.inject(DungeonFishingSpotService);
    spot.setHere(here);
    const actions = TestBed.inject(DungeonActionService);
    const submitted = vi.spyOn(actions, 'submitAction');
    const fixture = TestBed.createComponent(DungeonGroundMenuComponent);
    const host = () => fixture.nativeElement as HTMLElement;
    const settle = async () => {
        fixture.detectChanges();
        await fixture.whenStable();
        await Promise.resolve();
        fixture.detectChanges();
    };
    await settle();
    const rows = () => [...host().querySelectorAll<HTMLElement>('.lib-game-menu-item')];
    return {
        spot,
        actions,
        submitted,
        settle,
        isOpen: () => host().querySelector('.ground-menu') !== null,
        labels: () => rows().map(row => row.textContent?.trim() ?? ''),
        focused: () => document.activeElement as HTMLElement | null,
        fishRow: () => rows().find(row => row.textContent?.trim() === 'Fish'),
        open: async () => {
            pad.next({ type: 'down', action: 'dungeonGroundMenuToggle' });
            await settle();
        },
        press: async (action: string, times = 1) => {
            for (let i = 0; i < times; i++) pad.next({ type: 'down', action });
            await settle();
        },
    };
}

describe('ground menu: the Fish row (doc 27 §2.3)', () => {
    it('is not there by default', () => {
        TestBed.resetTestingModule();
        expect(TestBed.inject(DungeonFishingSpotService).here()).toBe(false);
    });

    it('is there only while the leader can fish from here', async () => {
        const view = await render(false);
        await view.open();
        expect(view.labels()).not.toContain('Fish');

        view.spot.setHere(true);
        await view.settle();
        expect(view.labels()).toEqual(['Moves', 'Items', 'Team', 'Wiki', 'Options', 'Report a bug', 'Fish']);

        view.spot.setHere(false);
        await view.settle();
        expect(view.labels()).not.toContain('Fish');
    });

    it('comes after Stairs', async () => {
        const view = await render();
        view.actions.setStairsOffer(() => undefined);
        view.actions.setStairsHere(true);
        await view.open();
        expect(view.labels().slice(-2)).toEqual(['Stairs', 'Fish']);
    });

    it('by pad: Start, down to Fish, Ⓐ', async () => {
        const view = await render();
        await view.open();
        await view.press('dungeonGroundMenuDown', 6);
        expect(view.focused()).toBe(view.fishRow());
        await view.press('dungeonGroundMenuConfirm');
        expect(view.submitted).toHaveBeenCalledExactlyOnceWith({ type: 'fish' });
        expect(view.isOpen()).toBe(false);
    });

    for (const key of ['Enter', ' '] as const) {
        it(`by keyboard: ${key === ' ' ? 'Space' : key} on the focused row`, async () => {
            const view = await render();
            await view.open();
            await view.press('dungeonGroundMenuDown', 6);
            expect(view.focused()).toBe(view.fishRow());
            expect(pressActivationKey(view.focused()!, key)).toBe(true);
            await view.settle();
            expect(view.submitted).toHaveBeenCalledExactlyOnceWith({ type: 'fish' });
            expect(view.isOpen()).toBe(false);
        });
    }

    it('by mouse or touch: a click on the row', async () => {
        const view = await render();
        await view.open();
        view.fishRow()!.click();
        await view.settle();
        expect(view.submitted).toHaveBeenCalledExactlyOnceWith({ type: 'fish' });
        expect(view.isOpen()).toBe(false);
    });
});
