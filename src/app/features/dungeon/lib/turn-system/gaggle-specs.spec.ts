import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed from the one shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { EnemyAI } from './enemy-ai';
import { StatusEngine } from './status-engine';
import { createEntityStats } from './entity-stats-factory';
import { DecoyEntity } from './decoy-entity';
import { RemotePeerEntity, applyCombatSheet, applyPeerPresenceToMirror } from './remote-peer-entity';
import { parsePresence } from '../../../multiplayer/lib/parse';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { getItemDef } from '../../../../shared/config/item-registry';
import { pushLog } from '../../../../../testing/log-text';
import type { DungeonEntity, EntityAction, TurnEngineContext } from './entity-types';

/**
 * Gaggle Specs (a lookalike, doc 06 §3.12, #6643): foes go after the
 * Pokémon holding it before anyone else. `EnemyAI.findTarget` ranks a
 * holder below a decoy and above every plain target, never sees an
 * Invisible one, and reads the item through `heldBonuses`, so Klutz turns
 * it off.
 *
 * The board: a foe at (5,2) facing west, a teammate right below it at
 * (5,3), and the leader three tiles west at (2,2). Tackle reaches only the
 * tile beside the foe, so a foe that went for the teammate attacks DOWN, and
 * one drawn to the leader steps LEFT toward it instead.
 */

const GAGGLE = 'gaggle_specs';

function makeEntity(
    overrides: Partial<DungeonEntity> & Pick<DungeonEntity, 'id' | 'speciesName'>,
): DungeonEntity {
    return {
        pokemonId: '0000',
        position: { x: 1, y: 1 },
        direction: 'right',
        stats: createEntityStats(overrides.speciesName, 20),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...overrides,
    };
}

