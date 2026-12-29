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
import { StatusEngine, hasStatus } from '../turn-system/status-engine';
import { abilityTraceCopy } from '../turn-system/ability-engine';
import type { DungeonEntity, TurnEngineContext } from '../turn-system/entity-types';
import type { StatusType } from '../../../../shared/types/status';
import { BALANCE } from '../../../../shared/config/balance.config';
import { exclusiveItemId } from '../../../../shared/config/exclusive-items/exclusive-item-id';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { pushLog } from '../../../../../testing/log-text';

/**
 * The five defensive kinds in play (doc 88 §4, EX-1c): a REAL turn engine's
 * bag hook puts the item on the team body (`syncExclusiveGrants`, the one
 * path the scene runs), and then a real `CombatResolver` strike or a real
 * `StatusEngine.apply` meets it through the ability chokepoint
 * (`mechanicsOf`). Each item is checked against the same body without it.
 *
 * `EXCLUSIVE_ITEMS_VERIFIED` names this spec for Red Armlet (`typeAbsorb`),
 * Wool Bow and Life Ring (`statusImmunity`), Impish Band (`critImmunity`),
 * Tuft Bow (`statDropImmunity`) and Silver Veil (`extraPpCost`).
 */

/** Hits at accuracy 100, no crit at the base rate, the low damage roll. */
const PINNED_RANDOM = 0.5;

/**
 * A team leader of `species` with only `ability` (a body holds both of its
 * species' abilities, and the second could answer for the item), given the
 * bag's exclusive items by a real turn engine.
 */
function teamBody(species: string, ability: string, items: readonly string[]): DungeonEntity {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.setBagCap(16);
    const stats = createEntityStats(species, 20);
    stats.ability = ability;
    delete stats.secondAbility;
    const player = {
        id: 'hero',
        speciesName: species,
        pokemonId: '0000',
        position: { x: 1, y: 1 },
        direction: 'right' as const,
        stats,
        moves: ['Tackle'],
        isPlayer: true,
        isAlly: false,
        heldItem: null,
        statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    } as unknown as DungeonEntity;
    const engine = new TurnEngine(store, new EntityGrid(), { getTileAt: () => null } as never, player as never, {
        getStairLocations: () => [],
        getItemLocations: () => [],
        getTrapLocations: () => [],
        getBuriedItemLocations: () => [],
        getTileStateAt: () => undefined,
        setItemAt: () => undefined,
    } as never);
    // What the scene hands over for a dungeon run (`DungeonScene.exclusiveMember`).
    engine.setExclusiveBag({ bindings: [], member: () => ({ rosterId: 'leader-roster-id' }) });
    for (const name of items) store.addToInventory(exclusiveItemId(name), 1);
    engine.syncExclusiveGrants();
    return player;
}

/** A foe beside the team body, facing it, with only `ability`. */
function foe(species: string, ability = 'Run Away'): DungeonEntity {
    const stats = createEntityStats(species, 20);
    stats.ability = ability;
    delete stats.secondAbility;
    return {
        id: 'enemy-1',
        speciesName: species,
        pokemonId: '0000',
        position: { x: 2, y: 1 },
        direction: 'left',
        stats,
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    } as unknown as DungeonEntity;
}

function makeContext(entities: DungeonEntity[]) {
    const messages: string[] = [];
    const extraPp: { id: string; moveName: string; amount: number }[] = [];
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
        spendExtraPp: (entity, moveName, amount) => void extraPp.push({ id: entity.id, moveName, amount }),
        applyStatusToEntity: (target, status, source) => statusEngine.apply(target, status, pushLog(messages), source),
    };
    return { context, messages, extraPp };
}

/** The foe strikes the team body with `moveName`. */
function struck(body: DungeonEntity, attacker: DungeonEntity, moveName: string) {
    const ctx = makeContext([body, attacker]);
    const hpBefore = body.stats.hp;
    const results = CombatResolver.resolve(attacker, { type: 'attack', moveName }, ctx.context);
    return {
        /** What the strike's results say they dealt. */
        damage: results.reduce((sum, result) => sum + result.damage, 0),
        lost: hpBefore - body.stats.hp,
        log: ctx.messages.join(' '),
        extraPp: ctx.extraPp,
    };
}

/** Whether `status` lands on the body, applied by the foe through the status engine. */
function lands(body: DungeonEntity, status: StatusType): boolean {
    const engine = new StatusEngine(() => PINNED_RANDOM);
    const messages: string[] = [];
    // Infatuation needs a source of the other gender; every other row ignores who.
    const source = foe('Pidgey');
    const applied = engine.apply(body, status, pushLog(messages), source, status === 'disable' ? { moveName: 'Tackle' } : undefined);
    return applied && hasStatus(body, status);
}

