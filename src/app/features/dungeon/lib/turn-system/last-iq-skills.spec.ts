import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('phaser', async () => (await import('../../../../../testing/phaser.mock')).phaserModuleMock());

import { BALANCE } from '../../../../shared/config/balance.config';
import type { DungeonTurnStore } from './dungeon-turn.store';
import { baseStatTotal, hasIqSkill, listedIqSkills, normalizeIqSkillsOff, unlockedIqSkills } from '../../../../shared/lib/pokemon-data';
import { IQ_SKILL_EFFECTS } from '../../../../shared/lib/pokemon-data/pmd-iq-effects';
import { LAST_IQ_SKILL_ROWS } from '../../../../shared/lib/pokemon-data/pmd-iq';
import { toLogLine, type LogLine, type LogParams } from '../../../../shared/lib/log-line/log-line';
import { setGameplayRng } from '../../../../shared/lib/util/rng';
import { iqSkillsLearned } from '../gummi-feed';
import { describeStatus } from '../status/describe-status';
import { estimateStrike } from './ally-move-scoring';
import { CombatResolver } from './combat-resolver';
import { combatSheetOf } from './combat-sheet';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { ItemUseHandler } from './item-use-handler';
import { statsAfterRebuild } from './leader-switch';
import { PPTracker } from './pp-tracker';
import { applyCombatSheet, RemotePeerEntity } from './remote-peer-entity';
import { isStrongerSpecies } from './species-strength';
import { StatusEngine } from './status-engine';
import { strikeHitChance } from './strike-inputs';

/**
 * The last IQ skills (doc 112, the owner's yes of 2027-01-01) and their one
 * switch: on, each does what its line says; off, they are not in the game.
 */
const feature = BALANCE.lastIqSkills as { enabled: boolean };
const shipped = feature.enabled;
beforeEach(() => void (feature.enabled = true));
afterEach(() => void (feature.enabled = shipped));

const NAMES = LAST_IQ_SKILL_ROWS.map(row => row.name);

function body(id: string, species: string, skill?: string, over: Partial<DungeonEntity> = {}): DungeonEntity {
    const stats = createEntityStats(species, 50);
    // A hit's size is what these read, never an ability's say in it.
    stats.ability = undefined;
    stats.secondAbility = undefined;
    if (skill) {
        stats.iq = 900;
        stats.iqGroup = LAST_IQ_SKILL_ROWS.find(row => row.name === skill)!.groups[0];
    }
    return {
        id, speciesName: species, pokemonId: '0000', position: { x: id === 'foe' ? 2 : 1, y: 1 }, direction: id === 'foe' ? 'left' : 'right',
        stats, statuses: [], moves: ['Tackle'], isPlayer: id === 'player', isAlly: id === 'ally', heldItem: null,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...over,
    } as DungeonEntity;
}

function board(...bodies: DungeonEntity[]) {
    const log: LogLine[] = [];
    const context = {
        getEntityAt: (pos: { x: number; y: number }) => bodies.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        addMessage: (key: string | LogLine, params?: LogParams) => void log.push(toLogLine(key, params)),
        removeEntity: () => undefined,
        applyStatusToEntity: () => true,
        getWeather: () => null,
        getAllAllies: () => [],
        getAllEnemies: () => [],
        isMpPuppet: () => false,
    } as unknown as TurnEngineContext;
    return { context, log, keys: () => log.map(line => line.key) };
}

/** One strike with every draw pinned: it hits, is no critical, and takes the same roll each time. */
function strike(attacker: DungeonEntity, target: DungeonEntity, moveName?: string, draw = 0.5) {
    const at = board(attacker, target);
    setGameplayRng(() => draw);
    const [result] = CombatResolver.resolve(attacker, { type: 'attack', moveName, direction: attacker.direction }, at.context);
    return { damage: result?.damage ?? 0, ...at };
}

describe('the switch off', () => {
    beforeEach(() => void (feature.enabled = false));

    it('lists none of them, teaches none and names none', () => {
        expect(listedIqSkills().filter(skill => NAMES.includes(skill.name))).toEqual([]);
        for (const { name, groups } of LAST_IQ_SKILL_ROWS) {
            for (const group of groups) {
                expect(unlockedIqSkills(999, group).map(skill => skill.name)).not.toContain(name);
                expect(hasIqSkill(999, group, name)).toBe(false);
            }
        }
        expect(iqSkillsLearned({ species: 'Spinda', dexNo: 327 }, 890, 910)).toEqual([]);
        expect(describeStatus(body('player', 'Spinda', 'Sly Dodger')).speciesTotal).toBeNull();
    });

    it('does nothing, for a teammate whose own game has it on as well', () => {
        const sent = body('player', 'Spinda');
        sent.stats.iqSkills = NAMES;
        const dialga = body('foe', 'Dialga');
        expect(strike(sent, dialga).damage).toBe(strike(body('player', 'Spinda'), body('foe', 'Dialga')).damage);
        expect(strikeHitChance(80, dialga, sent)).toBe(0.8);
    });

    it('keeps a saved choice to have one off', () => {
        expect(normalizeIqSkillsOff(['Sly Dodger', 'Gap Prober'])).toEqual(['Gap Prober', 'Sly Dodger']);
    });
});

