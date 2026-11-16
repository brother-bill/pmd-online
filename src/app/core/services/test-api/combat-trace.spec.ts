import { afterEach, describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { TestApiService } from './test-api.service';
import type { CombatTrace } from './test-api.service';
import { EventBus } from '../../../shared/events/event-bus';
import { AppEvents } from '../../../shared/events/event-types';
import type { TurnMessage } from '../../../features/dungeon/lib/turn-system/entity-types';
import type { TurnEngine } from '../../../features/dungeon/lib/turn-system/turn-engine';

/** The combat half of `window.__pmdTestApi` (doc 55 §6.1). */
interface CombatHooks {
    combatTrace(): CombatTrace;
}

const testWindow = window as unknown as { __pmdTestApi?: CombatHooks };

afterEach(() => {
    delete testWindow.__pmdTestApi;
    vi.restoreAllMocks();
});

/**
 * The installed API over a fake store (its run-long message log), a
 * translator that echoes the key, and a turn engine whose enemy list is the
 * one under test. The event logs are the REAL ones, on the real EventBus,
 * because "subscribes through EventBus with no scene edit" is the claim.
 */
async function setup(enemies: { id: string; x: number; y: number; hp: number }[]) {
    const messages = signal<TurnMessage[]>([]);
    const store = { messages };
    const trans = { instant: (key: string) => key };
    const engine = { debugEnemyStates: () => enemies.map(e => ({ ...e })) } as unknown as TurnEngine;

    const service = Object.create(TestApiService.prototype) as TestApiService;
    Object.assign(service, {
        store,
        trans,
        particleEvents: [],
        damageEvents: [],
        combatLabels: [],
        combatLogAfter: null,
        logsInstalled: false,
    });
    service.install();
    // `install` starts the lazy EventBus import without awaiting it.
    await vi.waitFor(() => expect(EventBus.listenerCount(AppEvents.ENTITY_DAMAGED)).toBe(1));
    const api = testWindow.__pmdTestApi;
    if (!api) throw new Error('Test API was not installed');
    const log = (key: string) => messages.update(m => [...m, { key, turn: 0 } as TurnMessage]);
    return { api, service, engine, log };
}

describe('__pmdTestApi.combatTrace (doc 55 §6.1)', () => {
    it('records the number the scene draws: data.damage, never the HP lost', async () => {
        const { api, service, engine } = await setup([]);
        service.registerTurnEngine(engine);
        vi.spyOn(Date, 'now').mockReturnValue(1_000);

        // A Lv 7 Wingull with 23 HP takes a 112: the screen says 112.
        EventBus.emit(AppEvents.ENTITY_DAMAGED, { entityId: 'enemy-3', damage: 112, remainingHp: 0 });
        // A thrown item's number lands on impact, so that is its `at`.
        EventBus.emit(AppEvents.ENTITY_DAMAGED, {
            entityId: 'enemy-4',
            damage: 6,
            remainingHp: 10,
            visualDelayMs: 250,
            replicated: true,
        });

        expect(api.combatTrace().labels).toEqual([
            { entityId: 'enemy-3', damage: 112, at: 1_000 },
            { entityId: 'enemy-4', damage: 6, at: 1_250 },
        ]);
    });

    it('draws nothing for a hit of 0, so records nothing', async () => {
        const { api, service, engine } = await setup([]);
        service.registerTurnEngine(engine);
        EventBus.emit(AppEvents.ENTITY_DAMAGED, { entityId: 'enemy-3', damage: 0, remainingHp: 9 });
        expect(api.combatTrace().labels).toEqual([]);
    });

    it('keeps a body standing at 0 HP, marked not alive', async () => {
        const { api, service, engine } = await setup([
            { id: 'enemy-0', x: 1, y: 1, hp: 9 },
            { id: 'enemy-1', x: 2, y: 1, hp: 0 },
        ]);
        service.registerTurnEngine(engine);
        expect(api.combatTrace().enemies).toEqual([
            { id: 'enemy-0', hp: 9, alive: true },
            { id: 'enemy-1', hp: 0, alive: false },
        ]);
    });

    it('starts over on every floor: labels and log lines alike', async () => {
        const { api, service, engine, log } = await setup([]);
        service.registerTurnEngine(engine);
        log('dungeon.log.combat.used-move');
        EventBus.emit(AppEvents.ENTITY_DAMAGED, { entityId: 'enemy-0', damage: 5, remainingHp: 4 });
        expect(api.combatTrace().log).toEqual(['dungeon.log.combat.used-move']);
        expect(api.combatTrace().labels).toHaveLength(1);

        // The next floor's engine registers; the run's log carries on.
        service.registerTurnEngine(undefined);
        service.registerTurnEngine(engine);
        log('dungeon.log.combat.fainted');
        expect(api.combatTrace().log).toEqual(['dungeon.log.combat.fainted']);
        expect(api.combatTrace().labels).toEqual([]);
    });

    it('reads the whole log when a new run reset it after the floor registered', async () => {
        const { api, service, engine, log } = await setup([]);
        log('dungeon.log.combat.used-move');
        log('dungeon.log.combat.fainted');
        service.registerTurnEngine(engine);
        // `startDungeon` empties the store's log.
        (service as unknown as { store: { messages: { set(v: TurnMessage[]): void } } }).store.messages.set([]);
        log('dungeon.log.combat.missed');
        expect(api.combatTrace().log).toEqual(['dungeon.log.combat.missed']);
    });

    it('is an empty trace with no floor live', async () => {
        const { api } = await setup([]);
        expect(api.combatTrace()).toEqual({ labels: [], log: [], enemies: [] });
    });
});
