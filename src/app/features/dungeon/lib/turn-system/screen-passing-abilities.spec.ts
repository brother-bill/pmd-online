import { vi } from 'vitest';

// Same reason as ability-behaviour.spec.ts: EventBus wraps a Phaser emitter
// and the real bundle cannot boot under jsdom.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { StatusEngine, hasStatus, mistBlocksStatDrop, screenScalarFor, statusRefused } from './status-engine';
import { abilityBypassesScreens, abilityPassesGuard } from './ability-engine';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { createEntityStats } from './entity-stats-factory';
import { EntityGrid } from './entity-grid';
import { TurnEngine } from './turn-engine';
import type { CombatAction, DungeonEntity, EntityStatus, TurnEngineContext } from './entity-types';
import type { StatusType } from '../../../../shared/types/status';
import { pushLog } from '../../../../../testing/log-text';

/**
 * Past the screens (#6486, part 2): Infiltrator, Unseen Fist and Screen
 * Cleaner, each through the real `CombatResolver` / `StatusEngine` /
 * `TurnEngine` so the predicate is proved ASKED, not only right
 * (`ability-behaviour.spec.ts`'s rule).
 */

/** Math.random pinned to 0.5: a 90-accuracy move hits, no crit at the base rate. */
const PINNED_RANDOM = 0.5;

function makeEntity(
    overrides: Partial<DungeonEntity> & Pick<DungeonEntity, 'id' | 'speciesName'>,
): DungeonEntity {
    return {
        pokemonId: '0000',
        position: { x: 1, y: 1 },
        direction: 'right',
        stats: createEntityStats(overrides.speciesName, 20),
        moves: ['Tackle'],
        statuses: [],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...overrides,
    };
}

function setOnlyAbility(e: DungeonEntity, ability: string): void {
    e.stats.ability = ability;
    delete e.stats.secondAbility;
}

/** The leader, facing right into the foe beside it. */
function hero(speciesName: string, ability = 'Run Away'): DungeonEntity {
    const e = makeEntity({ id: 'hero', speciesName, position: { x: 1, y: 1 }, isPlayer: true });
    setOnlyAbility(e, ability);
    return e;
}

/** A sturdy foe beside the leader, holding the given states. */
function foe(speciesName: string, statuses: EntityStatus[] = []): DungeonEntity {
    const e = makeEntity({ id: 'enemy-1', speciesName, position: { x: 2, y: 1 }, statuses });
    setOnlyAbility(e, 'Run Away');
    e.stats.hp = e.stats.maxHp = 400;
    return e;
}

function state(type: StatusType, moveName?: string): EntityStatus {
    return { type, turnsLeft: 5, ...(moveName ? { data: { moveName } } : {}) };
}

function makeContext(entities: DungeonEntity[]) {
    const messages: string[] = [];
    const statusEngine = new StatusEngine(() => PINNED_RANDOM);
    const context: TurnEngineContext = {
        getEntityAt: pos => entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'enemy',
        getWeather: () => null,
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        getAllAllies: () => entities.filter(e => e.isAlly),
        getAllEnemies: () => entities.filter(e => !e.isAlly && !e.isPlayer),
        getTeamLeader: () => entities.find(e => e.isPlayer),
        applyStatusToEntity: (target, status, source, data) =>
            statusEngine.apply(target, status, pushLog(messages), source, data),
    };
    return { context, messages };
}

/** One action by `attacker` at the foe beside it; the HP it took off. */
function strike(attacker: DungeonEntity, target: DungeonEntity, action: CombatAction): { lost: number; messages: string[] } {
    const ctx = makeContext([attacker, target]);
    const before = target.stats.hp;
    CombatResolver.resolve(attacker, action, ctx.context);
    return { lost: before - target.stats.hp, messages: ctx.messages };
}

const cast = (moveName: string): CombatAction => ({ type: 'attack', moveName });

beforeEach(() => setGameplayRng(() => PINNED_RANDOM));
afterEach(() => resetGameplayRng());