describe('the switch on', () => {
    it('teaches each to its groups at 900 IQ', () => {
        for (const { name, groups } of LAST_IQ_SKILL_ROWS) {
            for (const group of 'ABCDEFGHIJ') {
                expect(hasIqSkill(900, group, name), `${name} ${group}`).toBe(groups.includes(group));
                expect(hasIqSkill(899, group, name)).toBe(false);
            }
        }
        expect(iqSkillsLearned({ species: 'Spinda', dexNo: 327 }, 890, 910)).toEqual(['Sly Dodger']);
    });

    it('says the numbers the game plays by', () => {
        const { giantTopplerScalar, bigHitMaxHpFraction } = BALANCE.lastIqSkills;
        expect(IQ_SKILL_EFFECTS['Giant Toppler']).toContain(`${Math.round((giantTopplerScalar - 1) * 100)}% more damage`);
        expect(bigHitMaxHpFraction).toBe(0.5);
        expect(IQ_SKILL_EFFECTS['Big-Hit Softener']).toContain('more than half of its maximum HP');
    });

    it('calls the species with the higher base stats added up the stronger, a Mega as its Mega', () => {
        expect(baseStatTotal('Bulbasaur')).toBe(318);
        expect(baseStatTotal('Dialga')).toBe(680);
        const weavile = body('foe', 'Weavile');
        const charizard = body('player', 'Charizard');
        expect(isStrongerSpecies(charizard, weavile)).toBe(true);
        expect(isStrongerSpecies(weavile, charizard)).toBe(false);
        expect(isStrongerSpecies(charizard, charizard)).toBe(false);
        expect(isStrongerSpecies(body('foe', 'Charizard', undefined, { megaForme: 'Mega-X' }), charizard)).toBe(true);
        expect(describeStatus(charizard).speciesTotal).toBe(534);
        expect(describeStatus(body('player', 'Charizard', undefined, { megaForme: 'Mega-X' })).speciesTotal).toBe(634);
    });
});

describe('Giant Toppler', () => {
    it('hits a stronger species 20% harder, with the regular attack and with a move', () => {
        for (const move of [undefined, 'Tackle']) {
            const plain = strike(body('player', 'Machop'), body('foe', 'Snorlax'), move).damage;
            const giant = strike(body('player', 'Machop', 'Giant Toppler'), body('foe', 'Snorlax'), move).damage;
            expect(plain).toBeGreaterThan(10);
            expect(giant).toBe(Math.floor(plain * 1.2));
        }
    });

    it('does nothing to a weaker species, and nothing to a fixed number', () => {
        const plain = strike(body('player', 'Snorlax'), body('foe', 'Machop'), 'Tackle').damage;
        expect(strike(body('player', 'Snorlax', 'Giant Toppler'), body('foe', 'Machop'), 'Tackle').damage).toBe(plain);
        expect(strike(body('player', 'Machop', 'Giant Toppler'), body('foe', 'Snorlax'), 'Seismic Toss').damage)
            .toBe(strike(body('player', 'Machop'), body('foe', 'Snorlax'), 'Seismic Toss').damage);
    });

    it('counts when a partner picks its move', () => {
        const foe = body('foe', 'Snorlax');
        const estimate = (skill?: string) => estimateStrike(body('ally', 'Machop', skill), foe, 'Tackle', board().context)!.landed;
        expect(estimate('Giant Toppler') / estimate()).toBeCloseTo(1.2, 1);
    });
});

describe('Sly Dodger', () => {
    it('makes one in four hits of a stronger species miss, and no hit of a weaker one', () => {
        const spinda = body('player', 'Spinda', 'Sly Dodger');
        // Group G has Quick Dodger's 10% too.
        const quick = strikeHitChance(100, body('foe', 'Sunkern'), spinda);
        expect(quick).toBeCloseTo(0.9);
        expect(strikeHitChance(100, body('foe', 'Dialga'), spinda)).toBeCloseTo(quick * 0.75);
    });

    it('never dodges a move that never misses', () => {
        expect(strikeHitChance(0, body('foe', 'Dialga'), body('player', 'Spinda', 'Sly Dodger'))).toBe(1);
    });
});