/** One open room holding `entities`, with a real StatusEngine behind the status hooks. */
function makeContext(entities: DungeonEntity[]): { context: TurnEngineContext; statusEngine: StatusEngine } {
    const messages: string[] = [];
    const statusEngine = new StatusEngine(() => 0.5);
    const context: TurnEngineContext = {
        enemyMovePicker: 'tuned',
        getEntityAt: pos => entities.find(e => e.stats.hp > 0 && e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        getRoomIndex: () => 1,
        getWeather: () => null,
        getEntitiesById: id => entities.find(e => e.id === id),
        getAllCombatants: () => entities.filter(e => e.stats.hp > 0 && !e.isDecoy),
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        applyStatusToEntity: (target, status, source, data) =>
            statusEngine.apply(target, status, pushLog(messages), source, data),
        cureAfflictions: (target, addMessage) => statusEngine.cureAfflictions(target, addMessage ?? pushLog(messages)),
        cureStatusOnEntity: (target, status) => statusEngine.cure(target, status, pushLog(messages)),
    };
    return { context, statusEngine };
}

function board(extra: DungeonEntity[] = []) {
    const leader = makeEntity({ id: 'leader', speciesName: 'Pikachu', isPlayer: true, position: { x: 2, y: 2 } });
    const ally = makeEntity({ id: 'ally', speciesName: 'Bulbasaur', isAlly: true, position: { x: 5, y: 3 } });
    const foe = makeEntity({ id: 'foe', speciesName: 'Rattata', position: { x: 5, y: 2 }, direction: 'left' });
    const entities = [leader, ally, foe, ...extra];
    return { leader, ally, foe, entities, ...makeContext(entities) };
}

/** Where the foe's turn goes: 'down' at the teammate, 'left' toward the leader. */
function heading(foe: DungeonEntity, context: TurnEngineContext): EntityAction {
    setGameplayRng(() => 0.5);
    return EnemyAI.decide(foe, context);
}

const AT_TEAMMATE = { type: 'attack', direction: 'down' };
const TOWARD_LEADER = { type: 'move', direction: 'left' };

afterEach(() => resetGameplayRng());

describe('Gaggle Specs: foes target the holder first', () => {
    it('is the registry row this reads', () => {
        expect(getItemDef(GAGGLE)?.held).toEqual({ foesTargetFirst: true });
    });

    it('a foe leaves the teammate beside it for the holder three tiles off', () => {
        const plain = board();
        expect(heading(plain.foe, plain.context)).toMatchObject(AT_TEAMMATE);

        const held = board();
        held.leader.heldItem = GAGGLE;
        expect(heading(held.foe, held.context)).toMatchObject(TOWARD_LEADER);
    });

    it('a holder the foe cannot see draws nothing', () => {
        const { leader, foe, context, statusEngine } = board();
        leader.heldItem = GAGGLE;
        statusEngine.apply(leader, 'invisible');
        expect(heading(foe, context)).toMatchObject(AT_TEAMMATE);
    });

    it('Klutz turns it off: the holder still holds the Specs, and they do nothing', () => {
        const { leader, foe, context } = board();
        leader.heldItem = GAGGLE;
        leader.stats.ability = 'Klutz';
        expect(heading(foe, context)).toMatchObject(AT_TEAMMATE);
        expect(leader.heldItem).toBe(GAGGLE);
    });

    describe('a decoy still wins over the holder', () => {
        it('a decoy body', () => {
            // The holder right beside the foe, a decoy two tiles below it.
            const decoy = new DecoyEntity('decoy-ally', true, { x: 5, y: 4 }, 20);
            const { leader, ally, foe, context } = board([decoy]);
            ally.position = { x: 9, y: 9 };
            leader.position = { x: 4, y: 2 };
            leader.heldItem = GAGGLE;
            expect(heading(foe, context)).toMatchObject({ type: 'move', direction: 'down' });
        });

        it('a Follow Me holder', () => {
            const { leader, ally, foe, context, statusEngine } = board();
            ally.position = { x: 5, y: 5 };
            statusEngine.apply(ally, 'followMe');
            leader.position = { x: 4, y: 2 };
            leader.heldItem = GAGGLE;
            expect(heading(foe, context)).toMatchObject({ type: 'move', direction: 'down' });
        });
    });

    it('on the floor host, a party peer holding it counts once its combat sheet names the item', () => {
        const mirror = new RemotePeerEntity('bbb-peer', 'Pikachu', 20, { x: 2, y: 2 });
        const { leader, foe, context } = board([mirror]);
        leader.position = { x: 9, y: 9 };
        expect(heading(foe, context)).toMatchObject(AT_TEAMMATE);

        applyCombatSheet(mirror, { heldItem: GAGGLE });
        expect(mirror.heldItem).toBe(GAGGLE);
        expect(heading(foe, context)).toMatchObject(TOWARD_LEADER);
    });

    describe('on the floor host, presence names the item before any combat sheet', () => {
        /** A peer's heartbeat as the wire carries it, parsed as the host's session does. */
        const heartbeat = (extra: Record<string, unknown> = {}) => {
            const parsed = parsePresence({
                name: 'Bill', species: 'Pikachu', badge: '', floor: 1, hp: 30, maxHp: 30, x: 2, y: 2, ...extra,
            });
            if (!parsed) throw new Error('the heartbeat should parse');
            return parsed;
        };

        it('a mirror of a peer holding Gaggle Specs is the target on the first turn', () => {
            const mirror = new RemotePeerEntity('bbb-peer', 'Pikachu', 20, { x: 2, y: 2 });
            const { leader, foe, context } = board([mirror]);
            leader.position = { x: 9, y: 9 };
            expect(context.getTurnNumber()).toBe(1);

            applyPeerPresenceToMirror(mirror, heartbeat({ hi: GAGGLE }));
            expect(mirror.heldItem).toBe(GAGGLE);
            expect(heading(foe, context)).toMatchObject(TOWARD_LEADER);
        });

        it("'' takes it away, and an older peer's heartbeat without the field keeps the mirror's", () => {
            const mirror = new RemotePeerEntity('bbb-peer', 'Pikachu', 20, { x: 2, y: 2 });
            const { leader, foe, context } = board([mirror]);
            leader.position = { x: 9, y: 9 };

            applyPeerPresenceToMirror(mirror, heartbeat({ hi: GAGGLE }));
            const older = heartbeat();
            expect(older).not.toHaveProperty('hi');
            applyPeerPresenceToMirror(mirror, older);
            expect(heading(foe, context)).toMatchObject(TOWARD_LEADER);

            applyPeerPresenceToMirror(mirror, heartbeat({ hi: '' }));
            expect(mirror.heldItem).toBeNull();
            expect(heading(foe, context)).toMatchObject(AT_TEAMMATE);
        });
    });
});
