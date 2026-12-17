import { vi } from 'vitest';

// EventBus wraps a Phaser emitter and the real bundle cannot boot under jsdom.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { PMD_ABILITY_EFFECTS } from '../../../../shared/lib/pokemon-data/pmd-ability-effects';
import { calcAbilityOf, explainPMDDamage, isCalcAbility, type PMDDamageModifierId } from '../../../../shared/lib/pokemon-data/pmd-damage';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { pushLog } from '../../../../../testing/log-text';
import {
    abilityFieldAurasAround,
    abilityTeamGuardsAround,
    abilityTeamPowerAround,
    activeAbilities,
    withAbilitiesSuppressed,
} from './ability-engine';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { strikeDamageContext } from './strike-inputs';

/**
 * Damage auras and the damage-only rows (#6486, part 20). Battery, Power
 * Spot and Friend Guard reach the holder's teammates within the team
 * abilities' reach; Dark Aura, Fairy Aura, Aura Break and the Ruin four act
 * on every hit whose user or target stands within
 * `BALANCE.abilities.fieldAuraRadius` tiles of the holder. Each is a
 * pmd-damage step off the names the strike's context carries.
 */

const LEVEL = 30;
const TUNING = BALANCE.abilities;

function body(id: string, species: string, x: number, abilities: string[], flags: Partial<DungeonEntity> = {}): DungeonEntity {
    const stats = createEntityStats(species, LEVEL);
    stats.ability = abilities[0];
    if (abilities[1]) stats.secondAbility = abilities[1];
    else delete stats.secondAbility;
    stats.maxHp = stats.hp = 400;
    return {
        id,
        speciesName: species,
        pokemonId: '0000',
        position: { x, y: 1 },
        direction: 'right',
        stats,
        moves: ['Tackle'],
        statuses: [],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...flags,
    };
}

function world(entities: DungeonEntity[]): TurnEngineContext {
    const messages: string[] = [];
    return {
        getEntityAt: pos => entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        getWeather: () => null,
        getFloorConditions: () => [],
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        getAllAllies: () => entities.filter(e => e.isAlly),
        getAllEnemies: () => entities.filter(e => !e.isAlly && !e.isPlayer),
        getTeamLeader: () => entities.find(e => e.isPlayer),
        getFloorBodies: () => entities,
    };
}

const AURA_STEPS: readonly PMDDamageModifierId[] = ['team-power', 'friend-guard', 'type-aura', 'aura-break', 'ruin'];

/** The damage-aura steps of one hit, as the strike would roll it, in trace order. */
function auraSteps(attacker: DungeonEntity, target: DungeonEntity, moveName: string, bodies: DungeonEntity[], typeless = false) {
    const context = strikeDamageContext(attacker, target, moveName, {}, world(bodies), false, typeless);
    const { trace } = explainPMDDamage(attacker.speciesName, target.speciesName, moveName, context);
    return trace.modifiers.filter(modifier => AURA_STEPS.includes(modifier.id));
}

/** The number the 16 rolls spread around, for one strike on this board. */
function middle(attacker: DungeonEntity, target: DungeonEntity, moveName: string, bodies: DungeonEntity[]): number {
    const context = strikeDamageContext(attacker, target, moveName, {}, world(bodies), false);
    return explainPMDDamage(attacker.speciesName, target.speciesName, moveName, context).trace.beforeSpread ?? 0;
}

const leader = (x = 1, abilities = ['Static']) => body('player', 'Pikachu', x, abilities, { isPlayer: true });
const ally = (id: string, species: string, x: number, abilities: string[]) => body(id, species, x, abilities, { isAlly: true });
const foe = (id: string, species: string, x: number, abilities: string[]) => body(id, species, x, abilities);

beforeEach(() => setGameplayRng(() => 0.5));
afterEach(() => resetGameplayRng());