describe('Infiltrator: past Reflect, Light Screen, Safeguard and Mist', () => {
    it('reads only another body as passable, and only with the ability', () => {
        const noibat = hero('Noibat', 'Infiltrator');
        const target = foe('Geodude');
        expect(abilityBypassesScreens(noibat, target)).toBe(true);
        expect(abilityBypassesScreens(noibat, noibat)).toBe(false);
        expect(abilityBypassesScreens(undefined, target)).toBe(false);
        expect(abilityBypassesScreens(hero('Noibat'), target)).toBe(false);
    });

    it('lands a full Tackle through Reflect, where anyone else is softened', () => {
        const open = strike(hero('Noibat'), foe('Geodude'), cast('Tackle')).lost;
        const softened = strike(hero('Noibat'), foe('Geodude', [state('reflect')]), cast('Tackle'));
        const infiltrated = strike(hero('Noibat', 'Infiltrator'), foe('Geodude', [state('reflect')]), cast('Tackle'));
        expect(softened.lost).toBeLessThan(open);
        expect(infiltrated.lost).toBe(open);
        expect(softened.messages.some(line => /Reflect/.test(line))).toBe(true);
        expect(infiltrated.messages.some(line => /Reflect/.test(line))).toBe(false);
    });

    it('passes Light Screen for a special move, and the AI and the wiki read it the same way', () => {
        const screened = foe('Geodude', [state('lightScreen')]);
        expect(screenScalarFor(screened, 'Special', hero('Noibat'))).toBeLessThan(1);
        expect(screenScalarFor(screened, 'Special', hero('Noibat', 'Infiltrator'))).toBe(1);
        const open = strike(hero('Noibat'), foe('Geodude'), cast('Gust')).lost;
        expect(strike(hero('Noibat', 'Infiltrator'), foe('Geodude', [state('lightScreen')]), cast('Gust')).lost).toBe(open);
    });

    it('paralyzes through Safeguard, which still stops anyone else', () => {
        const guarded = foe('Geodude', [state('safeguard')]);
        strike(hero('Pikachu'), guarded, cast('Thunder Wave'));
        expect(hasStatus(guarded, 'paralysis')).toBe(false);

        const infiltrated = foe('Geodude', [state('safeguard')]);
        strike(hero('Pikachu', 'Infiltrator'), infiltrated, cast('Thunder Wave'));
        expect(hasStatus(infiltrated, 'paralysis')).toBe(true);
    });

    it('never passes a Safeguard for the holder itself', () => {
        const noibat = hero('Noibat', 'Infiltrator');
        noibat.statuses = [state('safeguard')];
        expect(statusRefused(noibat, 'paralysis', noibat)).toBe(true);
    });

    it('lowers a stat through Mist, which still stops anyone else', () => {
        const misted = foe('Geodude', [state('mist')]);
        const atk = misted.stats.statStages.atk;
        strike(hero('Noibat'), misted, cast('Growl'));
        expect(misted.stats.statStages.atk).toBe(atk);

        const infiltrated = foe('Geodude', [state('mist')]);
        strike(hero('Noibat', 'Infiltrator'), infiltrated, cast('Growl'));
        expect(infiltrated.stats.statStages.atk).toBeLessThan(atk);
        expect(mistBlocksStatDrop(infiltrated, hero('Noibat', 'Infiltrator'))).toBe(false);
    });

    it('is switched off by Gastro Acid like any ability', () => {
        const noibat = hero('Noibat', 'Infiltrator');
        noibat.statuses = [state('gastroAcid')];
        const open = strike(hero('Noibat'), foe('Geodude', [state('reflect')]), cast('Tackle')).lost;
        expect(strike(noibat, foe('Geodude', [state('reflect')]), cast('Tackle')).lost).toBe(open);
    });
});

describe('Unseen Fist: contact moves through the guards', () => {
    it('reads contact, the ability and Max Guard', () => {
        const fist = hero('Machop', 'Unseen Fist');
        expect(abilityPassesGuard(fist, true, 'Protect')).toBe(true);
        expect(abilityPassesGuard(fist, true, undefined)).toBe(true);
        expect(abilityPassesGuard(fist, false, 'Protect')).toBe(false);
        expect(abilityPassesGuard(fist, true, 'Max Guard')).toBe(false);
        expect(abilityPassesGuard(hero('Machop'), true, 'Protect')).toBe(false);
    });

    it('lands a contact move and the regular attack on a Protect holder', () => {
        for (const action of [cast('Tackle'), { type: 'attack' } as CombatAction]) {
            expect(strike(hero('Machop'), foe('Geodude', [state('protect', 'Protect')]), action).lost).toBe(0);
            expect(strike(hero('Machop', 'Unseen Fist'), foe('Geodude', [state('protect', 'Protect')]), action).lost).toBeGreaterThan(0);
        }
    });

    it('goes through a team guard too', () => {
        // Mat Block turns away every damaging move, Tackle included.
        const fist = hero('Machop', 'Unseen Fist');
        const guarded = foe('Geodude', [state('matBlock', 'Mat Block')]);
        expect(strike(hero('Machop'), foe('Geodude', [state('matBlock', 'Mat Block')]), cast('Tackle')).lost).toBe(0);
        expect(strike(fist, guarded, cast('Tackle')).lost).toBeGreaterThan(0);
    });

    it('is still stopped by a move that makes no contact', () => {
        expect(strike(hero('Machop', 'Unseen Fist'), foe('Geodude', [state('protect', 'Protect')]), cast('Ember')).lost).toBe(0);
    });

    it('is still stopped by Max Guard', () => {
        expect(strike(hero('Machop', 'Unseen Fist'), foe('Geodude', [state('protect', 'Max Guard')]), cast('Tackle')).lost).toBe(0);
    });

    it('takes no punishment from a shield it broke through', () => {
        const plain = hero('Machop');
        const plainHp = plain.stats.hp;
        strike(plain, foe('Geodude', [state('protect', 'Spiky Shield')]), cast('Tackle'));
        expect(plain.stats.hp).toBeLessThan(plainHp);

        const fist = hero('Machop', 'Unseen Fist');
        const fistHp = fist.stats.hp;
        expect(strike(fist, foe('Geodude', [state('protect', 'Spiky Shield')]), cast('Tackle')).lost).toBeGreaterThan(0);
        expect(fist.stats.hp).toBe(fistHp);
    });
});

