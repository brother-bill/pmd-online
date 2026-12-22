import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package comes from the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { TurnEngine } from '../turn-system/turn-engine';
import { EntityGrid } from '../turn-system/entity-grid';
import { createEntityStats } from '../turn-system/entity-stats-factory';
import { DungeonTurnStore } from '../turn-system/dungeon-turn.store';
import { CombatResolver } from '../turn-system/combat-resolver';
import { StatusEngine } from '../turn-system/status-engine';
import { sealOneMove } from '../turn-system/seal-move';
import type { DungeonEntity, EntityStatus, TurnEngineContext } from '../turn-system/entity-types';
import type { StatusType } from '../../../../shared/types/status';
import { BALANCE } from '../../../../shared/config/balance.config';
import { EXCLUSIVE_ITEMS_TABLE } from '../../../../shared/config/exclusive-items/exclusive-item-additions';
import { exclusiveItemId } from '../../../../shared/config/exclusive-items/exclusive-item-id';
import { EOS_CONSTRICTION_TURNS, EOS_SHADOW_HOLD_TURNS } from '../../../../shared/lib/pokemon-data/move-rules/trapping';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { pushLog } from '../../../../../testing/log-text';

/**
 * EX-6b's `counterStatus` in play (doc 88 §8 EX-6). A REAL turn engine's bag
 * hook puts the item on the team leader (`syncExclusiveGrants`), then a foe's
 * real `CombatResolver` strike lands on it. The status goes through a real
 * `StatusEngine`, each case against the same body without the item.
 *
 * `EXCLUSIVE_ITEMS_VERIFIED` names this spec for Aqua Collar (cringe), Volt
 * Collar (paralysis), Virid Collar (one of three), Victory Belt (Seal), Marsh
 * Torc (Shadow Hold), Nether Veil (Constriction), Heart Tiara (a male
 * attacker), Glameow Bow (the other gender) and Shadow Veil (EX-1c's immunity
 * to Seal).
 */

const CHANCE = BALANCE.exclusiveItems.counterStatusChance;
/** Every draw lands just under the chance: a hit, no crit, and the item answers. */
const ANSWERS = CHANCE - 0.01;

/** The seeded stream, pinned to `value`; the returned counter is its draws. */
function pinned(value: number): { draws: number } {
    const stream = { draws: 0 };
    setGameplayRng(() => {
        stream.draws += 1;
        return value;
    });
    return stream;
}

/** A team leader at (1,1) with a harmless ability, given the bag's items by a real turn engine. */
function teamLeader(species: string, items: readonly string[] = [], gender?: 'M' | 'F'): DungeonEntity {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.setBagCap(16);
    const leader = body('hero', species, { x: 1, y: 1 }, gender);
    leader.isPlayer = true;
    const engine = new TurnEngine(store, new EntityGrid(), { getTileAt: () => null } as never, leader as never, {
        getStairLocations: () => [],
        getItemLocations: () => [],
        getTrapLocations: () => [],
        getBuriedItemLocations: () => [],
        getTileStateAt: () => undefined,
        setItemAt: () => undefined,
    } as never);
    engine.setExclusiveBag({ bindings: [], member: () => ({ rosterId: 'leader-roster-id' }) });
    for (const name of items) store.addToInventory(exclusiveItemId(name), 1);
    engine.syncExclusiveGrants();
    return leader;
}

function body(id: string, species: string, position: { x: number; y: number }, gender?: 'M' | 'F'): DungeonEntity {
    const stats = createEntityStats(species, 40);
    stats.ability = 'Run Away';
    delete stats.secondAbility;
    // Nobody faints here: what lands is the subject.
    stats.maxHp = stats.hp = 900;
    if (gender) stats.gender = gender;
    return {
        id,
        speciesName: species,
        pokemonId: '0000',
        position,
        direction: 'left',
        stats,
        moves: ['Tackle', 'Water Gun'],
        isPlayer: false,
        isAlly: false,
        heldItem: null,
        statuses: [] as EntityStatus[],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    } as unknown as DungeonEntity;
}

/** A Rattata beside the leader, at (2,1), facing it. */
const foe = (gender?: 'M' | 'F', species = 'Rattata') => body('enemy-1', species, { x: 2, y: 1 }, gender);

