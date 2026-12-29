import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import { enText, esInstant } from '../../../../../testing/en-pack';
import type { DungeonEntity } from './entity-types';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { SEND_HOME_REFUSAL_KEYS, canSendHome, type SendHomeMember, type SendHomeRun } from './send-home';
import { TurnEngine } from './turn-engine';

/** Send home (owner, 2026-12-29): who has the row, and how a member leaves the board. */

const MEMBER: SendHomeMember = { isPlayer: false, isAlly: true, isRosterMember: true, stats: { hp: 5 } };
const RUN: SendHomeRun = { isPit: () => false, isDojo: () => false, isTutorial: () => false, isSeeded: () => false };

describe('who can be sent home', () => {
    it('a member of the player\'s own that is on its feet', () => {
        expect(canSendHome(MEMBER, RUN)).toBe(true);
    });

    it.each<[string, Partial<SendHomeMember>]>([
        ['the leader', { isPlayer: true }],
        ['a story guest or a client', { isRosterMember: undefined }],
        ['another player\'s Pokémon', { isRemotePeer: true }],
        ['one that fainted', { stats: { hp: 0 } }],
    ])('never %s', (_who, over) => {
        expect(canSendHome({ ...MEMBER, ...over }, RUN)).toBe(false);
    });

    it.each(['isPit', 'isDojo', 'isTutorial', 'isSeeded'] as const)('nobody on a run whose team is not the roster\'s (%s)', kind => {
        expect(canSendHome(MEMBER, { ...RUN, [kind]: () => true })).toBe(false);
    });

    it('has a line for every refusal', () => {
        for (const key of Object.values(SEND_HOME_REFUSAL_KEYS)) {
            expect(enText(key)).toBeTruthy();
            expect(esInstant(key)).toBeTruthy();
        }
    });
});

describe('TurnEngine.sendAllyHome', () => {
    function board() {
        const store = { syncEntities: vi.fn(), addMessage: vi.fn(), inventory: () => [], dungeonActive: () => true, isMpPuppet: () => false, currentWeather: () => null };
        const body = (id: string, x: number, over: Partial<DungeonEntity> = {}) => ({
            id, speciesName: 'Pikachu', pokemonId: '0025', position: { x, y: 2 }, direction: 'down', stats: createEntityStats('Pikachu', 20),
            moves: ['Tackle'], isPlayer: false, isAlly: true, statuses: [], destroy: vi.fn(), ...over,
        }) as unknown as DungeonEntity;
        const grid = new EntityGrid();
        const leader = body('player', 1, { isPlayer: true, moves: ['Retaliate'] });
        const mate = body('mate', 2, { isRosterMember: true });
        const guest = body('guest-tangela', 3);
        for (const one of [leader, mate, guest]) grid.add(one);
        const engine = new TurnEngine(store as never, grid, { getTileAt: () => ({ type: 1, roomIndex: 0 }) } as never, leader as never, {} as never);
        return { engine, grid, leader, mate, store };
    }

    it('takes the body off its tile, and no faint is answered', () => {
        const { engine, grid, leader, mate, store } = board();
        const stages = structuredClone(leader.stats.statStages);
        expect(engine.sendAllyHome('mate')).toEqual({ x: 2, y: 2 });
        expect(grid.getAt({ x: 2, y: 2 })).toBeUndefined();
        expect(mate.destroy).toHaveBeenCalledOnce();
        // A round still holding the body reads that before it lets it act
        expect(mate.stats.hp).toBe(0);
        // Retaliate answers a teammate that fainted, and this one did not
        expect(leader.stats.statStages).toEqual(stages);
        expect(store.addMessage).not.toHaveBeenCalled();
        expect(store.syncEntities).toHaveBeenCalled();
    });

    it('leaves the leader and a story guest where they are', () => {
        const { engine, grid } = board();
        expect(engine.sendAllyHome('player')).toBeUndefined();
        expect(engine.sendAllyHome('guest-tangela')).toBeUndefined();
        expect(grid.getAllAllies().map(ally => ally.id).sort()).toEqual(['guest-tangela', 'mate']);
    });
});