describe('the defensive exclusive kinds in a real strike or status (doc 88 §4, EX-1c)', () => {
    beforeEach(() => setGameplayRng(() => PINNED_RANDOM));
    afterEach(() => resetGameplayRng());

    describe('the two lines whose items had a wrong Pokémon in the source table', () => {
        it.each([
            { item: 'Impact Torc', helped: 'Nidorina', stranger: 'Nidorino', ability: 'Poison Point', attacker: 'Abra', move: 'Confusion' },
            { item: 'Hail Scarf', helped: 'Snorunt', stranger: 'Snover', ability: 'Inner Focus', attacker: 'Charmander', move: 'Ember' },
        ])('$item heals $helped, whose line it is for, and not $stranger', ({ item, helped, stranger, ability, attacker, move }) => {
            const own = teamBody(helped, ability, [item]);
            own.stats.hp = own.stats.maxHp - 40;
            const hit = struck(own, foe(attacker), move);
            expect(hit.lost).toBeLessThan(0);
            expect(hit.log).toContain(`${item} absorbed the attack`);

            expect(struck(teamBody(stranger, ability, [item]), foe(attacker), move).lost).toBeGreaterThan(0);
        });
    });

    describe('Red Armlet (typeAbsorb: Flying)', () => {
        it('turns a Flying move on Scizor into healing, named by the item, and leaves other types alone', () => {
            const plain = teamBody('Scizor', 'Swarm', []);
            plain.stats.hp = plain.stats.maxHp - 40;
            expect(struck(plain, foe('Pidgey'), 'Wing Attack').lost).toBeGreaterThan(0);

            const armlet = teamBody('Scizor', 'Swarm', ['Red Armlet']);
            armlet.stats.hp = armlet.stats.maxHp - 40;
            const hit = struck(armlet, foe('Pidgey'), 'Wing Attack');
            expect(hit.damage).toBe(0);
            expect(hit.lost).toBeLessThan(0);
            expect(hit.log).toMatch(/Red Armlet absorbed the attack and restored \d+ HP!/);

            expect(struck(armlet, foe('Pidgey'), 'Tackle').lost).toBeGreaterThan(0);
        });

        it('keeps working under Gastro Acid and against Mold Breaker: an item is not an ability', () => {
            const soaked = teamBody('Scizor', 'Swarm', ['Red Armlet']);
            soaked.statuses = [{ type: 'gastroAcid', turnsLeft: 10 }];
            expect(struck(soaked, foe('Pidgey'), 'Wing Attack').damage).toBe(0);

            const broken = teamBody('Scizor', 'Swarm', ['Red Armlet']);
            expect(struck(broken, foe('Pidgey', 'Mold Breaker'), 'Wing Attack').damage).toBe(0);
        });

        it('is never swapped or copied: an ability swap keeps it, and Trace copies the ability', () => {
            const swapped = teamBody('Scizor', 'Swarm', ['Red Armlet']);
            swapped.stats.abilityOverride = 'Sturdy';
            expect(struck(swapped, foe('Pidgey'), 'Wing Attack').damage).toBe(0);

            const holder = teamBody('Scizor', 'Swarm', ['Red Armlet']);
            const tracer = foe('Porygon', 'Trace');
            expect(abilityTraceCopy(tracer, [holder])?.copied).toBe('Swarm');
        });
    });

    describe('statusImmunity', () => {
        it('Wool Bow: Mareep never falls asleep or takes a Yawn, and is still confused', () => {
            expect(lands(teamBody('Mareep', 'Plus', []), 'sleep')).toBe(true);
            const bow = () => teamBody('Mareep', 'Plus', ['Wool Bow']);
            expect(lands(bow(), 'sleep')).toBe(false);
            expect(lands(bow(), 'yawn')).toBe(false);
            // Mareep is Electric, so paralysis is out by type; confusion is not.
            expect(lands(bow(), 'confusion')).toBe(true);
        });

        it('Life Ring: Mew takes no affliction, and still takes its own boons and costs', () => {
            const ring = () => teamBody('Mew', 'Synchronize', ['Life Ring']);
            expect(lands(teamBody('Mew', 'Synchronize', []), 'poison')).toBe(true);
            for (const status of ['poison', 'burn', 'confusion', 'sleep', 'disable', 'gastroAcid'] as const) {
                expect(lands(ring(), status), status).toBe(false);
            }
            for (const status of ['reflect', 'recharging'] as const) expect(lands(ring(), status), status).toBe(true);
        });
    });

    describe('Impish Band (critImmunity)', () => {
        it('a roll that crits the plain Machop does not crit the one with the Band', () => {
            // Every chance lands: the hit, and the crit at any rate.
            setGameplayRng(() => 0);
            expect(struck(teamBody('Machop', 'Guts', []), foe('Rattata'), 'Tackle').log).toMatch(/A critical hit!/);
            const band = struck(teamBody('Machop', 'Guts', ['Impish Band']), foe('Rattata'), 'Tackle');
            expect(band.lost).toBeGreaterThan(0);
            expect(band.log).not.toMatch(/A critical hit!/);
        });
    });

    describe('Tuft Bow (statDropImmunity)', () => {
        it('a foe\'s Growl lowers the plain Swablu\'s Attack, and the Bow keeps it, named by the item', () => {
            const plain = teamBody('Swablu', 'Natural Cure', []);
            struck(plain, foe('Pidgey'), 'Growl');
            expect(plain.stats.statStages?.atk ?? 10).toBeLessThan(10);

            const bow = teamBody('Swablu', 'Natural Cure', ['Tuft Bow']);
            const growled = struck(bow, foe('Pidgey'), 'Growl');
            expect(bow.stats.statStages?.atk ?? 10).toBe(10);
            expect(growled.log).toMatch(/Tuft Bow prevents stat loss!/);
        });
    });

    describe('Silver Veil (extraPpCost)', () => {
        it('a foe striking Lugia pays Pressure\'s extra PP with the Veil, and none without it', () => {
            expect(struck(teamBody('Lugia', 'Multiscale', []), foe('Rattata'), 'Tackle').extraPp).toEqual([]);
            const veiled = struck(teamBody('Lugia', 'Multiscale', ['Silver Veil']), foe('Rattata'), 'Tackle');
            expect(veiled.extraPp).toEqual([
                { id: 'enemy-1', moveName: 'Tackle', amount: BALANCE.abilities.pressureExtraPp },
            ]);
        });
    });
});
