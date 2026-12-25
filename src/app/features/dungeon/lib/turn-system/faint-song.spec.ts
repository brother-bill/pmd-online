import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics (see `src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { BALANCE } from '../../../../shared/config/balance.config';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { pushLog, pushLogKeys } from '../../../../../testing/log-text';
import { createEntityStats } from './entity-stats-factory';
import { EntityGrid } from './entity-grid';
import { rollFaintSong, singsAsItFaints } from './faint-song';
import { StatusEngine, hasStatus } from './status-engine';
import { TurnEngine } from './turn-engine';
import type { DungeonEntity, TurnEngineContext } from './entity-types';

/**
 * The Pit's faint song (owner 2026-12-10, epic #84): in the Pit of 104
 * Trials, and only there, a wild Pokémon that faints very rarely sings
 * Perish Song (`BALANCE.pitFaintPerishSongChance`). What is pinned:
 *  - the number is the owner's 0.25%, and the engine's
 *    default is 0, which draws NOTHING (no other dungeon's stream moves);
 *  - one draw per wild faint; only a wild sings (no boss, decoy, calm
 *    shopkeeper or teammate);
 *  - when it lands, every foe of the singer on the floor hears it, with no
 *    second accuracy roll, and never the other wilds; Protect and
 *    Soundproof still keep it out, and a body already counting down keeps
 *    its count;
 *  - the engine's `defeatEntity` asks it, and logs the line.
 */

/** Under any chance above 0: the song is sung. */
const SING = 0;
/** At or over the Pit's chance: it is not. */
const QUIET = 0.5;

function body(
    overrides: Partial<DungeonEntity> & Pick<DungeonEntity, 'id' | 'speciesName'>,
    level = 20,
): DungeonEntity {
    return {
        pokemonId: '0000',
        position: { x: 1, y: 1 },
        direction: 'right',
        stats: createEntityStats(overrides.speciesName, level),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...overrides,
    };
}

/** The leader, a partner, the fallen wild and one more wild far away. */
function floor() {
    const leader = body({ id: 'player', speciesName: 'Pikachu', position: { x: 1, y: 1 }, isPlayer: true });
    const partner = body({ id: 'ally-1', speciesName: 'Chikorita', position: { x: 2, y: 1 }, isAlly: true });
    const fallen = body({ id: 'enemy-0', speciesName: 'Misdreavus', position: { x: 3, y: 1 } });
    const other = body({ id: 'enemy-1', speciesName: 'Zubat', position: { x: 30, y: 30 } });
    fallen.stats.hp = 0;
    const entities = [leader, partner, fallen, other];
    const keys: string[] = [];
    const messages: string[] = [];
    const log = pushLog(messages);
    const logKey = pushLogKeys(keys);
    const say: TurnEngineContext['addMessage'] = (key, params) => {
        log(key, params);
        logKey(key, params);
    };
    const statusEngine = new StatusEngine(() => 0.5);
    const board: Pick<TurnEngineContext, 'addMessage' | 'getAllCombatants' | 'applyStatusToEntity'> = {
        addMessage: say,
        getAllCombatants: () => entities.filter(e => e.stats.hp > 0),
        applyStatusToEntity: (target, status, source, data) => statusEngine.apply(target, status, say, source, data),
    };
    return { leader, partner, fallen, other, board, keys, messages, statusEngine };
}

/** Pin the stream to `value` and count every draw. */
function pinDraws(value: number): { count: () => number } {
    let draws = 0;
    setGameplayRng(() => {
        draws++;
        return value;
    });
    return { count: () => draws };
}

afterEach(() => resetGameplayRng());

describe('the faint song: the number', () => {
    it('is the owner\'s 0.25% (2026-12-24)', () => {
        expect(BALANCE.pitFaintPerishSongChance).toBe(0.0025);
    });

    it('sings just under 0.25% and stays quiet at it, so a draw that sang at the old 1% no longer does', () => {
        for (const [draw, sung] of [[0.0024, true], [0.0025, false], [0.0099, false]] as const) {
            const { fallen, board } = floor();
            pinDraws(draw);
            expect(rollFaintSong(fallen, BALANCE.pitFaintPerishSongChance, board).length > 0, `draw ${draw}`).toBe(sung);
        }
    });
});

describe('the faint song: who sings', () => {
    it('a wild Pokémon does', () => {
        expect(singsAsItFaints(floor().fallen)).toBe(true);
    });

    it('a boss, a decoy, a calm shopkeeper, a teammate and a peer never do, and draw nothing', () => {
        const { leader, partner, board } = floor();
        const fallen = [
            body({ id: 'boss', speciesName: 'Dusknoir', isBoss: true }),
            body({ id: 'decoy', speciesName: 'Pikachu', isDecoy: true }),
            body({ id: 'kecleon', speciesName: 'Kecleon', isPassive: true }),
            body({ id: 'peer', speciesName: 'Eevee', isRemotePeer: true }),
            partner,
        ];
        const draws = pinDraws(SING);
        for (const singer of fallen) {
            expect(singsAsItFaints(singer)).toBe(false);
            expect(rollFaintSong(singer, 1, board)).toEqual([]);
        }
        expect(draws.count()).toBe(0);
        expect(hasStatus(leader, 'perishSong')).toBe(false);
    });
});

describe('the faint song: the roll', () => {
    it('draws nothing at all where the chance is 0, which is everywhere but the Pit', () => {
        const { fallen, leader, board, keys } = floor();
        const draws = pinDraws(SING);
        expect(rollFaintSong(fallen, 0, board)).toEqual([]);
        expect(draws.count()).toBe(0);
        expect(hasStatus(leader, 'perishSong')).toBe(false);
        expect(keys).toEqual([]);
    });

    it('draws once, and a miss says and does nothing', () => {
        const { fallen, leader, partner, board, keys } = floor();
        const draws = pinDraws(QUIET);
        expect(rollFaintSong(fallen, BALANCE.pitFaintPerishSongChance, board)).toEqual([]);
        expect(draws.count()).toBe(1);
        expect(hasStatus(leader, 'perishSong')).toBe(false);
        expect(hasStatus(partner, 'perishSong')).toBe(false);
        expect(keys).toEqual([]);
    });

    it('a hit is sung out loud, and the whole team hears it with no second roll', () => {
        const { fallen, leader, partner, other, board, keys, messages } = floor();
        const draws = pinDraws(SING);
        const heard = rollFaintSong(fallen, BALANCE.pitFaintPerishSongChance, board);
        expect(heard.map(e => e.id)).toEqual([leader.id, partner.id]);
        // One draw: Perish Song's 15 accuracy is not rolled again per hearer.
        expect(draws.count()).toBe(1);
        expect(hasStatus(leader, 'perishSong')).toBe(true);
        expect(hasStatus(partner, 'perishSong')).toBe(true);
        expect(keys[0]).toBe('dungeon.log.status.perishSong.faint-song');
        expect(messages[0]).toContain('Misdreavus');
        expect(messages[0]).toMatch(/Perish Song/);
        expect(keys.filter(k => k === 'dungeon.log.status.perishSong.applied')).toHaveLength(2);
        // Its own side is not its foe, however far away.
        expect(hasStatus(other, 'perishSong')).toBe(false);
        expect(hasStatus(fallen, 'perishSong')).toBe(false);
    });

    it('counts down the same turns as the move', () => {
        const { fallen, leader, board } = floor();
        pinDraws(SING);
        rollFaintSong(fallen, BALANCE.pitFaintPerishSongChance, board);
        const status = leader.statuses?.find(s => s.type === 'perishSong');
        expect(status?.turnsLeft).toBe(BALANCE.perishSongTurns);
    });
});

describe('the faint song: what keeps it out', () => {
    beforeEach(() => pinDraws(SING));

    it('Soundproof', () => {
        const { fallen, leader, partner, board, keys } = floor();
        leader.stats.ability = 'Soundproof';
        rollFaintSong(fallen, 1, board);
        expect(hasStatus(leader, 'perishSong')).toBe(false);
        expect(hasStatus(partner, 'perishSong')).toBe(true);
        expect(keys).toContain('dungeon.log.ability.blocked-move');
    });

    it('Protect', () => {
        const { fallen, leader, partner, board, statusEngine } = floor();
        statusEngine.apply(partner, 'protect');
        rollFaintSong(fallen, 1, board);
        expect(hasStatus(partner, 'perishSong')).toBe(false);
        expect(hasStatus(leader, 'perishSong')).toBe(true);
    });

    it('the sky: a teammate mid-Fly is out of the song\'s reach, as from the move', () => {
        const { fallen, leader, partner, board } = floor();
        partner.stats.charging = { moveName: 'Fly', direction: 'right' };
        rollFaintSong(fallen, 1, board);
        expect(hasStatus(partner, 'perishSong')).toBe(false);
        expect(hasStatus(leader, 'perishSong')).toBe(true);
    });

    it('a count already running is kept, not restarted', () => {
        const { fallen, leader, board, statusEngine } = floor();
        statusEngine.apply(leader, 'perishSong');
        const status = leader.statuses!.find(s => s.type === 'perishSong')!;
        status.turnsLeft = 1;
        rollFaintSong(fallen, 1, board);
        expect(leader.statuses!.filter(s => s.type === 'perishSong')).toHaveLength(1);
        expect(leader.statuses!.find(s => s.type === 'perishSong')!.turnsLeft).toBe(1);
    });
});

describe('the faint song: the engine asks it on a wild faint', () => {
    function makeEngine() {
        const messages: string[] = [];
        const keys: string[] = [];
        const log = pushLog(messages);
        const logKey = pushLogKeys(keys);
        const store = {
            inventory: () => [],
            addMessage: (key: string, params?: Record<string, unknown>) => {
                log(key, params as never);
                logKey(key, params as never);
            },
            setEndReason: vi.fn(),
            endDungeon: vi.fn(),
            syncEntities: vi.fn(),
            markExplored: vi.fn(),
            setMinimapPois: vi.fn(),
            terrainData: () => null,
            allyTacticFor: () => 'normal' as const,
        };
        const wild = body({ id: 'enemy-0', speciesName: 'Misdreavus', position: { x: 3, y: 3 }, statuses: [] } as never);
        const partner = body({ id: 'ally-1', speciesName: 'Chikorita', position: { x: 2, y: 3 }, isAlly: true });
        const grid = new EntityGrid();
        grid.add(wild);
        grid.add(partner);
        const player = {
            id: 'player',
            speciesName: 'Pikachu',
            pokemonId: '0025',
            position: { x: 1, y: 3 },
            direction: 'down' as const,
            stats: createEntityStats('Pikachu', 30),
            moves: ['Thunderbolt'],
            isPlayer: true,
            isAlly: false,
            lockInput: vi.fn(),
        };
        const engine = new TurnEngine(
            store as never,
            grid,
            { getTileAt: () => null } as never,
            player as never,
            {
                getStairLocations: () => [],
                getItemLocations: () => [],
                getTrapLocations: () => [],
                getBuriedItemLocations: () => [],
            } as never,
        );
        engine.setEnemies([wild]);
        engine.isXpDisabled = () => true;
        wild.stats.hp = 0;
        return { engine, wild, partner, player: player as unknown as DungeonEntity, keys };
    }

    it('in the Pit: the team hears it as the wild goes down', async () => {
        const { engine, wild, partner, player, keys } = makeEngine();
        engine.setFaintSongChance(BALANCE.pitFaintPerishSongChance);
        pinDraws(SING);
        await engine.defeatEntity(wild);
        expect(keys).toContain('dungeon.log.status.perishSong.faint-song');
        expect(hasStatus(player, 'perishSong')).toBe(true);
        expect(hasStatus(partner, 'perishSong')).toBe(true);
    });

    it('anywhere else (the default): never, and one draw fewer than the Pit takes', async () => {
        const plain = makeEngine();
        const plainDraws = pinDraws(SING);
        await plain.engine.defeatEntity(plain.wild);
        expect(plain.keys).not.toContain('dungeon.log.status.perishSong.faint-song');
        expect(hasStatus(plain.player, 'perishSong')).toBe(false);

        const pit = makeEngine();
        pit.engine.setFaintSongChance(BALANCE.pitFaintPerishSongChance);
        const pitDraws = pinDraws(QUIET);
        await pit.engine.defeatEntity(pit.wild);
        expect(pitDraws.count()).toBe(plainDraws.count() + 1);
        expect(hasStatus(pit.player, 'perishSong')).toBe(false);
    });

    it('refuses a chance that is not a number above 0', async () => {
        const { engine, wild, player } = makeEngine();
        engine.setFaintSongChance(Number.NaN);
        const draws = pinDraws(SING);
        await engine.defeatEntity(wild);
        expect(hasStatus(player, 'perishSong')).toBe(false);
        expect(draws.count()).toBe(0);
    });
});
