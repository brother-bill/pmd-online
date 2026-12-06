import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { DungeonTurnStore } from './dungeon-turn.store';
import { TurnEngine } from './turn-engine';
import { CombatResolver } from './combat-resolver';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity } from './entity-types';
import { setGameplayRng, resetGameplayRng } from '../../../../shared/lib/util/rng';
import { BALANCE } from '../../../../shared/config/balance.config';
import { logText, logTexts } from '../../../../../testing/log-text';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

function harness() {
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    const player: DungeonEntity = {
        id: 'player', speciesName: 'Pikachu', pokemonId: '0025',
        position: { x: 2, y: 1 }, direction: 'left',
        stats: createEntityStats('Pikachu', 5), moves: ['Tackle'],
        isPlayer: true, isAlly: false, statuses: [],
        waitForAction: async () => ({ type: 'wait' }),
        executeAction: async () => {}, destroy: () => {},
    };
    const adapter = Object.assign(player, { lockInput: vi.fn() });
    const grid = new EntityGrid();
    grid.add(player);
    const engine = new TurnEngine(store, grid, { getTileAt: () => ({ type: 2 }) } as never, adapter as never, {} as never);
    const internals = engine as unknown as {
        handlePlayerDown(): Promise<boolean>;
        processPersonalWorldPhase(): Promise<boolean>;
        applyTrapDamage(target: DungeonEntity, amount: number, type: string): Promise<boolean>;
    };
    const enemy: DungeonEntity = {
        ...player, id: 'enemy-kecleon', speciesName: 'Kecleon',
        stats: createEntityStats('Kecleon', 50), isPlayer: false,
        position: { x: 1, y: 1 }, direction: 'right', moves: ['Sucker Punch'], statuses: [],
    };
    grid.add(enemy);
    return { store, player, engine, internals, enemy };
}

describe('defeat evidence', () => {
    beforeEach(() => setGameplayRng(() => 0.5));
    afterEach(() => resetGameplayRng());

    it('retains the local fatal hit and faint lines before closing the run', async () => {
        const { store, player, engine, internals, enemy } = harness();
        player.stats.hp = 3;
        player.statuses = [{ type: 'paralysis', turnsLeft: 4 }];
        for (let i = 0; i < BALANCE.defeatLogLines + 5; i++) {
            store.addMessage('dungeon.log.combat.critical');
        }
        store.advanceTurn();
        store.addMessage('dungeon.log.item.used', { name: 'Pikachu', item: 'Petrify Orb' });
        const result = CombatResolver.resolve(enemy, { type: 'attack', moveName: 'Sucker Punch' }, engine)[0];
        expect(result.targetDefeated).toBe(true);
        expect(store.dungeonActive()).toBe(true);
        expect(logText(store.messages().at(-1)!)).toBe('Pikachu fainted!');
        await internals.handlePlayerDown();
        expect(store.dungeonActive()).toBe(false);
        expect(store.fatalDamage()).toMatchObject({
            source: 'Kecleon', move: 'Sucker Punch', damage: result.damage, hpBefore: 3,
            statuses: ['paralysis'],
        });
        expect(store.defeatMessages()).toHaveLength(BALANCE.defeatLogLines);
        expect(logTexts(store.defeatMessages())).toContain('Pikachu used the Petrify Orb!');
        expect(logTexts(store.defeatMessages().slice(-5)).join('\n')).toContain(`${result.damage} damage`);
        expect(store.defeatMessages().at(-1)).toEqual({
            key: 'dungeon.log.party.leader-defeated',
            turn: 1,
        });
        const retained = [...store.defeatMessages()];
        store.addMessage('dungeon.log.combat.critical');
        player.statuses.length = 0;
        expect(store.defeatMessages()).toEqual(retained);
        expect(store.fatalDamage()?.statuses).toEqual(['paralysis']);
    });

    it('records host-resolved damage before a replicated hit clears petrification', async () => {
        const { store, player, engine, internals, enemy } = harness();
        player.stats.hp = 12;
        player.statuses = [{ type: 'petrified', turnsLeft: -1 }];
        CombatResolver.applyReplicatedHit(enemy, player, 'Sucker Punch', { damage: 84 }, true, engine);
        await internals.handlePlayerDown();
        expect(store.fatalDamage()).toMatchObject({ source: 'Kecleon', move: 'Sucker Punch', damage: 84, statuses: ['petrified'] });
        expect(logTexts(store.defeatMessages()).some(text => text.includes('84 damage'))).toBe(true);
    });

    it('records a lethal status tick before its status expires', async () => {
        const { store, player, internals } = harness();
        player.stats.hp = 1;
        player.stats.ability = '';
        // A fresh poison: its first beat lands on the first tick (EoS).
        player.statuses = [{ type: 'poison', turnsLeft: 1 }];
        await internals.processPersonalWorldPhase();
        expect(store.fatalDamage()).toMatchObject({ source: { key: 'dungeon.status.name.poison' }, damage: BALANCE.statusDot.poison.damage, statuses: ['poison'] });
        expect(logTexts(store.defeatMessages()).some(text => text.includes('poison hurt'))).toBe(
            true,
        );
    });

    it('replaces a revived attack with the subsequent starvation death', async () => {
        const { store, player, engine, internals, enemy } = harness();
        store.addToInventory('reviver_seed');
        player.stats.hp = 1;
        CombatResolver.applyReplicatedHit(enemy, player, 'Sucker Punch', { damage: 84 }, true, engine);
        expect(player.stats.hp).toBe(player.stats.maxHp);
        expect(store.fatalDamage()).toBeNull();
        player.stats.hp = 1;
        store.depleteBelly(100);
        await internals.processPersonalWorldPhase();
        expect(store.fatalDamage()).toMatchObject({ source: { key: 'story.dungeon.defeat.source.starvation' }, damage: 1, statuses: [] });
    });

    it('records a trap death and resets evidence on a new run or co-op resume', async () => {
        const { store, player, internals } = harness();
        player.stats.hp = 5;
        await internals.applyTrapDamage(player, 20, 'Spike Trap');
        expect(store.fatalDamage()).toMatchObject({ source: 'Spike Trap', damage: 20 });
        expect(logText(store.defeatMessages().at(-1)!)).toContain('sent back');
        store.resumeDungeon();
        expect(store.fatalDamage()).toBeNull();
        expect(store.defeatMessages()).toEqual([]);
        store.setEndReason('defeat');
        store.endDungeon();
        store.startDungeon();
        expect(store.fatalDamage()).toBeNull();
        expect(store.defeatMessages()).toEqual([]);
        expect(store.messages()).toEqual([]);
    });
});
