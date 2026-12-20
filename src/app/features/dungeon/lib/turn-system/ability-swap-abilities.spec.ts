import { vi } from 'vitest';

// EventBus wraps a Phaser emitter and the real bundle cannot boot under jsdom.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import {
    knownAbilityName,
    PMD_ABILITY_EFFECTS,
    UNCOPYABLE_ABILITIES,
    UNSWAPPABLE_ABILITIES,
} from '../../../../shared/lib/pokemon-data/pmd-ability-effects';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { toLogLine, type LogLine, type LogParams } from '../../../../shared/lib/log-line/log-line';
import { DungeonStateManager } from '../dungeon-state';
import { parseCombatSheet, parsePresence } from '../../../multiplayer/lib/parse';
import { FLOOR_SEED, partyStrikeWorld, SHEET } from '../../../../../testing/party-strike.harness';
import { activeAbilities, heldAbilities, type AbilityChange } from './ability-engine';
import { CombatResolver } from './combat-resolver';
import { combatSheetOf } from './combat-sheet';
import { createEntityStats } from './entity-stats-factory';
import { EntityGrid } from './entity-grid';
import type { DungeonEntity, EntityAction, TurnEngineContext } from './entity-types';
import { statsAfterRebuild, type PartyCarry } from './leader-switch';
import { resolvePartyStrike } from './party-strike-resolver';
import { applyCombatSheet, applyPeerPresenceToMirror, RemotePeerEntity } from './remote-peer-entity';
import { strikeDamageContext } from './strike-inputs';
import { TurnEngine } from './turn-engine';

/**
 * Ability swaps (#6486, part 17): a floor-scoped ability override on a
 * body's stats (`EntityStats.abilityOverride`) that `activeAbilities` and
 * the damage context read, changed through one door
 * (`TurnEngine.changeAbilities`), carried to the party on the combat sheet,
 * in presence and in a strike's `self`, and dropped on the stairs. Mummy,
 * Lingering Aroma, Wandering Spirit, Receiver and Trace read it.
 */

type Side = 'player' | 'ally' | 'foe';

