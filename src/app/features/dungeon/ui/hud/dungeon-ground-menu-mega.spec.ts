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
 * The ground menu's Mega Evolve row, for the leader in the player report of
 * 2026-12-03: a shiny Sceptile holding a Sceptilite. The row reads the
 * store's snapshot of the live leader (`canMega`): its species, what it
 * holds and its moves, and whether it is Mega already. Choosing it submits
 * the `megaEvolve` turn action and closes the menu. Pad, keyboard (Enter and
 * Space) and a click all reach it.
 */

const translations = {
    instant(key: string, params?: Record<string, unknown>) {
        const value = enNode(key);
        if (typeof value !== 'string') return key;
        return value.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params?.[name] ?? ''));
    },
};

function leader(over: Partial<DungeonEntitySnapshot> = {}): DungeonEntitySnapshot {
    return {
        id: 'player',
        speciesName: 'Sceptile',
        pokemonId: '0254',
        position: { x: 5, y: 5 },
        direction: 'down',
        stats: createEntityStats('Sceptile', 40),
        moves: ['Leaf Blade'],
        isPlayer: true,
        isAlly: false,
        heldItem: 'sceptilite',
        ...over,
    };
}

async function render(snapshot: DungeonEntitySnapshot) {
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
    store.syncEntities([snapshot]);
    store.setPhase('player');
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
    const labels = () => rows().map(row => row.textContent?.trim() ?? '');
    return {
        store,
        submitted,
        labels,
        settle,
        isOpen: () => host().querySelector('.ground-menu') !== null,
        focused: () => document.activeElement as HTMLElement | null,
        megaRow: () => rows().find(row => row.textContent?.trim() === 'Mega Evolve'),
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

describe('ground menu: Mega Evolve for a shiny Sceptile holding a Sceptilite', () => {
    it('the row is on the first page, after Options', async () => {
        const view = await render(leader());
        await view.open();
        expect(view.labels()).toEqual(['Moves', 'Items', 'Team', 'Wiki', 'Options', 'Report a bug', 'Mega Evolve']);
    });

    it('no row for a Grovyle with the same stone, one already Mega, or one holding nothing', async () => {
        for (const snapshot of [
            leader({ speciesName: 'Grovyle', pokemonId: '0253' }),
            leader({ megaForme: 'Mega' }),
            leader({ heldItem: null }),
        ]) {
            const view = await render(snapshot);
            await view.open();
            expect(view.labels()).not.toContain('Mega Evolve');
        }
    });

    it('a Zygarde with its Zygardite has the row only once it is Complete (doc 114)', async () => {
        for (const [formeSpecies, row] of [[undefined, false], ['Zygarde-Complete', true]] as const) {
            const view = await render(leader({ speciesName: 'Zygarde', pokemonId: '0718', heldItem: 'zygardite', formeSpecies }));
            await view.open();
            expect(view.labels().includes('Mega Evolve'), String(formeSpecies)).toBe(row);
        }
    });

    it('by pad: Start, down to Mega Evolve, Ⓐ submits the turn action and closes the menu', async () => {
        const view = await render(leader());
        await view.open();
        await view.press('dungeonGroundMenuDown', 6);
        expect(view.focused()?.textContent?.trim()).toBe('Mega Evolve');
        await view.press('dungeonGroundMenuConfirm');
        expect(view.submitted).toHaveBeenCalledWith({ type: 'megaEvolve' });
        expect(view.isOpen()).toBe(false);
    });

    for (const key of ['Enter', ' '] as const) {
        it(`by keyboard: ${key === ' ' ? 'Space' : key} on the row`, async () => {
            const view = await render(leader());
            await view.open();
            await view.press('dungeonGroundMenuDown', 6);
            expect(pressActivationKey(view.focused()!, key)).toBe(true);
            await view.settle();
            expect(view.submitted).toHaveBeenCalledWith({ type: 'megaEvolve' });
        });
    }

    it('by mouse or touch: a click', async () => {
        const view = await render(leader());
        await view.open();
        view.megaRow()!.click();
        await view.settle();
        expect(view.submitted).toHaveBeenCalledWith({ type: 'megaEvolve' });
        expect(view.isOpen()).toBe(false);
    });

    it('the row goes once the leader is Mega', async () => {
        const view = await render(leader());
        view.store.syncEntities([leader({ megaForme: 'Mega' })]);
        await view.open();
        expect(view.labels()).not.toContain('Mega Evolve');
    });
});
