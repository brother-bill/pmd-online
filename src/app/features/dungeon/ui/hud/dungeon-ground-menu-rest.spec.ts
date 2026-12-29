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
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DungeonRunService } from '../../services/dungeon-run.service';
import { AppEvents, EventBus } from '../../../../shared/events';
import { SaveService } from '../../../../core/services/save/save.service';
import type { ConfirmData } from '../../../../shared/components/dialog/confirm-dialog/confirm-dialog.component';
import type { CarriedItemCounts } from '../../lib/floor-gains';
import { fakeGamepadService } from '../../../../../testing/fake-gamepad';

/**
 * Save & leave says what a park keeps before it parks (owner ruling
 * 2026-12-09/10, `floor-gains.ts`): nothing gained on this floor. The
 * prompt names what would stay behind and then opens on Keep exploring.
 */
interface RestOpts {
    arrival?: CarriedItemCounts | null;
    inventory?: { itemKey: string; count: number }[];
    leaderHeld?: string | null;
    allies?: { id: string; heldItem: string | null }[];
    tutorial?: boolean;
    dojo?: boolean;
    /** A seeded run (doc 87 §4.1), and whether it is the week's rewarded attempt (§10). */
    seeded?: 'practice' | 'rewarded' | 'ranked';
    answer?: boolean;
    /** The wallet at home, which the team carries. */
    wallet?: number;
}

function render(opts: RestOpts = {}) {
    const confirm = vi.fn((_data: ConfirmData) => Promise.resolve(opts.answer ?? true));
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DungeonGroundMenuComponent],
        providers: [
            { provide: DungeonTurnStore, useValue: {
                runMoney: () => 0,
                inventory: signal(opts.inventory ?? []),
                floorArrivalItems: signal(opts.arrival === undefined ? {} : opts.arrival),
                playerEntity: signal({ id: 'leader', speciesName: 'Pikachu', moves: [], isPlayer: true, isAlly: true, heldItem: opts.leaderHeld ?? null }),
                allyEntities: signal((opts.allies ?? []).map(ally => ({ ...ally, speciesName: 'Eevee', moves: [], isAlly: true }))),
                downedTeammates: signal([]),
                floorNumber: signal(3),
                addMessage: vi.fn(),
                isPlayerTurn: () => true, moveWheelOpen: () => false, hudFocusActive: () => false,
                setGroundMenuOpen: vi.fn(), onShopCarpet: signal(false), shopHostile: signal(false),
            } },
            { provide: SceneService, useValue: { getCurrentScene: () => null } },
            { provide: DialogService, useValue: { hasOpenDialogs: () => false, handledPadPress: () => false, confirm } },
            { provide: DungeonRunService, useValue: {
                isActive: () => true,
                isTutorial: () => opts.tutorial ?? false,
                isDojo: () => opts.dojo ?? false,
                isSeeded: () => opts.seeded !== undefined,
                seededRewarded: () => opts.seeded === 'rewarded' || opts.seeded === 'ranked',
                seededPays: () => opts.seeded === 'rewarded',
                // No dungeon, so no Share seed row (`share-seed.ts`).
                capRunKind: () => 'expedition',
                dungeon: () => null,
                runSeed: () => 0,
            } },
            { provide: TranslationService, useValue: {
                instant: (key: string, params?: Record<string, unknown>) =>
                    params ? `${key} ${JSON.stringify(params)}` : key,
            } },
            { provide: SaveService, useValue: { findProfile: async () => ({ money: opts.wallet ?? 0, bankMoney: 0 }) } },
            { provide: LibGamepadService, useValue: fakeGamepadService({ buttonEvents: new Subject() }) },
        ],
    });
    const fixture = TestBed.createComponent(DungeonGroundMenuComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const suspended = vi.fn();
    EventBus.on(AppEvents.SUSPEND_RUN, suspended);
    const rest = async () => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        fixture.detectChanges();
        // The purse is read as the menu opens
        await Promise.resolve();
        await Promise.resolve();
        const row = [...host.querySelectorAll<HTMLElement>('.menu-item, .lib-game-menu-item')]
            .find(el => el.textContent?.trim() === 'dungeon.hud.menu.rest');
        if (!row) throw new Error('no Rest row');
        row.click();
        fixture.detectChanges();
        // The confirm's answer, then the emit after it
        await Promise.resolve();
        await Promise.resolve();
    };
    return { confirm, suspended, rest };
}

