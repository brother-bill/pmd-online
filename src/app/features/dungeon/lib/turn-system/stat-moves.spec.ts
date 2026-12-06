import { vi } from 'vitest';

// The resolver's EventBus wraps a Phaser emitter; the shared stub, never an inline one.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { createEntityStats } from './entity-stats-factory';
import { StatusEngine } from './status-engine';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { pushLog } from '../../../../../testing/log-text';
import { BALANCE } from '../../../../shared/config/balance.config';
import { EOS_STAT_STAGES, getMoveMechanics } from '../../../../shared/lib/pokemon-data';
import { DEFAULT_PMD_STAT_STAGES } from '../../../../shared/lib/pokemon-data/pmd-types';
import { setGameplayRng } from '../../../../shared/lib/util/rng';

/**
 * Stat moves at Explorers of Sky's own count (doc 83 §3.10 and §4.9, parent
 * #5461). EoS adds a move's stages straight onto the 0 to 20 scale, so its
 * Swords Dance is +2 steps and its Growl −1, where the dex's stages doubled
 * made them +4 and −2. A move EoS never had is one step a mainline stage,
 * held to EoS's cap (`BALANCE.nonEosStages`). A damaging move's stage side
 * effect rolls EoS's chance (Crunch 20%, Ancient Power 20%) for EoS's stat
 * and count (`EOS_STAT_STAGES` in `move-rules/stat-stages.ts`).
 *
 * The strikes are the real `CombatResolver.resolve` with the gameplay RNG
 * pinned (`cringe-moves.spec.ts`'s pattern). Pinned at `r`, every draw is
 * `r`: the strike hits when `r` is under its accuracy, is critical under the
 * critical rate (0.12), and each secondary lands when `r` is under its
 * chance. Each pin sits a hair either side of a chance and clear of the
 * critical rate, so only the side effect's verdict moves.
 */

const EPSILON = 0.001;
const NEUTRAL = DEFAULT_PMD_STAT_STAGES.atk;

function body(id: string, species: string, x: number, flags: Partial<DungeonEntity> = {}): DungeonEntity {
    const stats = createEntityStats(species, 20);
    // No ability: Simple, Contrary, Clear Body or Serene Grace would move the
    // number this spec is about.
    stats.ability = undefined;
    stats.maxHp = stats.hp = 999;
    return {
        id,
        speciesName: species,
        pokemonId: '0000',
        position: { x, y: 1 },
        direction: 'right',
        stats,
        statuses: [],
        moves: [],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...flags,
    };
}

function board(targetSpecies: string) {
    const attacker = body('attacker', 'Meowth', 1, { isPlayer: true });
    const target = body('target', targetSpecies, 2);
    const entities = [attacker, target];
    const engine = new StatusEngine(() => 0.5);
    const messages: string[] = [];
    const context: TurnEngineContext = {
        getEntityAt: pos => entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        getEntitiesById: id => entities.find(e => e.id === id),
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        applyStatusToEntity: (who, status, source, data) =>
            engine.apply(who, status, pushLog(messages), source, data),
    };
    return { attacker, target, context };
}

/** One use of `moveName` with every draw pinned at `r`, from a fresh board. */
function use(moveName: string, r = 0.5, targetSpecies = 'Rattata') {
    const world = board(targetSpecies);
    setGameplayRng(() => r);
    const [result] = CombatResolver.resolve(world.attacker, { type: 'attack', moveName }, world.context);
    return { ...world, result };
}

/** The stat stages away from neutral, as steps. Speed (a travel level) is not among them. */
function offNeutral(entity: DungeonEntity): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [stat, value] of Object.entries(entity.stats.statStages)) {
        if (stat === 'speed') continue;
        const delta = value - NEUTRAL;
        if (delta !== 0) out[stat] = delta;
    }
    return out;
}

describe('stat moves: an EoS move takes EoS’s own count', () => {
    it('Swords Dance raises Attack two steps, not four', () => {
        const { attacker } = use('Swords Dance');
        expect(offNeutral(attacker)).toEqual({ atk: 2 });
    });

    it('Growl lowers Attack one step, and Screech (an EoS multiplier move) keeps the dex doubled', () => {
        expect(offNeutral(use('Growl').target)).toEqual({ atk: -1 });
        expect(offNeutral(use('Leer').target)).toEqual({ def: -1 });
        expect(offNeutral(use('Screech').target)).toEqual({ def: -2 * BALANCE.pmdStagesPerMainlineStage });
    });

    it("Tail Glow and Metal Sound play EoS's count where the dex's differs", () => {
        expect(offNeutral(use('Tail Glow').attacker)).toEqual({ spAtk: 2 });
        expect(offNeutral(use('Metal Sound').target)).toEqual({ spDef: -3 });
    });

    it('Agility moves one travel level, as every speed change does', () => {
        const { attacker } = use('Agility');
        expect(attacker.stats.travelSpeed).toBe(2);
        expect(offNeutral(attacker)).toEqual({});
    });
});