describe('Screen Cleaner: the screens come down as it arrives', () => {
    function body(id: string, x: number, over: Partial<DungeonEntity> = {}): DungeonEntity {
        return makeEntity({ id, speciesName: 'Rattata', position: { x, y: 5 }, ...over });
    }

    function makeEngine(allyAbility = 'Run Away') {
        const messages: string[] = [];
        const store = { syncEntities: () => undefined, addMessage: pushLog(messages) };
        const grid = new EntityGrid();
        const leader = body('player', 1, { isPlayer: true, statuses: [state('reflect'), state('safeguard')] });
        const ally = body('partner', 2, { isAlly: true, speciesName: 'Mr. Mime', statuses: [state('lightScreen')] });
        ally.stats = createEntityStats('Mr. Mime', 20);
        setOnlyAbility(ally, allyAbility);
        grid.add(leader);
        grid.add(ally);
        const floor = { getTileAt: (x: number, y: number) => (x >= 0 && y >= 0 && x < 20 && y < 20 ? { type: 2 } : null) };
        const engine = new TurnEngine(store as never, grid, floor as never, leader as never, {} as never);
        (engine as never as { running: boolean }).running = true;
        const wild = body('enemy-0', 8, { statuses: [state('reflect')] });
        engine.setEnemies([wild]);
        const enterFloor = () =>
            (engine as unknown as { applyScreenCleaner(arrivals: DungeonEntity[]): void }).applyScreenCleaner([leader, ally, wild]);
        return { engine, leader, ally, wild, messages, enterFloor };
    }

    it('ends Reflect and Light Screen on both sides when a floor begins with it there', () => {
        const { leader, ally, wild, messages, enterFloor } = makeEngine('Screen Cleaner');
        enterFloor();
        for (const entity of [leader, ally, wild]) {
            expect(hasStatus(entity, 'reflect'), entity.id).toBe(false);
            expect(hasStatus(entity, 'lightScreen'), entity.id).toBe(false);
        }
        // Safeguard is not a screen.
        expect(hasStatus(leader, 'safeguard')).toBe(true);
        expect(messages.filter(line => /Screen Cleaner/.test(line))).toHaveLength(1);
    });

    it('does nothing, and says nothing, with no holder on the floor', () => {
        const { leader, ally, messages, enterFloor } = makeEngine();
        enterFloor();
        expect(hasStatus(leader, 'reflect')).toBe(true);
        expect(hasStatus(ally, 'lightScreen')).toBe(true);
        expect(messages).toEqual([]);
    });

    it('says nothing when there was no screen to end', () => {
        const { leader, ally, wild, messages, enterFloor } = makeEngine('Screen Cleaner');
        for (const entity of [leader, ally, wild]) entity.statuses = [];
        enterFloor();
        expect(messages).toEqual([]);
    });

    it('clears them when a holder spawns partway through the floor', () => {
        const { engine, leader, ally, messages } = makeEngine();
        const rime = body('enemy-1', 12, { speciesName: 'Mr. Rime' });
        rime.stats = createEntityStats('Mr. Rime', 20);
        setOnlyAbility(rime, 'Screen Cleaner');
        expect(engine.addEnemy(rime)).toBe(true);
        expect(hasStatus(leader, 'reflect')).toBe(false);
        expect(hasStatus(ally, 'lightScreen')).toBe(false);
        expect(messages.filter(line => /Screen Cleaner/.test(line))).toHaveLength(1);
    });
});
