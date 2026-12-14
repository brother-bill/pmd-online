import { vi } from 'vitest';

// Same reason as ability-behaviour.spec.ts: EventBus wraps a Phaser emitter
// and the real bundle cannot boot under jsdom.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { STATUS_META, StatusEngine, countsAsAsleep, hasStatus, statusRefused } from './status-engine';
import {
    abilityBlocksMoveFlag,
    abilityBlocksWeatherChip,
    abilityTurnsStatusMove,
    resolveDefenderOnHit,
} from './ability-engine';
import { strikeDamageContext, strikeMoveAccuracy } from './strike-inputs';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { createEntityStats } from './entity-stats-factory';
import { BALANCE } from '../../../../shared/config/balance.config';
import { MAJOR_STATUSES_AND_DROWSY, getPMDMove, pmdGenerations } from '../../../../shared/lib/pokemon-data';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import type { StatusType } from '../../../../shared/types/status';
import { pushLog } from '../../../../../testing/log-text';

/**
 * The immunities on the holder (#6486, part 1): Leaf Guard, Overcoat,
 * Comatose, Good as Gold, Wonder Skin and Magic Bounce, each through the
 * real `CombatResolver` / `StatusEngine` so the predicate is proved ASKED,
 * not only right (`ability-behaviour.spec.ts`'s rule).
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
function hero(speciesName: string, ability?: string): DungeonEntity {
    const e = makeEntity({ id: 'hero', speciesName, position: { x: 1, y: 1 }, isPlayer: true });
    setOnlyAbility(e, ability ?? 'Run Away');
    return e;
}

function foe(speciesName: string, ability?: string): DungeonEntity {
    const e = makeEntity({ id: 'enemy-1', speciesName, position: { x: 2, y: 1 } });
    setOnlyAbility(e, ability ?? 'Run Away');
    e.stats.hp = e.stats.maxHp = 400;
    return e;
}

function makeContext(entities: DungeonEntity[], weather: string | null = null) {
    const messages: string[] = [];
    const statusEngine = new StatusEngine(() => PINNED_RANDOM);
    // What the turn engine wires up: the floor's sky where a status lands.
    statusEngine.getWeather = () => weather;
    const context: TurnEngineContext = {
        getEntityAt: pos => entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'enemy',
        getWeather: () => weather,
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        getAllAllies: () => entities.filter(e => e.isAlly),
        getAllEnemies: () => entities.filter(e => !e.isAlly && !e.isPlayer),
        getTeamLeader: () => entities.find(e => e.isPlayer),
        applyStatusToEntity: (target, status, source) =>
            statusEngine.apply(target, status, pushLog(messages), source),
    };
    return { context, messages, statusEngine };
}

function cast(attacker: DungeonEntity, moveName: string, ctx: ReturnType<typeof makeContext>) {
    return CombatResolver.resolve(attacker, { type: 'attack', moveName }, ctx.context);
}

beforeEach(() => setGameplayRng(() => PINNED_RANDOM));
afterEach(() => resetGameplayRng());

describe('the status list Leaf Guard and Comatose keep off', () => {
    it('is every major status in the table, and the drowsiness before a sleep', () => {
        const majors = (Object.keys(STATUS_META) as StatusType[]).filter(type => STATUS_META[type].major);
        expect([...MAJOR_STATUSES_AND_DROWSY].sort()).toEqual([...majors, 'yawn'].sort());
    });
});

describe('Leaf Guard: no status in the sun', () => {
    it('Thunder Wave paralyzes it under clear skies and not in the sun', () => {
        for (const [weather, paralyzed] of [[null, true], ['sunny', false], ['rain', true]] as const) {
            const user = hero('Pikachu');
            const hoppip = foe('Hoppip', 'Leaf Guard');
            cast(user, 'Thunder Wave', makeContext([user, hoppip], weather));
            expect(hasStatus(hoppip, 'paralysis'), String(weather)).toBe(paralyzed);
        }
    });

    it('Rest fails for it in the sun, and naps it otherwise', () => {
        for (const [weather, naps] of [['sunny', false], [null, true]] as const) {
            const tangela = hero('Tangela', 'Leaf Guard');
            tangela.stats.hp = 1;
            cast(tangela, 'Rest', makeContext([tangela], weather));
            expect(hasStatus(tangela, 'napping'), String(weather)).toBe(naps);
        }
    });

    it('statusRefused reads the sky it is handed, and keeps a confusion out of it', () => {
        const leafeon = foe('Leafeon', 'Leaf Guard');
        for (const status of MAJOR_STATUSES_AND_DROWSY) {
            expect(statusRefused(leafeon, status, undefined, undefined, 'sunny'), status).toBe(true);
        }
        expect(statusRefused(leafeon, 'burn', undefined, undefined, null)).toBe(false);
        expect(statusRefused(leafeon, 'confusion', undefined, undefined, 'sunny')).toBe(false);
    });

    it('a status engine nobody told the weather lets the status through', () => {
        const leafeon = foe('Leafeon', 'Leaf Guard');
        expect(new StatusEngine(() => PINNED_RANDOM).apply(leafeon, 'burn')).toBe(true);
    });
});

describe('Overcoat: powder, spores and the weather chip', () => {
    it('Sleep Powder is turned away with the ability named', () => {
        const user = hero('Oddish');
        const solosis = foe('Solosis', 'Overcoat');
        const ctx = makeContext([user, solosis]);
        const [result] = cast(user, 'Sleep Powder', ctx);
        expect(result.hit).toBe(false);
        expect(hasStatus(solosis, 'sleep')).toBe(false);
        expect(ctx.messages.join(' ')).toMatch(/Overcoat blocked the Sleep Powder/);
    });

    it('an Effect Spore it strikes draws nothing and lands nothing', () => {
        for (const [ability, draws] of [['Run Away', 2], ['Overcoat', 0]] as const) {
            const attacker = hero('Vullaby', ability);
            const parasect = foe('Parasect', 'Effect Spore');
            let drawn = 0;
            resolveDefenderOnHit(attacker, parasect, getPMDMove('Tackle'), 5, {
                rng: () => (drawn++, 0),
                applyStatus: () => true,
                dealRecoil: () => undefined,
                addMessage: () => undefined,
            });
            expect(drawn, ability).toBe(draws);
        }
    });

    it('sandstorm and hail pass it by, as they pass Magic Guard', () => {
        expect(abilityBlocksWeatherChip(foe('Duosion', 'Overcoat'))).toBe(true);
        expect(abilityBlocksWeatherChip(foe('Clefairy', 'Magic Guard'))).toBe(true);
        expect(abilityBlocksWeatherChip(foe('Duosion'))).toBe(false);
    });

    it('reads the powder flag and no other', () => {
        const mandibuzz = foe('Mandibuzz', 'Overcoat');
        expect(abilityBlocksMoveFlag(mandibuzz, pmdGenerations.get(9).moves.get('Spore')?.flags)).toBe(true);
        expect(abilityBlocksMoveFlag(mandibuzz, pmdGenerations.get(9).moves.get('Growl')?.flags)).toBe(false);
    });
});

describe('Comatose: never statused, counted as asleep', () => {
    it('refuses every major status and drowsiness, by any route', () => {
        const komala = foe('Komala', 'Comatose');
        for (const status of MAJOR_STATUSES_AND_DROWSY) {
            expect(statusRefused(komala, status), status).toBe(true);
        }
        expect(statusRefused(komala, 'confusion')).toBe(false);
        const user = hero('Butterfree');
        cast(user, 'Sleep Powder', makeContext([user, komala]));
        expect(komala.statuses).toEqual([]);
    });

    it('counts as asleep to what is done to a sleeper, with no sleep on it', () => {
        expect(countsAsAsleep(foe('Komala', 'Comatose'))).toBe(true);
        expect(countsAsAsleep(foe('Komala', 'Run Away'))).toBe(false);
        const sleeper = foe('Rattata');
        sleeper.statuses = [{ type: 'sleep', turnsLeft: 3 }];
        expect(countsAsAsleep(sleeper)).toBe(true);
    });

    it('Hex reads it as a Pokémon with a status', () => {
        const user = hero('Gengar');
        const komala = foe('Komala', 'Comatose');
        const { context } = makeContext([user, komala]);
        expect(strikeDamageContext(user, komala, 'Hex', {}, context, false).defenderHasStatus).toBe(true);
        setOnlyAbility(komala, 'Run Away');
        expect(strikeDamageContext(user, komala, 'Hex', {}, context, false).defenderHasStatus).toBe(false);
    });
});

describe('Good as Gold: status moves aimed at it fail', () => {
    it('Thunder Wave and Growl fail on it with the ability named', () => {
        for (const moveName of ['Thunder Wave', 'Growl']) {
            const user = hero('Pikachu');
            const gholdengo = foe('Gholdengo', 'Good as Gold');
            const ctx = makeContext([user, gholdengo]);
            const [result] = cast(user, moveName, ctx);
            expect(result.hit, moveName).toBe(false);
            expect(gholdengo.statuses, moveName).toEqual([]);
            expect(gholdengo.stats.statStages.atk, moveName).toBe(10);
            expect(ctx.messages.join(' '), moveName).toMatch(new RegExp(`Good as Gold blocked the ${moveName}`));
        }
    });

    it('a damaging move still hits it, and a Mold Breaker walks through', () => {
        const user = hero('Pikachu');
        const gholdengo = foe('Gholdengo', 'Good as Gold');
        const [hit] = cast(user, 'Thunder Shock', makeContext([user, gholdengo]));
        expect(hit.damage).toBeGreaterThan(0);
        const breaker = hero('Pikachu', 'Mold Breaker');
        const again = foe('Gholdengo', 'Good as Gold');
        cast(breaker, 'Thunder Wave', makeContext([breaker, again]));
        expect(hasStatus(again, 'paralysis')).toBe(true);
    });

    it('a move cast on the user or its team is never turned', () => {
        const gholdengo = foe('Gholdengo', 'Good as Gold');
        const gen = pmdGenerations.get(9);
        expect(abilityTurnsStatusMove(gholdengo, gen.moves.get('Reflect'))).toBeUndefined();
        expect(abilityTurnsStatusMove(gholdengo, gen.moves.get('Sunny Day'))).toBeUndefined();
        expect(abilityTurnsStatusMove(gholdengo, gen.moves.get('Tackle'))).toBeUndefined();
    });

    it('Roar fails on it rather than blowing it away', () => {
        const user = hero('Growlithe');
        const gholdengo = foe('Gholdengo', 'Good as Gold');
        const ctx = makeContext([user, gholdengo]);
        cast(user, 'Roar', ctx);
        expect(gholdengo.position).toEqual({ x: 2, y: 1 });
        expect(ctx.messages.join(' ')).toMatch(/Good as Gold blocked the Roar/);
    });
});

describe('Wonder Skin: status moves aimed at it roll at half accuracy', () => {
    const scalar = BALANCE.abilities.wonderSkinAccuracyScalar;

    it('halves a status move that can miss, and nothing else', () => {
        const user = hero('Pikachu');
        const sigilyph = foe('Sigilyph', 'Wonder Skin');
        const plain = foe('Sigilyph');
        const wave = getPMDMove('Thunder Wave');
        expect(wave.accuracy).toBeGreaterThan(0);
        expect(strikeMoveAccuracy(wave, user, sigilyph)).toBe(wave.accuracy * scalar);
        expect(strikeMoveAccuracy(wave, user, plain)).toBe(wave.accuracy);
        const shock = getPMDMove('Thunder Shock');
        expect(strikeMoveAccuracy(shock, user, sigilyph)).toBe(shock.accuracy);
    });

    it('leaves a sure hit (PMD accuracy 0) sure, so no draw is added', () => {
        const sureHit = { ...getPMDMove('Thunder Wave'), accuracy: 0 };
        expect(strikeMoveAccuracy(sureHit, hero('Pikachu'), foe('Sigilyph', 'Wonder Skin'))).toBe(0);
    });

    it('a roll between the two accuracies misses the holder and hits anyone else', () => {
        const wave = getPMDMove('Thunder Wave');
        // Between the halved and the whole chance: only the ability decides.
        const roll = (wave.accuracy * (1 + scalar)) / 2 / 100;
        for (const [ability, paralyzed] of [['Run Away', true], ['Wonder Skin', false]] as const) {
            setGameplayRng(() => roll);
            const user = hero('Pikachu');
            const sigilyph = foe('Sigilyph', ability);
            cast(user, 'Thunder Wave', makeContext([user, sigilyph]));
            expect(hasStatus(sigilyph, 'paralysis'), ability).toBe(paralyzed);
        }
    });
});

describe('Magic Bounce: a status move aimed at it lands on its user', () => {
    it('Thunder Wave paralyzes the user and not the holder', () => {
        const user = hero('Pikachu', 'Run Away');
        user.stats.types = ['Normal'];
        const absol = foe('Absol', 'Magic Bounce');
        const ctx = makeContext([user, absol]);
        const [result] = cast(user, 'Thunder Wave', ctx);
        expect(hasStatus(absol, 'paralysis')).toBe(false);
        expect(hasStatus(user, 'paralysis')).toBe(true);
        expect(result.targetId).toBe(user.id);
        expect(ctx.messages.join(' ')).toMatch(/Magic Bounce bounced the Thunder Wave back/);
    });

    it('Growl lowers the user\'s Attack instead', () => {
        const user = hero('Eevee');
        const sableye = foe('Sableye', 'Magic Bounce');
        cast(user, 'Growl', makeContext([user, sableye]));
        expect(sableye.stats.statStages.atk).toBe(10);
        expect(user.stats.statStages.atk).toBeLessThan(10);
    });

    it('a bounced move is not bounced again by a second holder', () => {
        const user = hero('Absol', 'Magic Bounce');
        const other = foe('Sableye', 'Magic Bounce');
        const ctx = makeContext([user, other]);
        cast(user, 'Growl', ctx);
        expect(other.stats.statStages.atk).toBe(10);
        expect(user.stats.statStages.atk).toBeLessThan(10);
        expect(ctx.messages.filter(line => /bounced/.test(line))).toHaveLength(1);
    });

    it('a move the dex does not mark reflectable is not bounced', () => {
        const absol = foe('Absol', 'Magic Bounce');
        const gen = pmdGenerations.get(9);
        expect(gen.moves.get('Thunder Wave')?.flags.reflectable).toBeTruthy();
        expect(abilityTurnsStatusMove(absol, gen.moves.get('Thunder Wave'))).toEqual({ kind: 'bounce', ability: 'Magic Bounce' });
        // Pain Split is aimed at a body but never turned back.
        expect(gen.moves.get('Pain Split')?.flags.reflectable).toBeFalsy();
        expect(abilityTurnsStatusMove(absol, gen.moves.get('Pain Split'))).toBeUndefined();
        expect(abilityTurnsStatusMove(absol, gen.moves.get('Thunder Wave'), true)).toBeUndefined();
    });
});