describe('stat moves: a booster EoS never had is held to the cap', () => {
    const { singleStatCap, multiStatCap } = BALANCE.nonEosStages;

    it('Shell Smash raises each of its stats one step and still pays its defenses', () => {
        const { attacker } = use('Shell Smash');
        expect(multiStatCap).toBe(1);
        expect(offNeutral(attacker)).toEqual({ atk: multiStatCap, spAtk: multiStatCap, def: -1, spDef: -1 });
        expect(attacker.stats.travelSpeed).toBe(2);
    });

    it('Quiver Dance, Coil and Victory Dance raise each stat one step', () => {
        expect(offNeutral(use('Quiver Dance').attacker)).toEqual({ spAtk: 1, spDef: 1 });
        expect(offNeutral(use('Coil').attacker)).toEqual({ atk: 1, def: 1, accuracy: 1 });
        expect(offNeutral(use('Victory Dance').attacker)).toEqual({ atk: 1, def: 1 });
    });

    it('Cotton Guard, one stat raised three mainline stages, stops at the single-stat cap', () => {
        expect(offNeutral(use('Cotton Guard').attacker)).toEqual({ def: singleStatCap });
    });

    it("the cap reaches every listed booster's resolved stages", () => {
        const listed = [
            'Shell Smash', 'Quiver Dance', 'No Retreat', 'Clangorous Soul', 'Fillet Away',
            'Coil', 'Shift Gear', 'Victory Dance', 'Tidy Up',
        ];
        for (const name of listed) {
            const mechanics = getMoveMechanics(name);
            expect(mechanics.sources.boosts, name).toBe('rule');
            const raises = Object.values(mechanics.boosts ?? {}).filter(change => change > 0);
            expect(raises.length, name).toBeGreaterThan(1);
            for (const change of raises) expect(change, name).toBeLessThanOrEqual(multiStatCap);
        }
    });
});

describe('stat moves: a side effect rolls EoS’s chance for EoS’s stages', () => {
    const percent = (id: string): number => (EOS_STAT_STAGES[id]?.effect?.percent ?? NaN) / 100;

    it("Crunch lowers Defense one step just under EoS's 20% and not just over it", () => {
        const chance = percent('crunch');
        expect(chance).toBe(0.2);
        const under = use('Crunch', chance - EPSILON);
        expect(under.result?.hit).toBe(true);
        expect(offNeutral(under.target)).toEqual({ def: -1 });
        const over = use('Crunch', chance + EPSILON);
        expect(over.result?.hit).toBe(true);
        expect(offNeutral(over.target)).toEqual({});
    });

    it("Psychic and Shadow Ball lower Sp. Def at EoS's 20%, not the dex's 10%", () => {
        for (const name of ['Psychic', 'Shadow Ball']) {
            // Zubat: Rattata is Normal, and Shadow Ball does not touch it.
            const { target, result } = use(name, 0.2 - EPSILON, 'Zubat');
            expect(result?.hit, name).toBe(true);
            expect(offNeutral(target), name).toEqual({ spDef: -1 });
        }
    });

    it("Ancient Power raises every stat of its user one step at EoS's 20%", () => {
        const chance = percent('ancientpower');
        const under = use('Ancient Power', chance - EPSILON);
        expect(offNeutral(under.attacker)).toEqual({ atk: 1, def: 1, spAtk: 1, spDef: 1 });
        expect(under.attacker.stats.travelSpeed).toBe(2);
        const over = use('Ancient Power', chance + EPSILON);
        expect(offNeutral(over.attacker)).toEqual({});
    });

    it("a non-EoS side effect keeps the dex's chance, its stages one step a stage under the cap", () => {
        // Lumina Crash: 100% Sp. Def −2 mainline, one stat, so −2 steps.
        expect(offNeutral(use('Lumina Crash', 0.5).target)).toEqual({ spDef: -2 });
        // Power-Up Punch: 100% Attack +1 on the user.
        expect(offNeutral(use('Power-Up Punch', 0.5).attacker)).toEqual({ atk: 1 });
    });
});