describe('the rows', () => {
    it.each([
        ['Battery', { kind: 'teamPower', scalar: TUNING.batterySpecialScalar, special: true }],
        ['Power Spot', { kind: 'teamPower', scalar: TUNING.powerSpotScalar }],
        ['Friend Guard', { kind: 'teamDamageScalar', scalar: TUNING.friendGuardScalar }],
        ['Dark Aura', { kind: 'typeAura', type: 'Dark', scalar: TUNING.typeAuraScalar }],
        ['Fairy Aura', { kind: 'typeAura', type: 'Fairy', scalar: TUNING.typeAuraScalar }],
        ['Aura Break', { kind: 'auraBreak', scalar: TUNING.auraBreakScalar }],
        ['Beads of Ruin', { kind: 'ruin', stat: 'spd', scalar: TUNING.ruinStatScalar }],
        ['Sword of Ruin', { kind: 'ruin', stat: 'def', scalar: TUNING.ruinStatScalar }],
        ['Tablets of Ruin', { kind: 'ruin', stat: 'atk', scalar: TUNING.ruinStatScalar }],
        ['Vessel of Ruin', { kind: 'ruin', stat: 'spa', scalar: TUNING.ruinStatScalar }],
    ] as const)('%s is a pmd-damage step off its tuned number, never the calculator’s', (name, mechanic) => {
        expect(PMD_ABILITY_EFFECTS[name]?.mechanic).toEqual(mechanic);
        expect(isCalcAbility(name)).toBe(false);
        // Not even as the last resort for a body whose abilities are all applied by hand.
        expect(calcAbilityOf([name], 'attacker')).toBeUndefined();
    });

    it('Prism Armor and Shadow Shield stay the calculator’s; Teravolt and Turboblaze are Mold Breaker', () => {
        for (const name of ['Prism Armor', 'Shadow Shield']) {
            expect(PMD_ABILITY_EFFECTS[name]?.mechanic, name).toEqual({ kind: 'smogonDamage' });
            expect(isCalcAbility(name), name).toBe(true);
        }
        for (const name of ['Teravolt', 'Turboblaze']) {
            expect(PMD_ABILITY_EFFECTS[name]?.mechanic, name).toEqual({ kind: 'moldBreaker' });
            const holder = body('enemy-1', name === 'Teravolt' ? 'Zekrom' : 'Reshiram', 1, [name]);
            const target = leader(2, ['Sturdy']);
            expect(withAbilitiesSuppressed(holder, target, () => activeAbilities(target), 'Dragon Claw'), name).toEqual([]);
            expect(activeAbilities(target)).toEqual(['Sturdy']);
        }
    });
});

