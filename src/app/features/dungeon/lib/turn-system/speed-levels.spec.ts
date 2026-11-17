import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { createEntityStats } from './entity-stats-factory';
import type { DamageTrace, DungeonEntity, TurnEngineContext } from './entity-types';
import { logTexts, pushLog } from '../../../../../testing/log-text';
import type { LogLine } from '../../../../shared/lib/log-line/log-line';

function makeEntity(
    overrides: Partial<DungeonEntity> & Pick<DungeonEntity, 'id' | 'speciesName'>,
): DungeonEntity {
    return {
        pokemonId: '0000',
        position: { x: 1, y: 1 },
        direction: 'right',
        stats: createEntityStats(overrides.speciesName, 5),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...overrides,
    };
}

function makeContext(entities: DungeonEntity[]) {
    const messages: string[] = [];
    const traces: DamageTrace[] = [];
    const context: TurnEngineContext = {
        getEntityAt: pos =>
            entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'enemy',
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        addDamageTrace: trace => void traces.push(trace),
        applyStatusToEntity: () => true,
    };
    return { context, messages };
}

/** String Shot at point-blank: attacker faces the target one tile right. */
function castStringShot(attacker: DungeonEntity, context: TurnEngineContext) {
    return CombatResolver.resolve(
        attacker,
        { type: 'attack', moveName: 'String Shot' },
        context,
    );
}

describe('speed levels (slows really cost actions per turn)', () => {
    beforeEach(() => {
        // Pin all rolls mid-range: accuracy checks pass, no crits
        setGameplayRng(() => 0.5);
    });

    afterEach(() => {
        resetGameplayRng();
    });

    it('String Shot drops the target to half speed (travelSpeed 0.5)', () => {
        const silcoon = makeEntity({ id: 'p', speciesName: 'Silcoon', isPlayer: true });
        const raikou = makeEntity({
            id: 'e',
            speciesName: 'Raikou',
            position: { x: 2, y: 1 },
        });
        const { context, messages } = makeContext([silcoon, raikou]);

        castStringShot(silcoon, context);

        expect(raikou.stats.travelSpeed).toBe(0.5);
        expect(messages.join(' ')).toMatch(/slowed down/i);
    });

    it('repeat slows floor at 0.5 and say so instead of stacking', () => {
        const silcoon = makeEntity({ id: 'p', speciesName: 'Silcoon', isPlayer: true });
        const raikou = makeEntity({
            id: 'e',
            speciesName: 'Raikou',
            position: { x: 2, y: 1 },
        });
        const { context, messages } = makeContext([silcoon, raikou]);

        castStringShot(silcoon, context);
        castStringShot(silcoon, context);

        expect(raikou.stats.travelSpeed).toBe(0.5);
        expect(messages.join(' ')).toMatch(/can't get any slower/i);
    });

    it('a slow strips a speed boost one level at a time (2 → 1 → 0.5)', () => {
        const silcoon = makeEntity({ id: 'p', speciesName: 'Silcoon', isPlayer: true });
        const raikou = makeEntity({
            id: 'e',
            speciesName: 'Raikou',
            position: { x: 2, y: 1 },
        });
        raikou.stats.travelSpeed = 2; // pre-boosted (Agility)
        const { context } = makeContext([silcoon, raikou]);

        castStringShot(silcoon, context);
        expect(raikou.stats.travelSpeed).toBe(1);
        castStringShot(silcoon, context);
        expect(raikou.stats.travelSpeed).toBe(0.5);
    });

    it('Agility raises the caster one level per cast, capped at 4', () => {
        const pikachu = makeEntity({ id: 'p', speciesName: 'Pikachu', isPlayer: true });
        const { context, messages } = makeContext([pikachu]);

        for (let i = 0; i < 5; i++) {
            CombatResolver.resolve(pikachu, { type: 'attack', moveName: 'Agility' }, context);
        }

        expect(pikachu.stats.travelSpeed).toBe(4);
        expect(messages.join(' ')).toMatch(/can't get any faster/i);
    });

    it('MP replication: a peer-inflicted speed delta steps travelSpeed on this client', () => {
        // Non-host String Shot arrives as an enemyEffect boosts delta —
        // it must move travelSpeed (what the host's turn loop reads),
        // not the vestigial statStages.speed
        const raikou = makeEntity({ id: 'e', speciesName: 'Raikou' });
        const messages: LogLine[] = [];

        CombatResolver.applyStatStageDeltas(raikou, { speed: -1 }, messages);

        expect(raikou.stats.travelSpeed).toBe(0.5);
        expect(logTexts(messages).join(' ')).toMatch(/slowed down/i);
    });

    it('MP replication: non-speed deltas still step the 0–20 stages', () => {
        const raikou = makeEntity({ id: 'e', speciesName: 'Raikou' });
        const before = raikou.stats.statStages.atk;

        CombatResolver.applyStatStageDeltas(raikou, { atk: -2 }, []);

        expect(raikou.stats.statStages.atk).toBe(before - 2);
        expect(raikou.stats.travelSpeed).toBe(1);
    });

    it('a speed-up lifts a slowed target back to normal first (0.5 → 1)', () => {
        const pikachu = makeEntity({ id: 'p', speciesName: 'Pikachu', isPlayer: true });
        pikachu.stats.travelSpeed = 0.5;
        const { context } = makeContext([pikachu]);

        CombatResolver.resolve(pikachu, { type: 'attack', moveName: 'Agility' }, context);

        expect(pikachu.stats.travelSpeed).toBe(1);
    });
});
