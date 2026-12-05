import { vi } from 'vitest';

// The resolver's EventBus wraps a Phaser emitter; the shared stub, never an inline one.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { createEntityStats } from './entity-stats-factory';
import { StatusEngine, hasStatus } from './status-engine';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { pushLog } from '../../../../../testing/log-text';
import { BALANCE } from '../../../../shared/config/balance.config';
import {
    EOS_CRINGE_MOVES,
    EOS_CRINGE_PERCENT,
    getMoveMechanics,
    pmdGenerations,
} from '../../../../shared/lib/pokemon-data';
import type { StatusType } from '../../../../shared/types/status';
import { PMD_MOVE_DATA } from '../../../../shared/lib/pokemon-data/pmd-move-data.generated';
import { setGameplayRng } from '../../../../shared/lib/util/rng';

/**
 * Cringe at the dungeon's chance (parent #5461, report 1: "Fake Out cringes
 * 100% of the time and stunlocks players").
 *
 * The dex gives Fake Out a 100% flinch, because mainline only lets it work
 * on the user's first turn out, and that rule never runs here. Cringe lasts
 * one turn and can be laid again on the next, so a faster Fake Out user kept
 * its target cringed for good. Every flinch move EoS has now rolls EoS's own
 * chance (`EOS_CRINGE_PERCENT` in `move-rules/flinch.ts`, the ROM's
 * constants), and one it never had is held to `BALANCE.nonEosCringeChanceCap`.
 * Combat reads each chance off the move's mechanics profile.
 *
 * The strikes are the real `CombatResolver.resolve` with the gameplay RNG
 * pinned (the `damage-calculator.engine.spec.ts` pattern) and a real
 * `StatusEngine` behind `applyStatusToEntity`. Pinned at `r`, every draw is
 * `r`: the strike hits when `r` is under the move's accuracy, is critical
 * under the critical rate (0.12), and each secondary lands when `r` is under
 * its chance. Each pin below sits a hair either side of a chance and well
 * clear of the critical rate, so only the secondary's verdict moves.
 */

const EPSILON = 0.001;
const FAKE_OUT_EOS = 0.35;

function body(id: string, species: string, x: number, flags: Partial<DungeonEntity> = {}): DungeonEntity {
    const stats = createEntityStats(species, 20);
    // No ability unless a test gives one: Serene Grace, Shield Dust or a
    // contact reaction would move the draw this spec is about.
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

function board(target: DungeonEntity) {
    const attacker = body('attacker', 'Meowth', 1, { isPlayer: true });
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
    return { attacker, engine, context };
}

/** One strike with every draw pinned at `r`: whether the target is left cringing. */
function cringesAt(moveName: string, r: number, target = body('target', 'Rattata', 2)): boolean {
    const { attacker, context } = board(target);
    setGameplayRng(() => r);
    const [result] = CombatResolver.resolve(attacker, { type: 'attack', moveName }, context);
    expect(result?.hit).toBe(true);
    return hasStatus(target, 'cringe');
}

/** The profile's chance, 0 to 1, for the move's effect that lays `lays` (`null`: a stat change). */
function effectChance(moveId: string, lays: StatusType | null): number {
    const effect = getMoveMechanics(moveId).effects.find(candidate => candidate.lays === lays);
    expect(effect, `${moveId} has an effect laying ${lays}`).toBeDefined();
    return effect?.chance ?? NaN;
}

/** Every move whose dex secondaries include a flinch, with that secondary's dex chance. */
function dexFlinchMoves(): Map<string, number> {
    const found = new Map<string, number>();
    for (const move of pmdGenerations.get(9).moves) {
        const flinch = move.secondaries?.find(s => s.volatileStatus === 'flinch');
        if (flinch) found.set(move.id, flinch.chance ?? 100);
    }
    return found;
}

describe('cringe chances: the table', () => {
    it('gives every dex flinch move that EoS has its EoS chance, and holds the rest to the cap', () => {
        const dex = dexFlinchMoves();
        // EoS's moves are the ones with an EoS PP row (pmd-move-data.generated.ts).
        const inEos = [...dex.keys()].filter(id => id in PMD_MOVE_DATA).sort();
        expect(inEos).toEqual([...EOS_CRINGE_MOVES].sort());
        for (const [id, dexPercent] of dex) {
            const chance = effectChance(id, 'cringe');
            if (id in PMD_MOVE_DATA) {
                expect(chance * 100).toBeCloseTo(EOS_CRINGE_PERCENT[id] ?? NaN);
            } else {
                expect(chance).toBe(Math.min(dexPercent / 100, BALANCE.nonEosCringeChanceCap));
            }
        }
    });

    it('caps at the highest ordinary EoS chance, so Fake Out is the only move above it', () => {
        const ordinary = EOS_CRINGE_MOVES.filter(id => id !== 'fakeout').map(id => EOS_CRINGE_PERCENT[id] ?? 0);
        expect(Math.max(...ordinary) / 100).toBe(BALANCE.nonEosCringeChanceCap);
        expect(effectChance('fakeout', 'cringe')).toBe(FAKE_OUT_EOS);
    });

    it("keeps each of a fang's two effects apart: two EoS chances, from two constants", () => {
        expect(effectChance('firefang', 'cringe')).toBe(0.25); // FIRE_FANG_CRINGE_CHANCE
        expect(effectChance('firefang', 'burn')).toBe(0.25); // FLARE_BLITZ_BURN_CHANCE, which it shares
        expect(effectChance('icefang', 'freeze')).toBe(0.15); // ICE_FANG_FREEZE_CHANCE, not the dex's 10
    });

    it('leaves a secondary that lays no status (a stat change) at the dex chance', () => {
        expect(effectChance('triplearrows', null)).toBe(0.5);
    });
});

describe('cringe chances: real strikes', () => {
    it("Fake Out cringes just under EoS's 35% and not just over it", () => {
        expect(cringesAt('Fake Out', FAKE_OUT_EOS - EPSILON)).toBe(true);
        expect(cringesAt('Fake Out', FAKE_OUT_EOS + EPSILON)).toBe(false);
    });

    it('a non-EoS move the dex gives a 100% flinch is held to the cap', () => {
        const cap = BALANCE.nonEosCringeChanceCap;
        expect(dexFlinchMoves().get('upperhand')).toBe(100);
        expect(cringesAt('Upper Hand', cap - EPSILON)).toBe(true);
        expect(cringesAt('Upper Hand', cap + EPSILON)).toBe(false);
    });

    it('a Fake Out user striking every turn does not keep its target cringed', () => {
        const target = body('target', 'Rattata', 2);
        const { attacker, engine, context } = board(target);
        setGameplayRng(() => FAKE_OUT_EOS + EPSILON);
        for (let turn = 0; turn < 8; turn++) {
            const [result] = CombatResolver.resolve(attacker, { type: 'attack', moveName: 'Fake Out' }, context);
            expect(result?.hit).toBe(true);
            // The target's own turn, right after the strike.
            expect(engine.canAct(target)).toBe(true);
        }
    });

    it('Inner Focus and a Twist Band still refuse the cringe a plain target takes', () => {
        const r = 0.2; // under Fake Out's chance, over the critical rate
        expect(cringesAt('Fake Out', r)).toBe(true);

        const focused = body('target', 'Rattata', 2);
        focused.stats.ability = 'Inner Focus';
        expect(cringesAt('Fake Out', r, focused)).toBe(false);

        const banded = body('target', 'Rattata', 2, { heldItem: 'twist_band' });
        expect(cringesAt('Fake Out', r, banded)).toBe(false);
    });
});