describe('Battery and Power Spot: a teammate’s hit', () => {
    it('Battery powers a nearby teammate’s special move, never a physical one or its own', () => {
        const charjabug = ally('ally-1', 'Charjabug', 2, ['Battery']);
        const attacker = leader(1);
        const target = foe('enemy-1', 'Rattata', 0, ['Run Away']);
        const bodies = [attacker, charjabug, target];
        expect(auraSteps(attacker, target, 'Thunder Shock', bodies)).toMatchObject([
            { id: 'team-power', factor: TUNING.batterySpecialScalar, about: { ability: 'Battery', side: 'attacker' } },
        ]);
        expect(middle(attacker, target, 'Thunder Shock', bodies) / middle(attacker, target, 'Thunder Shock', [attacker, target]))
            .toBeCloseTo(TUNING.batterySpecialScalar, 9);
        expect(auraSteps(attacker, target, 'Tackle', bodies)).toEqual([]);
        // Its own special move: the holder powers the team around it.
        expect(auraSteps(charjabug, target, 'Thunder Shock', bodies)).toEqual([]);
    });

    it('reaches only within the team abilities’ reach, and only its own side', () => {
        const attacker = leader(1);
        const target = foe('enemy-1', 'Rattata', 0, ['Run Away']);
        const far = ally('ally-1', 'Charjabug', 1 + TUNING.teamAbilityRadius + 1, ['Battery']);
        expect(abilityTeamPowerAround(attacker, [attacker, far, target])).toEqual([]);
        const near = ally('ally-1', 'Charjabug', 1 + TUNING.teamAbilityRadius, ['Battery']);
        expect(abilityTeamPowerAround(attacker, [attacker, near, target])).toEqual(['Battery']);
        // A wild Charjabug next to the leader is no teammate of its.
        const wild = foe('enemy-2', 'Charjabug', 2, ['Battery']);
        expect(abilityTeamPowerAround(attacker, [attacker, wild, target])).toEqual([]);
        // But it powers the wild Rattata beside it.
        expect(abilityTeamPowerAround(target, [attacker, foe('enemy-2', 'Charjabug', -1, ['Battery']), target])).toEqual(['Battery']);
    });

    it('Power Spot powers a nearby teammate’s every hit, its regular attack included; two do not stack', () => {
        const attacker = leader(1);
        const target = foe('enemy-1', 'Rattata', 0, ['Run Away']);
        const spot = ally('ally-1', 'Stonjourner', 2, ['Power Spot']);
        for (const move of ['Tackle', 'Thunder Shock']) {
            expect(auraSteps(attacker, target, move, [attacker, spot, target]), move)
                .toMatchObject([{ id: 'team-power', factor: TUNING.powerSpotScalar, about: { ability: 'Power Spot' } }]);
        }
        expect(auraSteps(attacker, target, 'Tackle', [attacker, spot, target], true)).toMatchObject([{ id: 'team-power' }]);
        const second = ally('ally-2', 'Stonjourner', 3, ['Power Spot']);
        expect(auraSteps(attacker, target, 'Tackle', [attacker, spot, second, target])).toHaveLength(1);
    });
});

describe('Friend Guard: a hit on a teammate', () => {
    it('softens a hit on a nearby teammate, not one on itself', () => {
        const maushold = ally('ally-1', 'Maushold', 2, ['Friend Guard']);
        const target = leader(1);
        const attacker = foe('enemy-1', 'Rattata', 0, ['Run Away']);
        const bodies = [attacker, target, maushold];
        expect(auraSteps(attacker, target, 'Tackle', bodies)).toMatchObject([
            { id: 'friend-guard', factor: TUNING.friendGuardScalar, about: { ability: 'Friend Guard', side: 'defender' } },
        ]);
        expect(middle(attacker, target, 'Tackle', bodies) / middle(attacker, target, 'Tackle', [attacker, target]))
            .toBeCloseTo(TUNING.friendGuardScalar, 9);
        expect(auraSteps(attacker, maushold, 'Tackle', bodies)).toEqual([]);
    });

    it('a Mold Breaker walks past it', () => {
        const maushold = ally('ally-1', 'Maushold', 2, ['Friend Guard']);
        const target = leader(1);
        const breaker = foe('enemy-1', 'Pinsir', 0, ['Mold Breaker']);
        expect(abilityTeamGuardsAround(breaker, target, [breaker, target, maushold])).toEqual([]);
        const teravolt = foe('enemy-1', 'Zekrom', 0, ['Teravolt']);
        expect(abilityTeamGuardsAround(teravolt, target, [teravolt, target, maushold])).toEqual([]);
        const plain = foe('enemy-1', 'Rattata', 0, ['Run Away']);
        expect(abilityTeamGuardsAround(plain, target, [plain, target, maushold])).toEqual(['Friend Guard']);
    });
});

