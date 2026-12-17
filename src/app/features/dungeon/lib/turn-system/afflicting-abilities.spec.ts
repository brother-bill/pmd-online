import { vi } from 'vitest';

// Same reason as ability-behaviour.spec.ts: EventBus wraps a Phaser emitter
// and the real bundle cannot boot under jsdom.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { StatusEngine, statusRefused } from './status-engine';
import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { DungeonStateManager } from '../dungeon-state';
import { Tile, TerrainType } from '../../../../shared/lib/floor-generator';
import { NEUTRAL_LOOT_KEY } from '../../../../shared/lib/items/floor-loot-pool';
import { EventBus } from '../../../../shared/events/event-bus';
import { AppEvents } from '../../../../shared/events/event-types';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { BALANCE } from '../../../../shared/config/balance.config';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, EntityAction, TurnEngineContext } from './entity-types';
import type { StatusType } from '../../../../shared/types/status';
import { pushLog } from '../../../../../testing/log-text';

/**
 * Afflictions the holder spreads (#6486, part 11): Poison Touch and Toxic
 * Chain (`strikeStatus`, the attacker's twin of `contactStatus`), Poison
 * Puppeteer, Corrosion, Cursed Body and Toxic Debris
 * (pmd-ability-effects.ts, "Afflictions the holder spreads").
 */

/** Under every one of this file's chances: a roll at it lands. */
const LANDS = 0.05;
/** Over every one of them: a roll at it misses, and the moves still hit. */
const MISSES = 0.5;

type Side = 'player' | 'ally' | 'foe';