/** `attacker` strikes `target`: the statuses it came away with, their options, and the log. */
function strike(attacker: DungeonEntity, target: DungeonEntity, moveName = 'Tackle') {
    const messages: string[] = [];
    const statusEngine = new StatusEngine(() => 0);
    const turns: (readonly [number, number] | undefined)[] = [];
    const context: TurnEngineContext = {
        getEntityAt: pos => [attacker, target].find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'enemy',
        getWeather: () => null,
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        getAllAllies: () => [],
        getAllEnemies: () => [attacker],
        getTeamLeader: () => target,
        applyStatusToEntity: (who, status, source, data, options) => {
            turns.push(options?.turns);
            return statusEngine.apply(who, status, pushLog(messages), source, data, options);
        },
    };
    const before = target.stats.hp;
    CombatResolver.resolve(attacker, { type: 'attack', moveName }, context);
    expect(target.stats.hp, `${moveName} must land`).toBeLessThan(before);
    return { statuses: (attacker.statuses ?? []).map(status => status.type), turns, log: messages.join(' ') };
}

describe('the EX-6b counterStatus items in a real strike (doc 88 §8 EX-6)', () => {
    afterEach(() => resetGameplayRng());

    it('Aqua Collar: a foe that hits Vaporeon cringes, physical or special, and the line names the item', () => {
        for (const move of ['Tackle', 'Water Gun']) {
            pinned(ANSWERS);
            const hit = strike(foe(), teamLeader('Vaporeon', ['Aqua Collar']), move);
            expect(hit.statuses, move).toEqual(['cringe']);
            expect(hit.log).toContain("Vaporeon's Aqua Collar");
            pinned(ANSWERS);
            expect(strike(foe(), teamLeader('Vaporeon'), move).statuses, move).toEqual([]);
        }
    });

    it('answers under the chance only, and only on the Pokémon the item helps', () => {
        pinned(CHANCE);
        expect(strike(foe(), teamLeader('Vaporeon', ['Aqua Collar'])).statuses).toEqual([]);
        pinned(ANSWERS);
        expect(strike(foe(), teamLeader('Jolteon', ['Aqua Collar'])).statuses).toEqual([]);
    });

    it('Volt Collar: paralyzes for a physical hit, and draws nothing for a special one', () => {
        pinned(ANSWERS);
        expect(strike(foe(), teamLeader('Jolteon', ['Volt Collar'])).statuses).toEqual(['paralysis']);
        const withItem = pinned(ANSWERS);
        expect(strike(foe(), teamLeader('Jolteon', ['Volt Collar']), 'Water Gun').statuses).toEqual([]);
        const without = pinned(ANSWERS);
        strike(foe(), teamLeader('Jolteon'), 'Water Gun');
        expect(withItem.draws).toBe(without.draws);
    });

    it('costs one draw, and none from a foe that is not next to the holder', () => {
        const draws = (items: string[], x: number) => {
            const stream = pinned(ANSWERS);
            const attacker = foe();
            attacker.position = { x, y: 1 };
            // Quick Attack reaches a target two tiles off.
            const hit = strike(attacker, teamLeader('Vaporeon', items), 'Quick Attack');
            return { drawn: stream.draws, statuses: hit.statuses };
        };
        expect(draws(['Aqua Collar'], 2).drawn).toBe(draws([], 2).drawn + 1);
        expect(draws(['Aqua Collar'], 3)).toEqual({ drawn: draws([], 3).drawn, statuses: [] });
    });

    it('Virid Collar: poison, paralysis or sleep, a third each', () => {
        const landed = new Set<StatusType>();
        for (const pick of [0, 0.34, 0.67]) {
            // The last two draws of the strike are the item's: the roll, then the pick.
            const count = pinned(0);
            strike(foe(), teamLeader('Leafeon', ['Virid Collar']));
            const last = count.draws;
            let at = 0;
            setGameplayRng(() => (++at === last ? pick : 0));
            const hit = strike(foe(), teamLeader('Leafeon', ['Virid Collar']));
            expect(hit.statuses).toHaveLength(1);
            landed.add(hit.statuses[0]);
        }
        expect([...landed]).toEqual(['poison', 'paralysis', 'sleep']);
    });

    it('Marsh Torc: Shadow Hold, held with no binder for EoS\'s turns', () => {
        pinned(ANSWERS);
        const attacker = foe();
        const hit = strike(attacker, teamLeader('Mudkip', ['Marsh Torc']));
        expect(hit.statuses).toEqual(['immobilized']);
        expect(attacker.statuses?.[0].data?.sourceId).toBeUndefined();
        expect(hit.turns).toEqual([EOS_SHADOW_HOLD_TURNS]);
        expect(hit.log).toContain('immobilized by Mudkip\'s Marsh Torc');
    });

    it('Nether Veil: Constriction, with Giratina as the binder that squeezes', () => {
        pinned(ANSWERS);
        const attacker = foe();
        const hit = strike(attacker, teamLeader('Giratina', ['Nether Veil']), 'Water Gun');
        expect(hit.statuses).toEqual(['immobilized']);
        expect(attacker.statuses?.[0].data?.sourceId).toBe('hero');
        expect(hit.turns).toEqual([EOS_CONSTRICTION_TURNS]);
    });

    describe('Victory Belt (Seal)', () => {
        it('shuts one more of the attacker\'s moves each time, as the Seal Trap does', () => {
            pinned(ANSWERS);
            const attacker = foe();
            const leader = teamLeader('Hitmonchan', ['Victory Belt']);
            const hit = strike(attacker, leader);
            expect(attacker.stats.sealedMoves).toHaveLength(1);
            expect(hit.statuses).toEqual([]);
            expect(hit.log).toContain('was sealed!');
            expect(hit.log).toContain("Hitmonchan's Victory Belt");
            strike(attacker, leader);
            expect(new Set(attacker.stats.sealedMoves)).toEqual(new Set(attacker.moves));
            expect(strike(attacker, leader).log).toContain('nothing left to seal');
        });

        it('never seals a boss\'s moves', () => {
            pinned(ANSWERS);
            const boss = foe();
            boss.isBoss = true;
            strike(boss, teamLeader('Hitmonchan', ['Victory Belt']));
            expect(boss.stats.sealedMoves).toBeUndefined();
        });
    });

    describe('Shadow Veil (immune to Seal)', () => {
        const sealed = (species: string, items: string[]) => {
            const messages: string[] = [];
            const leader = teamLeader(species, items);
            const stream = pinned(0);
            sealOneMove(leader, null, pushLog(messages));
            return { moves: leader.stats.sealedMoves, draws: stream.draws, log: messages.join(' ') };
        };

        it('keeps Spiritomb\'s moves open, out loud and without a draw', () => {
            expect(sealed('Spiritomb', []).moves).toEqual(['Tackle']);
            const veiled = sealed('Spiritomb', ['Shadow Veil']);
            expect(veiled).toMatchObject({ moves: undefined, draws: 0 });
            expect(veiled.log).not.toBe('');
        });

        it('so do Predict Torc (EoS gives both one effect), Life Ring, and Weather Cape under a clear sky', () => {
            expect(sealed('Abra', ['Predict Torc']).moves).toBeUndefined();
            expect(sealed('Mew', ['Life Ring']).moves).toBeUndefined();
            expect(sealed('Castform', ['Weather Cape']).moves).toBeUndefined();
        });
    });

    describe('the gender gates', () => {
        it('Heart Tiara: a male attacker falls for Jynx, a female one never rolls', () => {
            pinned(ANSWERS);
            expect(strike(foe('M'), teamLeader('Jynx', ['Heart Tiara'], 'F')).statuses).toEqual(['infatuation']);
            const female = pinned(ANSWERS);
            expect(strike(foe('F'), teamLeader('Jynx', ['Heart Tiara'], 'F')).statuses).toEqual([]);
            const without = pinned(ANSWERS);
            strike(foe('F'), teamLeader('Jynx', [], 'F'));
            expect(female.draws).toBe(without.draws);
        });

        it('Glameow Bow: only an attacker of the other gender, whichever Glameow is', () => {
            for (const [holder, attacker, lands] of [
                ['M', 'F', true], ['F', 'M', true], ['M', 'M', false], ['F', 'F', false],
            ] as const) {
                pinned(ANSWERS);
                const { statuses } = strike(foe(attacker), teamLeader('Glameow', ['Glameow Bow'], holder));
                expect(statuses, `${attacker} on ${holder}`).toEqual(lands ? ['infatuation'] : []);
            }
            pinned(ANSWERS);
            expect(strike(foe(undefined, 'Magnemite'), teamLeader('Glameow', ['Glameow Bow'], 'M')).statuses).toEqual([]);
        });
    });

    it('lays every one of the 58 items\' statuses on a foe that can take it', () => {
        const rows = EXCLUSIVE_ITEMS_TABLE.filter(row => row.effect.kind === 'counterStatus');
        expect(rows).toHaveLength(58);
        for (const row of rows) {
            if (row.effect.kind !== 'counterStatus' || !('species' in row.appliesTo)) throw new Error(row.name);
            pinned(ANSWERS);
            const attacker = foe('M');
            // The EoS spellings with a forme or a letter are this game's plain species here.
            const species = row.appliesTo.species[0].replace(/^(Unown) .$/, '$1').replace(/ \(.*\)$/, '');
            const leader = teamLeader(species, [row.name], row.effect.gender ? 'F' : undefined);
            const hit = strike(attacker, leader);
            const got = row.effect.statuses[0] === 'sealed' ? attacker.stats.sealedMoves : hit.statuses;
            expect(got, row.name).toHaveLength(1);
        }
    }, 30_000);
});