function body(id: string, species: string, x: number, side: Side, ability = 'Synchronize', second?: string): DungeonEntity {
    const stats = createEntityStats(species, 20);
    stats.ability = ability;
    if (second) stats.secondAbility = second;
    else delete stats.secondAbility;
    stats.maxHp = 500;
    stats.hp = 500;
    return {
        id,
        pokemonId: '0000',
        speciesName: species,
        position: { x, y: 5 },
        direction: side === 'foe' ? 'left' : 'right',
        stats,
        moves: ['Tackle'],
        statuses: [],
        heldItem: null,
        isPlayer: side === 'player',
        isAlly: side === 'ally',
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

/** A real TurnEngine over a plain floor, with `others` on the grid beside the leader. */
function makeEngine(leader: DungeonEntity, others: DungeonEntity[] = []) {
    const state = new DungeonStateManager();
    const grid = new EntityGrid();
    grid.add(leader);
    for (const other of others) grid.add(other);
    const logged: LogLine[] = [];
    const store = {
        addMessage: (key: string | LogLine, params?: LogParams) => void logged.push(toLogLine(key, params)),
        syncEntities: vi.fn(),
        // The raise record's clock (`TurnEngine.noteStatsRose`).
        turnNumber: () => 1,
    };
    const engine = new TurnEngine(store as never, grid, { getTileAt: () => ({ type: 2 }) } as never, leader as never, state);
    engine.setEnemies(others.filter(other => !other.isAlly && !other.isPlayer));
    const keys = () => logged.map(line => line.key);
    return { engine, logged, keys };
}

/** `attacker` swings `moveName` at the body in front of it, the engine's door doing the changes. */
function strike(attacker: DungeonEntity, target: DungeonEntity, moveName: string, engine?: TurnEngine) {
    const entities = [attacker, target];
    const logged: LogLine[] = [];
    const context = {
        getEntityAt: (pos: { x: number; y: number }) => entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        getWeather: () => null,
        addMessage: (key: string | LogLine, params?: LogParams) => void logged.push(toLogLine(key, params)),
        removeEntity: () => undefined,
        getAllAllies: () => entities.filter(e => e.isAlly),
        getAllEnemies: () => entities.filter(e => !e.isAlly && !e.isPlayer),
        getTeamLeader: () => entities.find(e => e.isPlayer),
        getFloorBodies: () => entities.filter(e => e.stats.hp > 0),
        changeAbilities: (changes: readonly AbilityChange[]) => engine?.changeAbilities(changes) ?? false,
    } as unknown as TurnEngineContext;
    const action: EntityAction = { type: 'attack', moveName, direction: attacker.direction };
    CombatResolver.resolve(attacker, action, context);
    return logged.map(line => line.key);
}

beforeEach(() => setGameplayRng(() => 0.5));
afterEach(() => resetGameplayRng());

describe('the rows', () => {
    it('gives each of the five a working mechanic, and Trace is declined no more', () => {
        expect(PMD_ABILITY_EFFECTS['Mummy'].mechanic).toEqual({ kind: 'contactGivesAbility' });
        expect(PMD_ABILITY_EFFECTS['Lingering Aroma'].mechanic).toEqual({ kind: 'contactGivesAbility' });
        expect(PMD_ABILITY_EFFECTS['Wandering Spirit'].mechanic).toEqual({ kind: 'contactSwapsAbility' });
        expect(PMD_ABILITY_EFFECTS['Receiver'].mechanic).toEqual({
            kind: 'inheritsFaintedAbility',
            radius: BALANCE.abilities.teamAbilityRadius,
        });
        expect(PMD_ABILITY_EFFECTS['Trace'].mechanic).toEqual({ kind: 'floorEntryCopyAbility' });
        expect(PMD_ABILITY_EFFECTS['Receiver'].description).toContain(`within ${BALANCE.abilities.teamAbilityRadius} tiles`);
    });

    it('lists only abilities the dex knows, and never copies what it will not trade', () => {
        for (const name of UNCOPYABLE_ABILITIES) expect(knownAbilityName(name), name).toBe(name);
        for (const name of UNSWAPPABLE_ABILITIES) expect(UNCOPYABLE_ABILITIES.has(name), name).toBe(true);
        expect(knownAbilityName('mummy')).toBe('Mummy');
        expect(knownAbilityName('Not An Ability')).toBeUndefined();
    });
});

describe('the override', () => {
    it('stands in for both of a body’s own abilities, in activeAbilities and the damage context', () => {
        const leader = body('player', 'Bronzong', 1, 'player', 'Levitate', 'Heatproof');
        const foe = body('enemy-0', 'Pidgey', 2, 'foe');
        expect(activeAbilities(leader)).toEqual(['Levitate', 'Heatproof']);
        leader.stats.abilityOverride = 'Mummy';
        expect(activeAbilities(leader)).toEqual(['Mummy']);
        expect(heldAbilities(leader)).toEqual(['Mummy']);
        const floor = { getEntityAt: () => undefined } as unknown as TurnEngineContext;
        const context = strikeDamageContext(foe, leader, 'Tackle', {}, floor, false);
        expect(context.defenderAbility).toBe('Mummy');
        expect(context.defenderAbilities).toEqual(['Mummy']);
    });

    it('loses to Gastro Acid: a suppressed body holds nothing, override or not', () => {
        const leader = body('player', 'Cofagrigus', 1, 'player', 'Mummy');
        leader.stats.abilityOverride = 'Intimidate';
        leader.statuses = [{ type: 'gastroAcid', turnsLeft: -1 }];
        expect(activeAbilities(leader)).toEqual([]);
        expect(heldAbilities(leader)).toEqual(['Intimidate']);
    });

    it('lasts the floor: the stairs drop it, and a leader switch on the same floor keeps it', () => {
        const stats = createEntityStats('Pikachu', 10);
        stats.abilityOverride = 'Mummy';
        const carry = { stats } as unknown as PartyCarry;
        expect(statsAfterRebuild(carry).abilityOverride).toBeUndefined();
        expect(statsAfterRebuild({ ...carry, board: {} } as unknown as PartyCarry).abilityOverride).toBe('Mummy');
    });
});

describe('the one door', () => {
    it('changes every body it is handed, syncs the store and tells the scene', () => {
        const leader = body('player', 'Pikachu', 1, 'player', 'Static');
        const foe = body('enemy-0', 'Yamask', 2, 'foe', 'Mummy');
        const { engine } = makeEngine(leader, [foe]);
        const told: string[] = [];
        engine.onAbilityChanged = changed => void told.push(changed.id);
        expect(engine.changeAbilities([{ body: leader, ability: 'Mummy' }, { body: foe, ability: 'Static' }])).toBe(true);
        expect(leader.stats.abilityOverride).toBe('Mummy');
        expect(foe.stats.abilityOverride).toBe('Static');
        expect(told).toEqual(['player', 'enemy-0']);
    });

    it('changes none when any one may not change: a fainted body, a decoy, a locked ability', () => {
        const leader = body('player', 'Pikachu', 1, 'player', 'Static');
        const fainted = body('enemy-0', 'Yamask', 2, 'foe', 'Mummy');
        fainted.stats.hp = 0;
        const decoy = body('enemy-1', 'Yamask', 3, 'foe', 'Mummy');
        decoy.isDecoy = true;
        const aegislash = body('enemy-2', 'Aegislash', 4, 'foe', 'Stance Change');
        const { engine } = makeEngine(leader, [fainted, decoy, aegislash]);
        for (const other of [fainted, decoy, aegislash]) {
            expect(engine.changeAbilities([{ body: leader, ability: 'Mummy' }, { body: other, ability: 'Static' }])).toBe(false);
        }
        expect(leader.stats.abilityOverride).toBeUndefined();
        expect(aegislash.stats.abilityOverride).toBeUndefined();
    });

    it("never changes a foe on a puppet's game, nor a teammate's mirror unless its own strike is resolving", () => {
        const leader = body('player', 'Pikachu', 1, 'player', 'Static');
        const foe = body('enemy-0', 'Yamask', 2, 'foe', 'Mummy');
        const mirror = body('peer-1', 'Pikachu', 3, 'ally', 'Static');
        mirror.isRemotePeer = true;
        const { engine } = makeEngine(leader, [foe, mirror]);
        expect(engine.changeAbilities([{ body: mirror, ability: 'Mummy' }])).toBe(false);
        expect(engine.changeAbilities([{ body: mirror, ability: 'Mummy' }], mirror)).toBe(true);
        expect(mirror.stats.abilityOverride).toBe('Mummy');
        engine.puppetEnemyPhase = () => true;
        expect(engine.changeAbilities([{ body: foe, ability: 'Static' }])).toBe(false);
        expect(engine.changeAbilities([{ body: leader, ability: 'Mummy' }])).toBe(true);
    });
});

describe('Mummy and Lingering Aroma: a contact hit passes the ability on', () => {
    it("Mummy: the leader's Tackle on a wild Yamask gives the leader Mummy, with the line", () => {
        const leader = body('player', 'Machop', 1, 'player', 'Guts', 'No Guard');
        const yamask = body('enemy-0', 'Yamask', 2, 'foe', 'Mummy');
        const { engine } = makeEngine(leader, [yamask]);
        const keys = strike(leader, yamask, 'Tackle', engine);
        expect(leader.stats.abilityOverride).toBe('Mummy');
        expect(activeAbilities(leader)).toEqual(['Mummy']);
        expect(keys).toContain('dungeon.log.ability.ability-given');
    });

    it('Lingering Aroma does the same with its own name', () => {
        const leader = body('player', 'Machop', 1, 'player', 'Guts');
        const oinkologne = body('enemy-0', 'Oinkologne', 2, 'foe', 'Lingering Aroma');
        const { engine } = makeEngine(leader, [oinkologne]);
        strike(leader, oinkologne, 'Tackle', engine);
        expect(leader.stats.abilityOverride).toBe('Lingering Aroma');
    });

    it('a hit without contact, an attacker that has it already, and a locked one change nothing', () => {
        const leader = body('player', 'Charmander', 1, 'player', 'Blaze');
        const yamask = body('enemy-0', 'Yamask', 2, 'foe', 'Mummy');
        const { engine } = makeEngine(leader, [yamask]);
        expect(strike(leader, yamask, 'Ember', engine)).not.toContain('dungeon.log.ability.ability-given');
        expect(leader.stats.abilityOverride).toBeUndefined();

        const cofagrigus = body('player', 'Cofagrigus', 1, 'player', 'Mummy');
        const second = makeEngine(cofagrigus, [body('enemy-0', 'Yamask', 2, 'foe', 'Mummy')]);
        expect(strike(cofagrigus, body('enemy-0', 'Yamask', 2, 'foe', 'Mummy'), 'Tackle', second.engine)).not.toContain(
            'dungeon.log.ability.ability-given',
        );
        expect(cofagrigus.stats.abilityOverride).toBeUndefined();

        const aegislash = body('player', 'Aegislash', 1, 'player', 'Stance Change');
        const third = makeEngine(aegislash, [body('enemy-0', 'Yamask', 2, 'foe', 'Mummy')]);
        strike(aegislash, body('enemy-0', 'Yamask', 2, 'foe', 'Mummy'), 'Tackle', third.engine);
        expect(aegislash.stats.abilityOverride).toBeUndefined();
    });

    it("a holder under Gastro Acid passes nothing on", () => {
        const leader = body('player', 'Machop', 1, 'player', 'Guts');
        const yamask = body('enemy-0', 'Yamask', 2, 'foe', 'Mummy');
        yamask.statuses = [{ type: 'gastroAcid', turnsLeft: -1 }];
        const { engine } = makeEngine(leader, [yamask]);
        strike(leader, yamask, 'Tackle', engine);
        expect(leader.stats.abilityOverride).toBeUndefined();
    });

    it('draws nothing of its own', () => {
        let draws = 0;
        const counting = () => (draws++, 0.5);
        const plain = () => {
            const leader = body('player', 'Machop', 1, 'player', 'Guts');
            const foe = body('enemy-0', 'Pidgey', 2, 'foe', 'Keen Eye');
            strike(leader, foe, 'Tackle', makeEngine(leader, [foe]).engine);
        };
        const mummy = () => {
            const leader = body('player', 'Machop', 1, 'player', 'Guts');
            const foe = body('enemy-0', 'Pidgey', 2, 'foe', 'Mummy');
            strike(leader, foe, 'Tackle', makeEngine(leader, [foe]).engine);
        };
        setGameplayRng(counting);
        plain();
        const base = draws;
        draws = 0;
        mummy();
        expect(draws).toBe(base);
    });
});

describe('Wandering Spirit: a contact hit trades the two abilities', () => {
    it("the holder takes the attacker's first ability and the attacker takes Wandering Spirit", () => {
        const leader = body('player', 'Machop', 1, 'player', 'Guts', 'No Guard');
        const runerigus = body('enemy-0', 'Runerigus', 2, 'foe', 'Wandering Spirit');
        const { engine } = makeEngine(leader, [runerigus]);
        const keys = strike(leader, runerigus, 'Tackle', engine);
        expect(runerigus.stats.abilityOverride).toBe('Guts');
        expect(leader.stats.abilityOverride).toBe('Wandering Spirit');
        expect(keys).toContain('dungeon.log.ability.ability-swapped');
    });

    it("refuses an attacker whose ability is its species' own, or one with nothing working", () => {
        const aegislash = body('player', 'Aegislash', 1, 'player', 'Stance Change');
        const runerigus = body('enemy-0', 'Runerigus', 2, 'foe', 'Wandering Spirit');
        strike(aegislash, runerigus, 'Tackle', makeEngine(aegislash, [runerigus]).engine);
        expect(runerigus.stats.abilityOverride).toBeUndefined();
        expect(aegislash.stats.abilityOverride).toBeUndefined();

        const acid = body('player', 'Machop', 1, 'player', 'Guts');
        acid.statuses = [{ type: 'gastroAcid', turnsLeft: -1 }];
        const other = body('enemy-0', 'Runerigus', 2, 'foe', 'Wandering Spirit');
        strike(acid, other, 'Tackle', makeEngine(acid, [other]).engine);
        expect(other.stats.abilityOverride).toBeUndefined();
    });

    it("trades nothing when one side is another player's body the host is not resolving", () => {
        const leader = body('player', 'Machop', 1, 'player', 'Guts');
        const mirror = body('peer-1', 'Runerigus', 2, 'foe', 'Wandering Spirit');
        mirror.isRemotePeer = true;
        const { engine } = makeEngine(leader, [mirror]);
        strike(leader, mirror, 'Tackle', engine);
        expect(leader.stats.abilityOverride).toBeUndefined();
        expect(mirror.stats.abilityOverride).toBeUndefined();
    });
});

describe('Receiver: the ability of a teammate that faints', () => {
    it('a holder in reach takes the fallen teammate’s ability, and gives up Receiver', () => {
        const leader = body('player', 'Pikachu', 1, 'player', 'Static');
        const passimian = body('ally-1', 'Passimian', 2, 'ally', 'Receiver');
        const fallen = body('ally-2', 'Machop', 3, 'ally', 'Guts');
        const { engine, logged } = makeEngine(leader, [passimian, fallen]);
        fallen.stats.hp = 0;
        engine.removeEntity(fallen);
        expect(passimian.stats.abilityOverride).toBe('Guts');
        expect(logged.find(line => line.key === 'dungeon.log.ability.received')?.params).toMatchObject({
            ability: 'Receiver',
            copied: 'Guts',
        });
    });

    it('a teammate out of reach, a foe, or an ability it will not copy gives nothing', () => {
        const reach = BALANCE.abilities.teamAbilityRadius;
        const passimian = body('ally-1', 'Passimian', 2, 'ally', 'Receiver');
        const far = body('ally-2', 'Machop', 2 + reach + 1, 'ally', 'Guts');
        const foe = body('enemy-0', 'Machop', 3, 'foe', 'Guts');
        const tracer = body('ally-3', 'Ralts', 3, 'ally', 'Trace');
        const { engine } = makeEngine(body('player', 'Pikachu', 1, 'player', 'Static'), [passimian, far, foe, tracer]);
        for (const fallen of [far, foe, tracer]) {
            fallen.stats.hp = 0;
            engine.removeEntity(fallen);
        }
        expect(passimian.stats.abilityOverride).toBeUndefined();
    });
});

describe('Trace: the nearest foe’s ability, as it arrives', () => {
    const arrive = (engine: TurnEngine, arrivals: DungeonEntity[]) =>
        (engine as unknown as { applyFloorEntryAbilities(bodies: readonly DungeonEntity[]): void }).applyFloorEntryAbilities(arrivals);

    it('copies the nearest foe that has one it can copy, with the line', () => {
        const leader = body('player', 'Porygon', 1, 'player', 'Trace', 'Download');
        const near = body('enemy-0', 'Ralts', 2, 'foe', 'Trace');
        const next = body('enemy-1', 'Machop', 3, 'foe', 'Guts');
        const far = body('enemy-2', 'Pikachu', 6, 'foe', 'Static');
        const { engine, logged } = makeEngine(leader, [near, next, far]);
        arrive(engine, [leader]);
        expect(leader.stats.abilityOverride).toBe('Guts');
        expect(logged.find(line => line.key === 'dungeon.log.ability.traced')?.params).toMatchObject({
            ability: 'Trace',
            copied: 'Guts',
        });
    });

    it('a copied entry ability takes effect as it arrives: Intrepid Sword raises its Attack', () => {
        const leader = body('player', 'Porygon', 1, 'player', 'Trace');
        const zacian = body('enemy-0', 'Zacian', 2, 'foe', 'Intrepid Sword');
        const { engine } = makeEngine(leader, [zacian]);
        const before = leader.stats.statStages.atk;
        arrive(engine, [leader]);
        expect(leader.stats.abilityOverride).toBe('Intrepid Sword');
        expect(leader.stats.statStages.atk).toBeGreaterThan(before);
    });

    it("a wild holder copies the team's, and a puppet leaves the wild one to the floor host", () => {
        const leader = body('player', 'Machop', 1, 'player', 'Guts');
        const wild = body('enemy-0', 'Ralts', 2, 'foe', 'Trace');
        const { engine } = makeEngine(leader, [wild]);
        engine.puppetEnemyPhase = () => true;
        arrive(engine, [wild]);
        expect(wild.stats.abilityOverride).toBeUndefined();
        engine.puppetEnemyPhase = () => false;
        arrive(engine, [wild]);
        expect(wild.stats.abilityOverride).toBe('Guts');
    });
});

describe('on the party wire', () => {
    const wire = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

    it("rides the combat sheet whole: the host's mirror holds it, and a sheet without it is the body's own", () => {
        const owner = body('player', 'Pikachu', 1, 'player', 'Static');
        owner.stats.abilityOverride = 'Mummy';
        const sheet = parseCombatSheet(wire(combatSheetOf(owner)));
        expect(sheet?.abilityOverride).toBe('Mummy');
        const mirror = new RemotePeerEntity('bbb-peer', 'Pikachu', 10, { x: 2, y: 2 });
        applyCombatSheet(mirror, sheet!);
        expect(activeAbilities(mirror)).toEqual(['Mummy']);

        delete owner.stats.abilityOverride;
        applyCombatSheet(mirror, parseCombatSheet(wire(combatSheetOf(owner)))!);
        expect(mirror.stats.abilityOverride).toBeUndefined();
        expect(activeAbilities(mirror)).toEqual(['Static']);
    });

    it('drops an ability the dex does not know, and keeps the rest of the sheet', () => {
        const sheet = parseCombatSheet(wire({ ...SHEET, abilityOverride: 'Totally Real' }));
        expect(sheet).not.toBeNull();
        expect(sheet?.abilityOverride).toBeUndefined();
        expect(parseCombatSheet(wire({ ...SHEET, abilityOverride: 'mummy' }))?.abilityOverride).toBe('Mummy');
        expect(parseCombatSheet(wire({ ...SHEET, abilityOverride: 7 }))).toBeNull();
    });

    it("rides presence `ab`: the mirror holds it, '' is its own, and absent keeps the mirror's", () => {
        const base = { name: 'Bill', species: 'Pikachu', badge: '', floor: 2, hp: 30, maxHp: 30, x: 2, y: 2 };
        expect(parsePresence(wire({ ...base, ab: 'Lingering Aroma' }))?.ab).toBe('Lingering Aroma');
        expect(parsePresence(wire({ ...base, ab: 'Not One' }))?.ab).toBe('');
        expect(parsePresence(wire({ ...base, ab: 4 }))).toBeNull();

        const mirror = new RemotePeerEntity('bbb-peer', 'Pikachu', 10, { x: 2, y: 2 });
        applyPeerPresenceToMirror(mirror, { hp: 30, maxHp: 30, ab: 'Mummy' });
        expect(mirror.stats.abilityOverride).toBe('Mummy');
        applyPeerPresenceToMirror(mirror, { hp: 30, maxHp: 30 });
        expect(mirror.stats.abilityOverride).toBe('Mummy');
        applyPeerPresenceToMirror(mirror, { hp: 30, maxHp: 30, ab: '' });
        expect(mirror.stats.abilityOverride).toBeUndefined();
    });

    it("the floor host resolving a teammate's Tackle on a Mummy changes the mirror and reports it in `self`", () => {
        const world = partyStrikeWorld({ ...SHEET, ability: 'Static' });
        world.enemies[0].stats.ability = 'Mummy';
        delete world.enemies[0].stats.secondAbility;
        world.enemies[0].stats.maxHp = 500;
        world.enemies[0].stats.hp = 500;
        const doors: (DungeonEntity | undefined)[] = [];
        // The engine's door, as far as this needs: the mirror only as `resolving`.
        world.ctx.changeAbilities = (changes, resolving) => {
            doors.push(resolving);
            if (changes.some(change => change.body.isRemotePeer && change.body !== resolving)) return false;
            for (const change of changes) change.body.stats.abilityOverride = change.ability;
            return true;
        };
        const resolution = resolvePartyStrike(
            world.ctx,
            world.mirror,
            { moveName: 'Quick Attack', direction: 'right' },
            { floorSeed: FLOOR_SEED, seq: 1 },
            { localPeerId: 'aaa-host' },
        );
        expect(doors).toEqual([world.mirror]);
        expect(world.mirror.stats.abilityOverride).toBe('Mummy');
        expect(resolution.self.ability).toBe('Mummy');
        expect(resolution.log.some(line => line.key === 'dungeon.log.ability.ability-given')).toBe(true);
    });

    it("the owner's body takes the ability a strike's `self` names (parse: parse-combat.spec.ts)", () => {
        const leader = body('player', 'Machop', 1, 'player', 'Guts');
        const { engine } = makeEngine(leader);
        const told: string[] = [];
        engine.onAbilityChanged = changed => void told.push(changed.id);
        engine.applyOwnStrikeSelf({ ability: 'Mummy' });
        expect(leader.stats.abilityOverride).toBe('Mummy');
        expect(told).toEqual(['player']);
    });
});