describe('Save & leave asks first (floor gains stay behind)', () => {
    it('names what was gained on this floor and opens on Keep exploring', async () => {
        const view = render({
            arrival: { oran_berry: 1 },
            inventory: [{ itemKey: 'oran_berry', count: 3 }, { itemKey: 'apple_red', count: 1 }],
            allies: [{ id: 'ally', heldItem: 'power_band' }],
        });
        await view.rest();
        expect(view.confirm).toHaveBeenCalledTimes(1);
        const data = view.confirm.mock.calls[0][0];
        expect(data.title).toBe('dungeon.hud.rest.title');
        expect(data.body).toBe('dungeon.hud.rest.body');
        expect(data.confirmLabel).toBe('dungeon.hud.rest.yes');
        expect(data.cancelLabel).toBe('dungeon.hud.rest.no');
        expect(data.defaultTo).toBe('cancel');
        expect(data.note).toContain('dungeon.hud.rest.left');
        expect(data.note).toContain('Oran Berry ×2');
        expect(data.note).toContain('Apple');
        expect(data.note).toContain('Power Band');
        expect(view.suspended).toHaveBeenCalledTimes(1);
    });

    it('with nothing gained it still says the rule, with no list, and opens on Save & leave', async () => {
        const view = render({ arrival: { apple_red: 2 }, inventory: [{ itemKey: 'apple_red', count: 1 }] });
        await view.rest();
        const data = view.confirm.mock.calls[0][0];
        expect(data.body).toBe('dungeon.hud.rest.body');
        expect(data.note).toBeUndefined();
        expect(data.defaultTo).toBe('confirm');
    });

    it('L23 says the wallet stays with the expedition, with the real amount, before what is left behind', async () => {
        const view = render({ wallet: 350, inventory: [{ itemKey: 'apple_red', count: 1 }] });
        await view.rest();
        expect(view.confirm.mock.calls[0][0].note).toMatch(/^dungeon\.hud\.rest\.poke \{"money":"350"\} dungeon\.hud\.rest\.left /);

        const alone = render({ wallet: 350 });
        await alone.rest();
        const data = alone.confirm.mock.calls[0][0];
        expect(data.note).toBe('dungeon.hud.rest.poke {"money":"350"}');
        // Nothing is given up by it, so the prompt still opens on Save & leave
        expect(data.defaultTo).toBe('confirm');
    });

    it('Keep exploring parks nothing', async () => {
        const view = render({ answer: false, inventory: [{ itemKey: 'apple_red', count: 1 }] });
        await view.rest();
        expect(view.confirm).toHaveBeenCalledTimes(1);
        expect(view.suspended).not.toHaveBeenCalled();
    });

    it('a seeded run asks to give up, and only the rewarded attempt says its seals are kept (doc 87 §10.2)', async () => {
        for (const [seeded, body] of [
            ['practice', 'dungeon.seeded.give-up.body'],
            ['rewarded', 'dungeon.seeded.give-up.body_rewarded'],
            // The week had paid before it started again (§12): only the board is at stake.
            ['ranked', 'dungeon.seeded.give-up.body_ranked'],
        ] as const) {
            const view = render({ seeded, answer: false });
            await view.rest();
            expect(view.confirm.mock.calls[0][0]).toMatchObject({ body, defaultTo: 'cancel' });
            expect(view.suspended).not.toHaveBeenCalled();
        }
    });

    it('a tutorial floor and a dojo bout leave unasked: neither parks a run', async () => {
        for (const opts of [{ tutorial: true }, { dojo: true }]) {
            const view = render({ ...opts, inventory: [{ itemKey: 'apple_red', count: 1 }] });
            await view.rest();
            expect(view.confirm).not.toHaveBeenCalled();
            expect(view.suspended).toHaveBeenCalledTimes(1);
        }
    });
});