describe('Big-Hit Softener', () => {
    const big = (skill?: string) => {
        const target = body('player', 'Squirtle', skill);
        return { target, half: Math.floor(target.stats.maxHp / 2) };
    };

    it('takes half of its maximum HP at most from one hit, and says so', () => {
        const { target, half } = big('Big-Hit Softener');
        const { damage, keys } = strike(body('foe', 'Raikou'), target, 'Thunderbolt');
        expect(strike(body('foe', 'Raikou'), big().target, 'Thunderbolt').damage).toBeGreaterThan(half);
        expect(damage).toBe(half);
        expect(target.stats.hp).toBe(target.stats.maxHp - half);
        expect(keys()).toContain('dungeon.log.iq.big-hit-softener');
    });

    it('leaves a smaller hit as it is and says nothing', () => {
        const { target, half } = big('Big-Hit Softener');
        const { damage, keys } = strike(body('foe', 'Sunkern'), target, 'Tackle');
        expect(damage).toBe(strike(body('foe', 'Sunkern'), big().target, 'Tackle').damage);
        expect(damage).toBeLessThan(half);
        expect(keys()).not.toContain('dungeon.log.iq.big-hit-softener');
    });

    it('is still knocked out by a one-hit knockout move', () => {
        const { target } = big('Big-Hit Softener');
        // Group E's Intimidator would stop a move this close on so low a draw.
        target.stats.iqSkillsOff = ['Intimidator'];
        strike(body('foe', 'Kyogre'), target, 'Sheer Cold', 0.01);
        expect(target.stats.hp).toBe(0);
    });
});

describe('Berry Booster', () => {
    function meal() {
        const eater = body('player', 'Heracross', 'Berry Booster');
        eater.stats.hp = 5;
        const store = {
            inventory: () => ['oran_berry', 'apple'].map(itemKey => ({ itemKey, count: 9 })),
            downedTeammates: () => [],
            removeFromInventory: () => undefined,
            restoreBelly: () => 0,
        } as unknown as DungeonTurnStore;
        const handler = new ItemUseHandler(store, new PPTracker(), new StatusEngine(() => 0.5));
        const at = board(eater);
        const stages = () => [eater.stats.statStages.atk, eater.stats.statStages.def, eater.stats.statStages.spAtk, eater.stats.statStages.spDef];
        return { eater, handler, stages, ...at };
    }

    it('raises the four stats a stage for the first berry on a floor, and not for the second', async () => {
        const { eater, handler, stages, context, keys } = meal();
        await handler.useItem('apple', eater, context);
        expect(stages()).toEqual([10, 10, 10, 10]);
        await handler.useItem('oran_berry', eater, context);
        expect(stages()).toEqual([11, 11, 11, 11]);
        await handler.useItem('oran_berry', eater, context);
        expect(stages()).toEqual([11, 11, 11, 11]);
        expect(keys().filter(key => key === 'dungeon.log.iq.berry-booster')).toHaveLength(1);
    });

    it('works on a party floor, where the host resolves the berry itself', async () => {
        const { eater, handler, stages, context } = meal();
        const sent = vi.fn();
        handler.partyItemsEnabled = () => true;
        handler.sendUse = sent;
        await handler.useItem('oran_berry', eater, context);
        expect(sent).toHaveBeenCalledWith('oran_berry', eater, true);
        expect(stages()).toEqual([11, 11, 11, 11]);
        // The host's detached body says what the berry healed, never a second raise.
        expect(handler.resolveHostUse('oran_berry', eater, context).self.boosts).toBeUndefined();
    });

    it('ends at the stairs, where the next floor’s first berry counts again, and stays through a leader switch', async () => {
        const { eater, handler, context } = meal();
        await handler.useItem('oran_berry', eater, context);
        const carry = (board?: object) => statsAfterRebuild({ stats: eater.stats, ...(board ? { board } : {}) } as never);
        expect(carry()).toMatchObject({ berryBoosted: undefined, statStages: { atk: 10, def: 10, spAtk: 10, spDef: 10 } });
        expect(carry({})).toMatchObject({ berryBoosted: true, statStages: { atk: 11 } });
    });
});

describe('in a party', () => {
    it('the host plays a teammate’s skills by the sheet its game sent', () => {
        const machop = body('player', 'Machop', 'Giant Toppler');
        const sheet = combatSheetOf(machop);
        expect(sheet.iqSkills).toContain('Giant Toppler');
        const mirror = new RemotePeerEntity('peer', 'Machop', 50, { x: 1, y: 1 });
        applyCombatSheet(mirror, sheet);
        mirror.direction = 'right';
        expect(strike(mirror, body('foe', 'Snorlax'), 'Tackle').damage).toBe(strike(machop, body('foe', 'Snorlax'), 'Tackle').damage);
        feature.enabled = false;
        expect(combatSheetOf(machop).iqSkills).not.toContain('Giant Toppler');
    });
});