describe('Dark Aura, Fairy Aura and Aura Break: every hit in reach', () => {
    const RADIUS = TUNING.fieldAuraRadius;

    it('a bystander’s Dark Aura powers a Dark move whose user is in reach, on either side', () => {
        const attacker = leader(1);
        const target = foe('enemy-1', 'Rattata', 2, ['Run Away']);
        const yveltal = foe('enemy-2', 'Yveltal', 1 + RADIUS, ['Dark Aura']);
        const bodies = [attacker, target, yveltal];
        expect(auraSteps(attacker, target, 'Bite', bodies)).toMatchObject([
            { id: 'type-aura', factor: TUNING.typeAuraScalar, about: { ability: 'Dark Aura' } },
        ]);
        expect(middle(attacker, target, 'Bite', bodies) / middle(attacker, target, 'Bite', [attacker, target]))
            .toBeCloseTo(TUNING.typeAuraScalar, 9);
        // Not a move of another type, nor the typeless regular attack.
        expect(auraSteps(attacker, target, 'Tackle', bodies)).toEqual([]);
        expect(auraSteps(attacker, target, 'Tackle', bodies, true)).toEqual([]);
    });

    it('reaches a hit when its user or its target is within reach, and not beyond', () => {
        const attacker = leader(1);
        const target = foe('enemy-1', 'Rattata', 2, ['Run Away']);
        const beyond = foe('enemy-2', 'Yveltal', 2 + RADIUS + 1, ['Dark Aura']);
        expect(abilityFieldAurasAround(attacker, target, [attacker, target, beyond])).toEqual([]);
        const byTarget = foe('enemy-2', 'Yveltal', 2 + RADIUS, ['Dark Aura']);
        expect(abilityFieldAurasAround(attacker, target, [attacker, target, byTarget])).toEqual(['Dark Aura']);
        // A fainted holder reaches nothing.
        byTarget.stats.hp = 0;
        expect(abilityFieldAurasAround(attacker, target, [attacker, target, byTarget])).toEqual([]);
    });

    it('the holder’s own hits and the hits on it are always in reach', () => {
        const xerneas = body('player', 'Xerneas', 1, ['Fairy Aura'], { isPlayer: true });
        const target = foe('enemy-1', 'Rattata', 9, ['Run Away']);
        expect(auraSteps(xerneas, target, 'Moonblast', [xerneas, target])).toMatchObject([{ id: 'type-aura', about: { ability: 'Fairy Aura' } }]);
        expect(auraSteps(target, xerneas, 'Moonblast', [xerneas, target])).toMatchObject([{ id: 'type-aura' }]);
    });

    it('Aura Break in reach turns an aura around, and alone does nothing', () => {
        const attacker = leader(1);
        const target = foe('enemy-1', 'Rattata', 2, ['Run Away']);
        const yveltal = foe('enemy-2', 'Yveltal', 3, ['Dark Aura']);
        const zygarde = foe('enemy-3', 'Zygarde', 4, ['Aura Break']);
        expect(auraSteps(attacker, target, 'Bite', [attacker, target, yveltal, zygarde])).toMatchObject([
            { id: 'aura-break', factor: TUNING.auraBreakScalar, about: { ability: 'Dark Aura' } },
        ]);
        expect(auraSteps(attacker, target, 'Bite', [attacker, target, zygarde])).toEqual([]);
        // Two Dark Auras do not stack.
        const second = foe('enemy-4', 'Yveltal', 0, ['Dark Aura']);
        expect(auraSteps(attacker, target, 'Bite', [attacker, target, yveltal, second])).toHaveLength(1);
    });
});

