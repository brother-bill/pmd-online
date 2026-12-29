import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { PLAY_HIT_CAUSES, PLAY_TRAPS, type PlayRunMessage } from '@singularity/pmd-contracts';
import { playHit } from '../../../../core/services/play-numbers/play-hit';
import { PLAY_NUMBERS_KEY, readPlayNumbers, settlePlayNumbers } from '../../../../core/services/play-numbers/play-numbers-state';
import { PlayNumbersService, provideRunNotes } from '../../../../core/services/play-numbers/play-numbers.service';
import { TRAP_DEFS, trapDisplayName } from '../../../../shared/config/trap-table';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { CombatResolver } from './combat-resolver';
import { DEFEAT_SOURCE } from './defeat-report';
import { DungeonTurnStore } from './dungeon-turn.store';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity } from './entity-types';
import type { ItemUseHandler } from './item-use-handler';
import { statusNameLine } from './status-engine';
import { TurnEngine } from './turn-engine';
import { DungeonScene } from '../../scenes/dungeon.scene';
import { StrandedDownWatch, PartyDropMemory } from '../coop-downed-exit';
import { DAMAGING_WEATHER } from './weather-rules';

/**
 * What a run's message says of its last hit and its common items (api-time
 * `docs/design/player-numbers.md` §9, step 5), through the game's own bag,
 * engine and store, into the real notes.
 */

const LEADER_NAME = 'Sparky McZap';
const PARTNER_NAME = 'Leafy the Third';

function body(speciesName: string, x: number, y: number, extra: Partial<DungeonEntity> = {}): DungeonEntity {
    return {
        id: speciesName, speciesName, pokemonId: '0001', position: { x, y }, direction: 'right',
        stats: createEntityStats(speciesName, 20), moves: ['Tackle'], isPlayer: false, isAlly: false, statuses: [],
        waitForAction: async () => ({ type: 'wait' as const }), executeAction: async () => undefined, destroy: () => undefined,
        ...extra,
    } as DungeonEntity;
}

function harness(bag: Record<string, number> = {}) {
    TestBed.configureTestingModule({ providers: [provideRunNotes()] });
    const notes = TestBed.inject(PlayNumbersService);
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.setBagCap(20);
    for (const [itemKey, count] of Object.entries(bag)) store.addToInventory(itemKey, count);
    const leader = Object.assign(body('Pikachu', 2, 2, { isPlayer: true, nickname: LEADER_NAME }), { lockInput: vi.fn() });
    const partner = body('Bulbasaur', 2, 4, { isAlly: true, nickname: PARTNER_NAME });
    const foe = body('Kecleon', 4, 2, { direction: 'left', moves: ['Sucker Punch'] });
    const grid = new EntityGrid();
    for (const one of [leader, partner, foe]) grid.add(one);
    const engine = new TurnEngine(store, grid, { getTileAt: () => ({ type: 1, roomIndex: 0 }) } as never, leader as never, {
        getTileStateAt: () => undefined, setItemAt: () => undefined,
    } as never);
    vi.spyOn(engine, 'isWalkable').mockImplementation(at => at.x >= 0 && at.x < 8 && at.y >= 0 && at.y < 8);
    engine.setEnemies([foe]);
    const inside = engine as unknown as {
        running: boolean;
        itemHandler: ItemUseHandler;
        handlePlayerDown(): Promise<boolean>;
        defeatEntity(defeated: DungeonEntity): Promise<void>;
    };
    inside.running = true;
    notes.begin({
        runId: 'run-1', mode: 'expedition', dungeon: 'mt-thunder', seed: 7, floor: 1, boss: false,
        players: 1, team: 2, level: 20, first: true, resumed: false, bag: store.inventory(),
    });
    const fell = () => {
        leader.stats.hp = 3;
        CombatResolver.applyReplicatedHit(foe, leader, 'Sucker Punch', { damage: 84 }, true, engine);
        // A Reviver Seed has stood it up already, inside the hit.
        return leader.stats.hp > 0 ? Promise.resolve(true) : inside.handlePlayerDown();
    };
    /** The one message the run became, and its text as it would be sent. */
    const message = () => {
        const { waiting } = settlePlayNumbers(readPlayNumbers(), Date.now());
        expect(waiting).toHaveLength(1);
        return { ...waiting[0].message, text: JSON.stringify(waiting) } as Omit<PlayRunMessage, 'ago'> & { text: string };
    };
    return { notes, store, leader, partner, foe, engine, inside, items: inside.itemHandler, fell, message };
}

