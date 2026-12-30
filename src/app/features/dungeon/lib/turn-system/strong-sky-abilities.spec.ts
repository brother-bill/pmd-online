import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter; the package comes from the one
// shared factory (see `src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PMD_ABILITY_EFFECTS } from '../../../../shared/lib/pokemon-data/pmd-ability-effects';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { pushLogKeys } from '../../../../../testing/log-text';
import { abilitySmotheredType, resolveFloorWeatherSetter } from './ability-engine';
import { allyDamageOptions } from './ally-move-scoring';
import { castFails, smotheredBySky } from './cast-fails';
import { CombatResolver } from './combat-resolver';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, TurnEngineContext } from './entity-types';

/**
 * Primordial Sea and Desolate Land (doc 109 §5), Primal Kyogre's and Primal
 * Groudon's: rain and sun as a floor begins, and while the holder stands under
 * that sky a damaging Fire or Water move fails on both sides.
 */

type Side = 'player' | 'ally' | 'foe';

function body(id: string, species: string, x: number, side: Side, ability?: string): DungeonEntity {
    const stats = createEntityStats(species, 40);
    if (ability) {
        stats.ability = ability;
        delete stats.secondAbility;
    }
    stats.maxHp = stats.hp = 900;
    return {
        id,
        speciesName: species,
        pokemonId: '0000',
        position: { x, y: 1 },
        direction: side === 'foe' ? 'left' : 'right',
        stats,
        moves: ['Ember', 'Water Gun', 'Tackle'],
        statuses: [],
        isPlayer: side === 'player',
        isAlly: side === 'ally',
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

function board(bodies: DungeonEntity[], weather: string | null) {
    const keys: string[] = [];
    const context = {
        getEntityAt: (pos: { x: number; y: number }) =>
            bodies.find(b => b.stats.hp > 0 && b.position.x === pos.x && b.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: (pos: { x: number; y: number }) => pos.x >= 0 && pos.y >= 0 && pos.x < 12 && pos.y < 12,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        addMessage: pushLogKeys(keys),
        removeEntity: () => undefined,
        getEntitiesById: (id: string) => bodies.find(b => b.id === id),
        getAllEnemies: () => bodies.filter(b => !b.isPlayer && !b.isAlly),
        getAllAllies: () => bodies.filter(b => b.isAlly),
        getTeamLeader: () => bodies.find(b => b.isPlayer),
        getAllCombatants: () => bodies,
        getFloorBodies: () => bodies,
        getRoomIndex: () => 0,
        getWeather: () => weather,
        notifyEntityDamaged: () => undefined,
    } as unknown as TurnEngineContext;
    return { context, keys };
}

/** Each ability with its holder, its sky, the type it puts out, and the one it does not. */
const CASES = [
    ['Primordial Sea', 'Kyogre-Primal', 'rain', 'Ember', 'Water Gun', 'dungeon.log.combat.smothered-rain'],
    ['Desolate Land', 'Groudon-Primal', 'sunny', 'Water Gun', 'Ember', 'dungeon.log.combat.smothered-sun'],
] as const;

beforeEach(() => setGameplayRng(() => 0.5));
afterEach(() => resetGameplayRng());

describe.each(CASES)('%s', (ability, holder, sky, smothered, spared, line) => {
    const use = (user: DungeonEntity, move: string, context: TurnEngineContext) =>
        CombatResolver.resolve(user, { type: 'attack', moveName: move, direction: user.direction }, context);

    it('is what its Primal form has in the dex, and brings its sky as a floor begins', () => {
        const primal = body('player', holder, 1, 'player');
        expect(primal.stats.ability).toBe(ability);
        expect(PMD_ABILITY_EFFECTS[ability].name).toBe(ability);
        expect(resolveFloorWeatherSetter([primal])).toBe(sky === 'sunny' ? 'sun' : 'rain');
    });

    it('puts out the damaging move of its type, whoever uses it, and says why', () => {
        const primal = body('player', holder, 1, 'player');
        const foe = body('enemy-1', 'Mew', 2, 'foe');
        const { context, keys } = board([primal, foe], sky);
        for (const user of [foe, primal]) {
            const [hit] = use(user, smothered, context);
            expect(hit).toMatchObject({ hit: false, damage: 0 });
        }
        expect(keys.filter(key => key === line)).toHaveLength(2);
        expect(use(foe, spared, context)[0].damage).toBeGreaterThan(0);
        expect(use(foe, 'Tackle', context)[0].damage).toBeGreaterThan(0);
    });

    it('stops with the holder, and under any other sky', () => {
        const primal = body('player', holder, 1, 'player');
        const foe = body('enemy-1', 'Mew', 2, 'foe');
        const bodies = [primal, foe];
        expect(castFails(foe, smothered, board(bodies, sky).context)).toBe(true);
        for (const other of [null, 'hail', sky === 'rain' ? 'sunny' : 'rain']) {
            expect(castFails(foe, smothered, board(bodies, other).context)).toBe(false);
        }
        primal.stats.hp = 0;
        expect(abilitySmotheredType(bodies, sky)).toBeUndefined();
        expect(castFails(foe, smothered, board(bodies, sky).context)).toBe(false);
    });

    it('is a choice no partner makes', () => {
        const primal = body('player', holder, 9, 'player');
        const ally = body('ally-1', 'Mew', 1, 'ally');
        const foe = body('enemy-1', 'Mew', 2, 'foe');
        const { context } = board([primal, ally, foe], sky);
        const chosen = allyDamageOptions(ally, context, () => false).map(option => option.moveName);
        expect(chosen).toContain(spared);
        expect(chosen).not.toContain(smothered);
    });

    it('leaves a status move of the type alone', () => {
        const primal = body('player', holder, 1, 'player');
        const { context } = board([primal], sky);
        const status = smothered === 'Ember' ? 'Will-O-Wisp' : 'Withdraw';
        expect(smotheredBySky(primal, status, context)).toBeUndefined();
    });
});

it('Weather Ball is Fire in the sun, so Desolate Land lets it through, and Water in the rain', () => {
    const groudon = body('player', 'Groudon-Primal', 1, 'player');
    const kyogre = body('player', 'Kyogre-Primal', 1, 'player');
    expect(castFails(groudon, 'Weather Ball', board([groudon], 'sunny').context)).toBe(false);
    expect(castFails(kyogre, 'Weather Ball', board([kyogre], 'rain').context)).toBe(false);
});