describe('the Ruin four: the stat a hit reads', () => {
    it('Sword of Ruin lowers the Defense a physical hit strikes, so it lands harder', () => {
        const attacker = leader(1);
        const target = foe('enemy-1', 'Rattata', 2, ['Run Away']);
        const chienPao = foe('enemy-2', 'Chien-Pao', 3, ['Sword of Ruin']);
        const [step] = auraSteps(attacker, target, 'Tackle', [attacker, target, chienPao]);
        expect(step).toMatchObject({ id: 'ruin', about: { ability: 'Sword of Ruin', side: 'defender', stat: 'def' } });
        expect(step?.factor).toBeCloseTo(1 / TUNING.ruinStatScalar, 12);
        // A special move strikes Special Defense.
        expect(auraSteps(attacker, target, 'Thunder Shock', [attacker, target, chienPao])).toEqual([]);
        // A target with Sword of Ruin too keeps its Defense.
        target.stats.ability = 'Sword of Ruin';
        expect(auraSteps(attacker, target, 'Tackle', [attacker, target, chienPao])).toEqual([]);
    });

    it('Tablets of Ruin lowers the Attack a hit strikes with: the user’s, or Foul Play’s target’s', () => {
        const attacker = leader(1);
        const target = foe('enemy-1', 'Rattata', 2, ['Run Away']);
        const woChien = foe('enemy-2', 'Wo-Chien', 3, ['Tablets of Ruin']);
        const bodies = [attacker, target, woChien];
        expect(auraSteps(attacker, target, 'Tackle', bodies)).toMatchObject([
            { id: 'ruin', factor: TUNING.ruinStatScalar, about: { side: 'attacker', stat: 'atk' } },
        ]);
        // The regular attack strikes with Attack too.
        expect(auraSteps(attacker, target, 'Tackle', bodies, true)).toMatchObject([{ id: 'ruin', about: { stat: 'atk' } }]);
        expect(auraSteps(attacker, target, 'Foul Play', bodies)).toMatchObject([{ id: 'ruin', about: { side: 'defender', stat: 'atk' } }]);
    });

    it('Vessel and Beads of Ruin read a special move’s two stats, and the holder’s own hits', () => {
        const tingLu = body('player', 'Ting-Lu', 1, ['Vessel of Ruin'], { isPlayer: true });
        const target = foe('enemy-1', 'Pikachu', 2, ['Static']);
        // Ting-Lu keeps its own Special Attack; Pikachu's on Ting-Lu is lowered.
        expect(auraSteps(tingLu, target, 'Thunder Shock', [tingLu, target])).toEqual([]);
        expect(auraSteps(target, tingLu, 'Thunder Shock', [tingLu, target])).toMatchObject([
            { id: 'ruin', factor: TUNING.ruinStatScalar, about: { ability: 'Vessel of Ruin', side: 'attacker', stat: 'spa' } },
        ]);
        const chiYu = body('player', 'Chi-Yu', 1, ['Beads of Ruin'], { isPlayer: true });
        expect(auraSteps(chiYu, target, 'Ember', [chiYu, target])).toMatchObject([
            { id: 'ruin', about: { ability: 'Beads of Ruin', side: 'defender', stat: 'spd' } },
        ]);
    });
});

describe('the strike context', () => {
    it('names nothing new when nothing is in reach, so every other strike is what it was', () => {
        const attacker = leader(1);
        const target = foe('enemy-1', 'Rattata', 2, ['Run Away']);
        const context = strikeDamageContext(attacker, target, 'Tackle', {}, world([attacker, target]), false);
        for (const key of ['attackerTeamAbilities', 'defenderTeamAbilities', 'fieldAbilities']) expect(key in context, key).toBe(false);
    });

    it('names each in reach once', () => {
        const attacker = leader(1);
        const target = foe('enemy-1', 'Rattata', 2, ['Run Away']);
        const bodies = [
            attacker, target,
            ally('ally-1', 'Charjabug', 0, ['Battery']),
            foe('enemy-2', 'Maushold', 3, ['Friend Guard']),
            foe('enemy-3', 'Yveltal', 4, ['Dark Aura']),
            foe('enemy-4', 'Yveltal', 5, ['Dark Aura']),
        ];
        expect(strikeDamageContext(attacker, target, 'Bite', {}, world(bodies), false)).toMatchObject({
            attackerTeamAbilities: ['Battery'],
            defenderTeamAbilities: ['Friend Guard'],
            fieldAbilities: ['Dark Aura'],
        });
    });
});