describe('what a run\'s message says of the way it went', () => {
    beforeEach(() => {
        localStorage.clear();
        setGameplayRng(() => 0.5);
    });
    afterEach(() => {
        vi.restoreAllMocks();
        resetGameplayRng();
    });

    describe('the last hit', () => {
        it('is the attacker\'s species and its move, and no nickname is anywhere in the message', async () => {
            const h = harness({ oran_berry: 1 });
            await h.items.useItem('oran_berry', h.leader, h.engine);
            await h.fell();
            const message = h.message();
            expect(message).toMatchObject({ end: 'lost', hit: ['Kecleon', 'Sucker Punch'] });
            for (const name of [LEADER_NAME, PARTNER_NAME]) expect(message.text).not.toContain(name);
        });

        it('is never a nickname, even where a blow is recorded under one', async () => {
            const h = harness();
            h.leader.stats.hp = 3;
            h.engine.recordFatalDamage(h.leader, { source: PARTNER_NAME, move: LEADER_NAME, damage: 9 });
            h.leader.stats.hp = 0;
            await h.inside.handlePlayerDown();
            const message = h.message();
            expect(message.hit).toEqual(['other', 'other']);
            for (const name of [LEADER_NAME, PARTNER_NAME]) expect(message.text).not.toContain(name);
        });

        it('is the wind when the wind blew the team out', () => {
            const h = harness();
            h.store.setEndReason('defeat', null, 'wind');
            h.store.endDungeon();
            expect(h.message()).toMatchObject({ end: 'lost', hit: ['wind'] });
        });

        it('a party that falls together: the blow that put us down turns before, and the defeat dialog still names none', async () => {
            const h = harness();
            h.engine.mpSpectatorDown = () => true;
            expect(await h.fell()).toBe(true);
            expect(h.store.endReason()).toBeNull();
            const scene = Object.assign(Object.create(DungeonScene.prototype), {
                session: { isActive: () => true, peers: () => [{ peerId: 'mate', hp: 0, location: 'dungeon' }] },
                floorSync: { isSparringFloor: () => false, isDownedShared: () => true },
                run: { isActive: () => true, runInstanceId: () => 'run-1' },
                dungeonTurnStore: h.store, turnEngine: h.engine, playerAdapter: h.leader, runNotes: h.notes,
                strandedWatch: new StrandedDownWatch(), partyDrops: new PartyDropMemory(),
            }) as DungeonScene;
            scene['checkStrandedDown']();
            expect(h.store.endReason()).toBe('defeat');
            expect(h.store.fatalDamage()).toBeNull();
            expect(h.message()).toMatchObject({ end: 'lost', hit: ['Kecleon', 'Sucker Punch'] });
        });

        it('every cause the engine records is one the server has a word for', () => {
            const causes = [
                ...Object.values(DEFEAT_SOURCE),
                ...(['poison', 'badPoison', 'burn', 'nightmare', 'curse', 'leechSeed', 'immobilized', 'perishSong',
                    'counter', 'mirrorCoat', 'metalBurst', 'shellTrap'] as const).map(statusNameLine),
                ...DAMAGING_WEATHER.map(weather => ({ key: `dungeon.hud.weather.${weather}` })),
            ];
            for (const source of causes) expect(PLAY_HIT_CAUSES).toContain(playHit({ source })[0]);
            const traps = TRAP_DEFS.filter(({ kind }) => kind === 'trap').map(({ type }) => trapDisplayName(type));
            for (const trap of traps) expect(PLAY_TRAPS).toContain(playHit({ source: trap })[0]);
        });
    });

    describe('common items', () => {
        /** The message once the run is over. */
        const items = (h: ReturnType<typeof harness>) => {
            h.store.setEndReason('escape');
            h.store.endDungeon();
            return h.message().items;
        };

        it('an item used is one count in memory and no storage write', async () => {
            const h = harness({ oran_berry: 3 });
            const count = vi.spyOn(h.notes, 'itemUsed');
            const write = vi.spyOn(Storage.prototype, 'setItem');
            const before = localStorage.getItem(PLAY_NUMBERS_KEY);
            expect(await h.items.useItem('oran_berry', h.leader, h.engine)).toBe(true);
            expect(count.mock.calls).toEqual([['oran_berry']]);
            expect(write).not.toHaveBeenCalled();
            expect(localStorage.getItem(PLAY_NUMBERS_KEY)).toBe(before);
            expect(items(h)).toEqual({ oran_berry: [3, 1] });
        });

        it('a refused use is none', async () => {
            const h = harness({ oran_berry: 1 });
            h.leader.statuses = [{ type: 'muzzled', turnsLeft: 9 }];
            expect(await h.items.useItem('oran_berry', h.leader, h.engine)).toBe(false);
            expect(items(h)).toEqual({ oran_berry: [1, 0] });
        });

        it('throws are counted: at a foe, and past everybody', async () => {
            const h = harness({ gravelerock: 5, sleep_seed: 2, stick: 4 });
            const write = vi.spyOn(Storage.prototype, 'setItem');
            await h.items.throwItem('sleep_seed', h.leader, h.engine);
            await h.items.throwItem('stick', h.leader, h.engine);
            h.leader.direction = 'up';
            await h.items.throwItem('sleep_seed', h.leader, h.engine);
            h.leader.direction = 'right';
            await h.items.throwItem('gravelerock', h.leader, h.engine);
            expect(write).not.toHaveBeenCalled();
            expect(items(h)).toEqual({ sleep_seed: [2, 2], gravelerock: [5, 1] });
        });

        it('a throw the floor host refused is taken back', async () => {
            const h = harness({ sleep_seed: 1 });
            const send = vi.fn(() => null);
            h.items.partyItemsEnabled = () => true;
            h.items.sendThrow = send;
            await h.items.throwItem('sleep_seed', h.leader, h.engine);
            expect(send).toHaveBeenCalledOnce();
            expect(items(h)).toEqual({ sleep_seed: [1, 0] });
        });

        it('an item a teammate catches is handed on, not used', async () => {
            const h = harness({ apple_red: 2 });
            h.partner.position = { x: 3, y: 2 };
            (h.engine as unknown as { entityGrid: EntityGrid }).entityGrid.add(h.partner);
            await h.items.throwItem('apple_red', h.leader, h.engine);
            expect(items(h)).toEqual({ apple_red: [2, 0] });
        });

        it('Reviver Seeds are counted: the leader\'s, a partner\'s and a fallen teammate\'s', async () => {
            const h = harness({ reviver_seed: 3, max_reviver_seed: 1 });
            const write = vi.spyOn(Storage.prototype, 'setItem');
            expect(await h.fell()).toBe(true);
            expect(h.leader.stats.hp).toBe(h.leader.stats.maxHp);

            h.engine.onConfirmAllyRevive = async () => true;
            h.partner.stats.hp = 0;
            await h.inside.defeatEntity(h.partner);
            expect(h.partner.stats.hp).toBeGreaterThan(0);

            h.store.setDownedTeammates([{ peerId: 'mate', name: 'Vulpix', x: 5, y: 5 }] as never);
            expect(h.items.useReviveOnTeammate('reviver_seed', 'mate', h.engine)).toBe(true);
            expect(await h.fell()).toBe(true);
            expect(write).not.toHaveBeenCalled();
            expect(items(h)).toEqual({ reviver_seed: [3, 3], max_reviver_seed: [1, 1] });
        });
    });
});
