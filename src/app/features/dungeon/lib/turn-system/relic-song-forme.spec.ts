import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed from the one shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { EntityGrid } from './entity-grid';
import { TurnEngine } from './turn-engine';
import { createEntityStats } from './entity-stats-factory';
import { resolvePartyStrike } from './party-strike-resolver';
import { RemotePeerEntity } from './remote-peer-entity';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { FLOOR_SEED, partyStrikeWorld } from '../../../../../testing/party-strike.harness';
import { pushLog } from '../../../../../testing/log-text';
import type { DungeonEntity, DungeonEntitySnapshot, EntityStats, TurnEngineContext } from './entity-types';
import type { Direction8 } from '../../../../shared/types/grid';

/**
 * Relic Song switches Meloetta between Aria and Pirouette (player report,
 * Discord). The resolver asks for the change once the move is used, hit or
 * miss (`switchBattleForme`), and the engine makes it (`changeForme`):
 * `reformStats` into the other forme, `formeSpecies` recorded, a log line,
 * and the scene told. Only a party-side body; an enemy keeps its forme,
 * and on a shared floor the host's ENGINE never re-forms a teammate's
 * mirror (the resolver does, `relic-song-party.spec.ts`).
 */

function body(
    overrides: Partial<DungeonEntity> & Pick<DungeonEntity, 'id' | 'speciesName'>,
): DungeonEntity {
    return {
        pokemonId: '0000',
        position: { x: 1, y: 1 },
        direction: 'right',
        stats: createEntityStats(overrides.speciesName, 30),
        moves: ['Relic Song'],
        isPlayer: false,
        isAlly: false,
        statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...overrides,
    };
}

/**
 * The resolver's board (as `volt-switch.spec.ts` builds it) over a real
 * engine: the song resolves on the board, and the forme change is the
 * engine's own `changeForme`, wired the way the engine wires its context.
 */