function body(id: string, speciesName: string, x: number, side: Side, ability?: string): DungeonEntity {
    const stats = createEntityStats(speciesName, 20);
    // A body with no ability that reacts unless the test gives it one.
    stats.ability = ability ?? 'Synchronize';
    delete stats.secondAbility;
    // Room for any hit here to leave it standing.
    stats.maxHp = 500;
    stats.hp = 500;
    return {
        id,
        pokemonId: '0000',
        speciesName,
        position: { x, y: 5 },
        direction: side === 'foe' ? 'left' : 'right',
        stats,
        moves: ['Tackle'],
        statuses: [],
        isPlayer: side === 'player',
        isAlly: side === 'ally',
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

function makeContext(entities: DungeonEntity[], extra: Partial<TurnEngineContext> = {}) {
    const messages: string[] = [];
    const statusEngine = new StatusEngine(() => MISSES);
    statusEngine.getFloorBodies = () => entities.filter(e => e.stats.hp > 0);
    const context: TurnEngineContext = {
        getEntityAt: pos => entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        getWeather: () => null,
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        getAllAllies: () => entities.filter(e => e.isAlly),
        getAllEnemies: () => entities.filter(e => !e.isAlly && !e.isPlayer),
        getTeamLeader: () => entities.find(e => e.isPlayer),
        getFloorBodies: () => entities.filter(e => e.stats.hp > 0),
        applyStatusToEntity: (target, status, source, data) =>
            statusEngine.apply(target, status, pushLog(messages), source, data),
        ...extra,
    };
    return { context, messages };
}

const cast = (moveName: string | undefined): EntityAction => ({
    type: 'attack',
    ...(moveName ? { moveName } : {}),
    direction: 'right',
});

const has = (entity: DungeonEntity, status: StatusType) => (entity.statuses ?? []).some(s => s.type === status);

/** Pins the gameplay stream to `value` and counts its draws. */
function pinRng(value: number): { draws: () => number } {
    let draws = 0;
    setGameplayRng(() => {
        draws++;
        return value;
    });
    return { draws: () => draws };
}

interface Strike {
    attackerAbility?: string;
    defenderAbility?: string;
    moveName?: string;
    roll?: number;
    defenderSpecies?: string;
    /** The holder is the wild Pokémon, struck by the leader (default: the leader strikes a foe). */
    attackerSide?: Side;
    extra?: Partial<TurnEngineContext>;
}

/** A body at (1,5) strikes another at (2,5) with `moveName` (the regular attack when absent). */
function strike(opts: Strike) {
    const rng = pinRng(opts.roll ?? LANDS);
    const attackerSide = opts.attackerSide ?? 'player';
    const attacker = body(attackerSide === 'foe' ? 'enemy-0' : 'player', 'Mew', 1, attackerSide, opts.attackerAbility);
    const defender = body(attackerSide === 'foe' ? 'player' : 'enemy-0', opts.defenderSpecies ?? 'Mew', 2, attackerSide === 'foe' ? 'player' : 'foe', opts.defenderAbility);
    // Each faces the other, whichever side strikes.
    attacker.direction = 'right';
    defender.direction = 'left';
    const { context, messages } = makeContext([attacker, defender], opts.extra);
    const [result] = CombatResolver.resolve(attacker, cast(opts.moveName), context);
    return { attacker, defender, result, messages, draws: rng.draws() };
}

afterEach(() => resetGameplayRng());

describe('Poison Touch and Toxic Chain: the holder\'s own hit lays the status', () => {
    it('Poison Touch: the regular attack, a blow, poisons the target, and the status rides the result', () => {
        const { defender, result, messages } = strike({ attackerAbility: 'Poison Touch' });
        expect(result?.hit).toBe(true);
        expect(has(defender, 'poison')).toBe(true);
        expect(result?.statusApplied).toContain('poison');
        expect(messages.join('\n')).toContain('Poison Touch');
    });

    it('Poison Touch: a contact move poisons too, and a roll over the chance does not', () => {
        expect(has(strike({ attackerAbility: 'Poison Touch', moveName: 'Scratch' }).defender, 'poison')).toBe(true);
        expect(has(strike({ attackerAbility: 'Poison Touch', moveName: 'Scratch', roll: MISSES }).defender, 'poison')).toBe(false);
        expect(BALANCE.abilities.poisonTouchChance).toBeLessThan(MISSES);
        expect(BALANCE.abilities.poisonTouchChance).toBeGreaterThan(LANDS);
    });

    it('Poison Touch: a move that does not make contact poisons nothing and draws nothing more', () => {
        const held = strike({ attackerAbility: 'Poison Touch', moveName: 'Water Gun' });
        const plain = strike({ moveName: 'Water Gun' });
        expect(has(held.defender, 'poison')).toBe(false);
        expect(held.draws).toBe(plain.draws);
    });

    it('Toxic Chain: any hit, a special one too, badly poisons the target', () => {
        const { defender, result, messages } = strike({ attackerAbility: 'Toxic Chain', moveName: 'Water Gun' });
        expect(has(defender, 'badPoison')).toBe(true);
        expect(result?.statusApplied).toContain('badPoison');
        expect(messages.join('\n')).toContain('Toxic Chain');
        expect(BALANCE.abilities.toxicChainChance).toBeGreaterThan(LANDS);
    });

    it('draws only behind the ability: a strike by a body without one draws one fewer', () => {
        const held = strike({ attackerAbility: 'Toxic Chain', moveName: 'Water Gun', roll: MISSES });
        const plain = strike({ moveName: 'Water Gun', roll: MISSES });
        expect(held.draws).toBe(plain.draws + 1);
    });

    it('Shield Dust keeps it off, and says so', () => {
        const { defender, result, messages } = strike({ attackerAbility: 'Poison Touch', defenderAbility: 'Shield Dust' });
        expect(has(defender, 'poison')).toBe(false);
        expect(result?.statusApplied).not.toContain('poison');
        expect(messages.join('\n')).toContain('Shield Dust');
    });

    it('the status engine\'s immunities still hold: a Steel type is not poisoned', () => {
        expect(has(strike({ attackerAbility: 'Poison Touch', defenderSpecies: 'Magnemite' }).defender, 'poison')).toBe(false);
    });
});

describe('Corrosion: the holder\'s poison lands on Poison and Steel types', () => {
    it('is the type immunity keyed on the source', () => {
        const steel = body('enemy-0', 'Magnemite', 2, 'foe');
        const poison = body('enemy-1', 'Grimer', 3, 'foe');
        const corroder = body('player', 'Salandit', 1, 'player', 'Corrosion');
        const plain = body('ally-0', 'Mew', 0, 'ally');
        for (const target of [steel, poison]) {
            for (const status of ['poison', 'badPoison'] as const) {
                expect(statusRefused(target, status, plain), `${target.speciesName} ${status}`).toBe(true);
                expect(statusRefused(target, status), `${target.speciesName} ${status}`).toBe(true);
                expect(statusRefused(target, status, corroder), `${target.speciesName} ${status}`).toBe(false);
            }
        }
        // Only poison: a Fire type is still never burned.
        expect(statusRefused(body('enemy-2', 'Charmander', 4, 'foe'), 'burn', corroder)).toBe(true);
    });

    it('Toxic from a holder badly poisons a Steel type, and from anyone else does not', () => {
        expect(has(strike({ attackerAbility: 'Corrosion', moveName: 'Toxic', defenderSpecies: 'Magnemite', roll: MISSES }).defender, 'badPoison')).toBe(true);
        expect(has(strike({ moveName: 'Toxic', defenderSpecies: 'Magnemite', roll: MISSES }).defender, 'badPoison')).toBe(false);
    });
});

describe('Poison Puppeteer: a target the holder poisons is confused too', () => {
    it('a status move that badly poisons confuses as well, and both ride the result', () => {
        const { defender, result, messages } = strike({ attackerAbility: 'Poison Puppeteer', moveName: 'Toxic', roll: MISSES });
        expect(has(defender, 'badPoison')).toBe(true);
        expect(has(defender, 'confusion')).toBe(true);
        expect(result?.statusApplied).toEqual(expect.arrayContaining(['badPoison', 'confusion']));
        expect(messages.join('\n')).toContain('Poison Puppeteer');
    });

    it('a damaging move\'s poison confuses as well', () => {
        // Poison Sting's poison is its extra effect, rolled under the pinned draw.
        const { defender, result } = strike({ attackerAbility: 'Poison Puppeteer', moveName: 'Poison Sting' });
        expect(has(defender, 'poison')).toBe(true);
        expect(has(defender, 'confusion')).toBe(true);
        expect(result?.statusApplied).toContain('confusion');
    });

    it('confuses nobody it did not poison, and a body without it confuses nobody', () => {
        expect(has(strike({ attackerAbility: 'Poison Puppeteer', moveName: 'Water Gun' }).defender, 'confusion')).toBe(false);
        expect(has(strike({ moveName: 'Toxic', roll: MISSES }).defender, 'confusion')).toBe(false);
    });
});

describe('Cursed Body: the move that hit the holder is disabled for its user', () => {
    it('a move that damages it and leaves it standing can be disabled, named', () => {
        const { attacker, messages } = strike({ defenderAbility: 'Cursed Body', moveName: 'Water Gun' });
        const disable = (attacker.statuses ?? []).find(s => s.type === 'disable');
        expect(disable?.data?.moveName).toBe('Water Gun');
        expect(messages.join('\n')).toContain('Cursed Body');
        expect(BALANCE.abilities.cursedBodyChance).toBeGreaterThan(LANDS);
    });

    it('a roll over the chance disables nothing', () => {
        expect(has(strike({ defenderAbility: 'Cursed Body', moveName: 'Water Gun', roll: MISSES }).attacker, 'disable')).toBe(false);
    });

    it('the regular attack is no move: nothing is disabled and nothing more is drawn', () => {
        const held = strike({ defenderAbility: 'Cursed Body' });
        const plain = strike({});
        expect(has(held.attacker, 'disable')).toBe(false);
        expect(held.draws).toBe(plain.draws);
    });
});

describe('Toxic Debris: a physical hit lays a Poison Trap by the attacker', () => {
    function debris(opts: Strike) {
        const laid: { at: { x: number; y: number }; trap: string }[] = [];
        const out = strike({
            ...opts,
            defenderAbility: opts.defenderAbility ?? 'Toxic Debris',
            extra: {
                layAbilityTrap: (at, trap) => {
                    laid.push({ at: { ...at }, trap });
                    return true;
                },
            },
        });
        return { ...out, laid };
    }

    it('the leader\'s regular attack on a wild holder lays it on the leader\'s tile, and the log says so', () => {
        const { attacker, laid, messages } = debris({});
        expect(laid).toEqual([{ at: attacker.position, trap: 'Poison' }]);
        expect(messages.join('\n')).toContain('Toxic Debris');
    });

    it('a physical move lays it; a special one does not, and neither draws for it', () => {
        expect(debris({ moveName: 'Scratch' }).laid).toHaveLength(1);
        const special = debris({ moveName: 'Water Gun' });
        expect(special.laid).toHaveLength(0);
        expect(debris({ moveName: 'Scratch' }).draws).toBe(strike({ moveName: 'Scratch' }).draws);
    });

    it('a holder on the player\'s team lays none: a floor\'s traps catch only the team', () => {
        const { result, laid } = debris({ attackerSide: 'foe' });
        expect(result?.hit).toBe(true);
        expect(laid).toHaveLength(0);
    });
});

describe('TurnEngine.layAbilityTrap', () => {
    const SIZE = 7;

    function engineOn(party: boolean) {
        const tiles: Tile[][] = [];
        for (let x = 0; x < SIZE; x++) {
            tiles[x] = [];
            for (let y = 0; y < SIZE; y++) {
                const tile = new Tile();
                const edge = x === 0 || y === 0 || x === SIZE - 1 || y === SIZE - 1;
                tile.terrain_flags.terrain_type = edge ? TerrainType.TERRAIN_WALL : TerrainType.TERRAIN_NORMAL;
                tile.room_index = edge ? 0xff : 0;
                tiles[x][y] = tile;
            }
        }
        tiles[5][5].spawn_or_visibility_flags.f_stairs = true;
        tiles[4][4].spawn_or_visibility_flags.f_item = true;
        const state = new DungeonStateManager();
        state.processGenerationResult(tiles, NEUTRAL_LOOT_KEY);
        const store = {
            floorNumber: () => 3,
            looseCount: () => 1,
            removeFromInventory: vi.fn(() => 1),
            addMessage: vi.fn(),
            syncEntities: vi.fn(),
            markExplored: vi.fn(),
            setMinimapPois: vi.fn(),
            terrainData: () => null,
        };
        const player = { ...body('player', 'Mew', 3, 'player'), position: { x: 3, y: 3 } };
        const engine = new TurnEngine(
            store as never,
            new EntityGrid(),
            {
                getTileAt: (x: number, y: number) => {
                    const edge = x <= 0 || y <= 0 || x >= SIZE - 1 || y >= SIZE - 1;
                    // DmaType: 0 wall, 1 water, 2 floor; (1,1) is water.
                    return { type: edge ? 0 : x === 1 && y === 1 ? 1 : 2, roomIndex: edge ? 0xff : 0 };
                },
            } as never,
            player as never,
            state,
        );
        if (party) engine.puppetEnemyPhase = () => false;
        return { engine, state };
    }

    it('lays a seen trap on plain floor in a solo run, and the scene is told to draw it', () => {
        const { engine, state } = engineOn(false);
        const drawn: unknown[] = [];
        const onReveal = (data: unknown) => drawn.push(data);
        EventBus.on(AppEvents.TRAP_REVEALED, onReveal);
        try {
            expect(engine.layAbilityTrap({ x: 2, y: 3 }, 'Poison')).toBe(true);
        } finally {
            EventBus.off(AppEvents.TRAP_REVEALED, onReveal);
        }
        expect(state.getTileStateAt(2, 3)?.hasTrap).toEqual({ trapType: 'Poison', revealed: true });
        expect(drawn).toEqual([{ x: 2, y: 3, trapType: 'Poison' }]);
        // A second one on the same tile: it already holds a trap.
        expect(engine.layAbilityTrap({ x: 2, y: 3 }, 'Poison')).toBe(false);
    });

    it('refuses the stairs, an item, water and a wall', () => {
        const { engine, state } = engineOn(false);
        expect(engine.layAbilityTrap({ x: 5, y: 5 }, 'Poison')).toBe(false);
        expect(engine.layAbilityTrap({ x: 4, y: 4 }, 'Poison')).toBe(false);
        expect(engine.layAbilityTrap({ x: 1, y: 1 }, 'Poison')).toBe(false);
        expect(engine.layAbilityTrap({ x: 0, y: 3 }, 'Poison')).toBe(false);
        expect(state.getTileStateAt(4, 4)?.hasTrap).toBeUndefined();
    });

    it('refuses a party floor, where a laid trap has no wire field', () => {
        const { engine, state } = engineOn(true);
        expect(engine.layAbilityTrap({ x: 2, y: 3 }, 'Poison')).toBe(false);
        expect(state.getTileStateAt(2, 3)?.hasTrap).toBeUndefined();
    });
});