function makeEngine(leader: DungeonEntity, others: DungeonEntity[]) {
    const entities = [leader, ...others];
    const grid = new EntityGrid();
    for (const entity of entities) grid.add(entity);
    const messages: string[] = [];
    const store = { inventory: () => [], addMessage: pushLog(messages), syncEntities: vi.fn(), setPhase: vi.fn() };
    const turnEngine = new TurnEngine(
        store as never,
        grid,
        { getTileAt: () => null } as never,
        leader as never,
        {} as never,
    );
    turnEngine.setEnemies(others.filter(entity => !entity.isAlly && !entity.isPlayer));
    const changed: string[] = [];
    turnEngine.onFormeChanged = entity => changed.push(`${entity.id}:${entity.formeSpecies ?? 'base'}`);
    const context: TurnEngineContext = {
        getEntityAt: pos => entities.find(e => e.stats.hp > 0 && e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        getRoomIndex: () => 1,
        getEntitiesById: id => entities.find(e => e.id === id),
        getAllCombatants: () => entities.filter(e => e.stats.hp > 0),
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        changeForme: (body, formeSpecies) => turnEngine.changeForme(body, formeSpecies),
    };
    return { engine: turnEngine, context, messages, store, changed };
}

function relicSong(user: DungeonEntity, context: TurnEngineContext, direction: Direction8 = user.direction) {
    return CombatResolver.resolve(user, { type: 'attack', moveName: 'Relic Song', direction }, context);
}

/** The species share and everything a forme decides. */
function formeNumbers(stats: EntityStats) {
    const { maxHp, atk, def, spAtk, spDef, speed, types, ability, secondAbility } = stats;
    return { maxHp, atk, def, spAtk, spDef, speed, types, ability, secondAbility };
}

function meloettaLeader(): DungeonEntity {
    return body({
        id: 'player',
        speciesName: 'Meloetta',
        pokemonId: '0648',
        isPlayer: true,
        position: { x: 2, y: 2 },
    });
}

function rattata(x = 3, y = 2): DungeonEntity {
    return body({ id: 'foe', speciesName: 'Rattata', position: { x, y }, direction: 'left', moves: ['Tackle'] });
}

beforeEach(() => setGameplayRng(() => 0.5));
afterEach(() => resetGameplayRng());

describe('Relic Song switches a party Meloetta between Aria and Pirouette', () => {
    it('Aria → Pirouette: Normal/Fighting, the Pirouette stats, and the log says so', () => {
        const leader = meloettaLeader();
        const foe = rattata();
        const { context, messages, changed, store } = makeEngine(leader, [foe]);
        const aria = formeNumbers(leader.stats);
        const pirouette = formeNumbers(createEntityStats('Meloetta-Pirouette', 30));

        const results = relicSong(leader, context);

        expect(results[0]).toMatchObject({ hit: true, targetId: foe.id });
        expect(results[0].damage).toBeGreaterThan(0);
        expect(leader.formeSpecies).toBe('Meloetta-Pirouette');
        expect(leader.speciesName).toBe('Meloetta');
        expect(leader.stats.types).toEqual(['Normal', 'Fighting']);
        expect(aria.types).toEqual(['Normal', 'Psychic']);
        expect(leader.stats.ability).toBe(pirouette.ability);
        // The species share moved: Pirouette hits harder and is faster,
        // Aria's special side is gone.
        expect(leader.stats.atk - aria.atk).toBe(pirouette.atk - createEntityStats('Meloetta', 30).atk);
        expect(leader.stats.atk).toBeGreaterThan(aria.atk);
        expect(leader.stats.speed).toBeGreaterThan(aria.speed);
        expect(leader.stats.spAtk).toBeLessThan(aria.spAtk);
        expect(messages).toContain('Meloetta changed into its Pirouette Forme!');
        expect(changed).toEqual(['player:Meloetta-Pirouette']);
        expect(store.syncEntities).toHaveBeenCalled();
    });

    it("the HUD snapshot carries each party body's coat and looks", () => {
        const looks = { arrivedAs: { name: 'Unown-B' } };
        const leader = Object.assign(meloettaLeader(), { isShiny: true, looks });
        const { context, store } = makeEngine(leader, [rattata()]);
        relicSong(leader, context);
        const calls = store.syncEntities.mock.calls;
        const snapshots = calls[calls.length - 1][0] as DungeonEntitySnapshot[];
        expect(snapshots.find(snapshot => snapshot.id === 'player')).toMatchObject({ isShiny: true, looks });
    });

    // Owner playtest 2026-12-10: the body switched and the HUD's face did
    // not. The HUD draws from the store's snapshot, so the forme rides on it.
    it('the HUD snapshot carries the forme, and drops it back in Aria', () => {
        const leader = meloettaLeader();
        const { context, store } = makeEngine(leader, [rattata()]);
        const shown = () => {
            const calls = store.syncEntities.mock.calls;
            const snapshots = calls[calls.length - 1][0] as DungeonEntitySnapshot[];
            return snapshots.find(snapshot => snapshot.id === 'player')!;
        };

        relicSong(leader, context);
        expect(shown().speciesName).toBe('Meloetta');
        expect(shown().formeSpecies).toBe('Meloetta-Pirouette');

        relicSong(leader, context);
        expect(leader.formeSpecies).toBeUndefined();
        expect(shown()).not.toHaveProperty('formeSpecies');
    });

    it('Pirouette → Aria on the next use, back to exactly the numbers it started with', () => {
        const leader = meloettaLeader();
        const { context, messages, changed } = makeEngine(leader, [rattata()]);
        const start = formeNumbers(leader.stats);

        relicSong(leader, context);
        relicSong(leader, context);

        expect(leader.formeSpecies).toBeUndefined();
        expect(formeNumbers(leader.stats)).toEqual(start);
        expect(messages).toContain('Meloetta changed into its Aria Forme!');
        expect(changed).toEqual(['player:Meloetta-Pirouette', 'player:base']);
    });

    it('keeps what was earned on top of the species share, and HP its fraction', () => {
        const leader = meloettaLeader();
        leader.stats.atk += 7; // a Protein, say
        leader.stats.hp = Math.floor(leader.stats.maxHp / 2);
        const { engine } = makeEngine(leader, []);

        engine.changeForme(leader, 'Meloetta-Pirouette');

        const pirouette = createEntityStats('Meloetta-Pirouette', 30);
        expect(leader.stats.atk).toBe(pirouette.atk + 7);
        expect(leader.stats.hp / leader.stats.maxHp).toBeCloseTo(0.5, 1);
    });

    it('a miss still switches it: the move was used', () => {
        const leader = meloettaLeader();
        const foe = rattata();
        foe.stats.statStages = { ...foe.stats.statStages, evasion: 20 };
        const { context } = makeEngine(leader, [foe]);
        setGameplayRng(() => 0.999);
        const hpBefore = foe.stats.hp;

        const results = relicSong(leader, context);

        expect(results.map(result => result.targetId)).toEqual(['foe']);
        expect(results.some(result => result.hit)).toBe(false);
        expect(foe.stats.hp).toBe(hpBefore);
        expect(leader.formeSpecies).toBe('Meloetta-Pirouette');
    });

    it('so does a song with nobody in range', () => {
        const leader = meloettaLeader();
        const { context } = makeEngine(leader, []);

        const results = relicSong(leader, context);

        expect(results.some(result => result.hit)).toBe(false);
        expect(leader.formeSpecies).toBe('Meloetta-Pirouette');
        expect(leader.stats.types).toEqual(['Normal', 'Fighting']);
    });

    it('an ally Meloetta switches too', () => {
        const leader = body({ id: 'player', speciesName: 'Pikachu', isPlayer: true, position: { x: 0, y: 0 } });
        const ally = body({ id: 'ally', speciesName: 'Meloetta', isAlly: true, position: { x: 2, y: 2 } });
        const escort = body({ id: 'escort-1', speciesName: 'Pidgey', isAlly: true, position: { x: 0, y: 4 } });
        ally.isRosterMember = true;
        const { context, changed, store } = makeEngine(leader, [ally, escort, rattata()]);

        relicSong(ally, context);

        expect(ally.formeSpecies).toBe('Meloetta-Pirouette');
        expect(ally.stats.types).toEqual(['Normal', 'Fighting']);
        expect(changed).toEqual(['ally:Meloetta-Pirouette']);
        const calls = store.syncEntities.mock.calls;
        const snapshots = calls[calls.length - 1][0] as DungeonEntitySnapshot[];
        expect(snapshots.find(snapshot => snapshot.id === 'ally')?.formeSpecies).toBe('Meloetta-Pirouette');
        // The HUD hears which allies are the player's own: it rings only their EXP.
        expect(snapshots.filter(snapshot => snapshot.isRosterMember).map(snapshot => snapshot.id)).toEqual(['ally']);
    });

    it('a Pokémon that is not Meloetta sings Relic Song and stays as it is', () => {
        const leader = body({ id: 'player', speciesName: 'Chatot', isPlayer: true, position: { x: 2, y: 2 } });
        const { context, messages, changed } = makeEngine(leader, [rattata()]);
        const before = formeNumbers(leader.stats);

        relicSong(leader, context);

        expect(leader.formeSpecies).toBeUndefined();
        expect(formeNumbers(leader.stats)).toEqual(before);
        expect(messages.some(line => line.includes('changed into'))).toBe(false);
        expect(changed).toEqual([]);
    });

    it('a Meloetta using any other move stays as it is', () => {
        const leader = meloettaLeader();
        const { context } = makeEngine(leader, [rattata()]);

        CombatResolver.resolve(leader, { type: 'attack', moveName: 'Tackle', direction: 'right' }, context);

        expect(leader.formeSpecies).toBeUndefined();
    });

    it('a fainted body is not re-formed', () => {
        const leader = meloettaLeader();
        const { engine } = makeEngine(leader, []);
        leader.stats.hp = 0;

        expect(engine.changeForme(leader, 'Meloetta-Pirouette')).toBe(false);
        expect(leader.formeSpecies).toBeUndefined();
    });

    it('draws nothing: the seeded stream is the same length as a Chatot singing it', () => {
        const draws = (species: string) => {
            let count = 0;
            setGameplayRng(() => {
                count++;
                return 0.5;
            });
            const leader = body({ id: 'player', speciesName: species, isPlayer: true, position: { x: 2, y: 2 } });
            const { context } = makeEngine(leader, [rattata()]);
            relicSong(leader, context);
            return count;
        };
        expect(draws('Meloetta')).toBe(draws('Chatot'));
    });
});

describe('an enemy Meloetta keeps its forme (out of scope: nothing redraws a foe yet)', () => {
    it('sings Relic Song at the leader and stays in Aria', () => {
        const leader = body({ id: 'player', speciesName: 'Pikachu', isPlayer: true, position: { x: 3, y: 2 } });
        const wild = body({ id: 'wild', speciesName: 'Meloetta', position: { x: 2, y: 2 } });
        const { context, changed } = makeEngine(leader, [wild]);
        const before = formeNumbers(wild.stats);

        relicSong(wild, context);

        expect(wild.formeSpecies).toBeUndefined();
        expect(formeNumbers(wild.stats)).toEqual(before);
        expect(changed).toEqual([]);
    });

    it('the engine refuses to re-form one even when asked directly', () => {
        const leader = body({ id: 'player', speciesName: 'Pikachu', isPlayer: true, position: { x: 0, y: 0 } });
        const wild = body({ id: 'wild', speciesName: 'Meloetta', position: { x: 2, y: 2 } });
        const { engine } = makeEngine(leader, [wild]);

        expect(engine.changeForme(wild, 'Meloetta-Pirouette')).toBe(false);
        expect(wild.formeSpecies).toBeUndefined();
    });
});

describe("on a shared floor the host's engine never re-forms a teammate's mirror", () => {
    it('resolves the song and re-forms the mirror in the resolver, never through the engine', () => {
        const base = partyStrikeWorld();
        const mirror = new RemotePeerEntity('bbb-peer', 'Meloetta', 30, { x: 2, y: 2 });
        mirror.direction = 'right';
        const ctx: TurnEngineContext = {
            ...base.ctx,
            getEntityAt: pos =>
                mirror.position.x === pos.x && mirror.position.y === pos.y ? mirror : base.ctx.getEntityAt(pos),
            changeForme: () => {
                throw new Error("a teammate's forme is never changed by the host's engine");
            },
        };
        const resolution = resolvePartyStrike(
            ctx,
            mirror,
            { moveName: 'Relic Song', direction: 'right' },
            { floorSeed: FLOOR_SEED, seq: 1 },
            { localPeerId: 'aaa-host' },
        );

        expect(resolution.strikes.length).toBeGreaterThan(0);
        // Host-recorded (`resolvePartyStrike`): the mirror is in Pirouette,
        // the owner is told through `self.forme`, and no log prints it.
        expect(mirror.formeSpecies).toBe('Meloetta-Pirouette');
        expect(mirror.stats.types).toEqual(['Normal', 'Fighting']);
        expect(resolution.self.forme).toBe('Meloetta-Pirouette');
        expect(resolution.log.some(line => line.key === 'dungeon.log.combat.forme-changed')).toBe(false);
    });

    it("the engine refuses a mirror too, should one reach it", () => {
        const leader = body({ id: 'player', speciesName: 'Pikachu', isPlayer: true, position: { x: 0, y: 0 } });
        const { engine } = makeEngine(leader, []);
        const mirror = new RemotePeerEntity('bbb-peer', 'Meloetta', 30, { x: 2, y: 2 });

        expect(engine.changeForme(mirror, 'Meloetta-Pirouette')).toBe(false);
        expect((mirror as DungeonEntity).formeSpecies).toBeUndefined();
    });
});
