import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { DungeonScene } from './dungeon.scene';
import { resolveHostedStrike } from './host-strike';
import { AttackTimeline } from '../lib/turn-system/attack-timeline';
import { RemotePeerEntity, applyPeerPresenceToMirror } from '../lib/turn-system/remote-peer-entity';
import { AppEvents, EventBus, type EventMap } from '../../../shared/events';
import { setGameplayRng } from '../../../shared/lib/util/rng';
import { ITEM_REGISTRY } from '../../../shared/config/item-registry';
import { BALANCE } from '../../../shared/config/balance.config';
import { toLogLine, type LogLine } from '../../../shared/lib/log-line/log-line';
import { getPMDMove, pmdGenerations } from '../../../shared/lib/pokemon-data';
import { isMoveImplemented, isSharedSelfMove } from '../lib/turn-system/move-support';
import type { StatusType } from '../../../shared/types/status';
import { DOJO_DEFAULT_RULESET } from '../../multiplayer/lib/dojo-ruleset';
import { createEntityStats } from '../lib/turn-system/entity-stats-factory';
import type { StatusEngine } from '../lib/turn-system/status-engine';
import type { EntityGrid } from '../lib/turn-system/entity-grid';
import type { DungeonEntity } from '../lib/turn-system/entity-types';
import { FLOOR_SEED } from '../../../../testing/party-strike.harness';
import { FakeNet, dungeonPresence } from '../../../../testing/floor-sync-net.harness';
import { type CoopClient, FIGHT, GUEST, HOST, coopClient } from '../../../../testing/coop-client.harness';

/**
 * In-game report 2026-12-25: a player's Life Dew said its friend regained HP,
 * and the friend's own screen never gave it. The floor host's strike left
 * its hits on teammates out of `strikeResolved` and sent them as friendly
 * fire, which carried damage and statuses only, so a heal, a cure or a stat
 * raise reached nobody.
 *
 * Real clients on one fake wire (`coop-client.harness.ts`), each under a
 * `DungeonScene` wired the way `create()` wires a strike: the caster's own
 * engine casts, and what the hurt player's own body and log say is the
 * assertion.
 */

type Call = (...args: unknown[]) => unknown;
const call = (scene: DungeonScene, method: string, ...args: unknown[]) =>
    ((DungeonScene.prototype as unknown as Record<string, Call>)[method]).call(scene, ...args);

const THIRD = 'ccc-guest';
const FOURTH = 'ddd-guest';
const NAMES: Record<string, string> = { [HOST]: 'Eevee', [GUEST]: 'Marill', [THIRD]: 'Snubbull', [FOURTH]: 'Oddish' };
const SEATS = [HOST, GUEST, THIRD, FOURTH].map((peerId, i) => ({ peerId, pos: { x: 5 + i, y: 5 }, roomIndex: 0 }));
/** The round the caster casts in; everybody else waits. */
const CAST_ROUND = 1;
const LAST_ROUND = 3;

/** One room holds everybody: the harness's board has no tiles of its own. */
const inRoom = ({ x, y }: { x: number; y: number }): boolean => x >= 0 && y >= 0 && x < 12 && y < 12;

interface Player extends CoopClient {
    scene: DungeonScene;
    body: DungeonEntity;
    mirrors: Map<string, RemotePeerEntity>;
    lines: () => LogLine[];
}

const LUNAR_VEIL = Object.values(ITEM_REGISTRY).find(item => item.name === 'Lunar Veil')!.id;

/** What a move can leave on a body that its owner's game goes on reading. */
interface BodyState {
    hp: number;
    stages: Record<string, number>;
    speed: number;
    statuses: string[];
    types: string[];
    stockpile: number;
    ability?: string;
    grudge: boolean;
}

function stateOf(body: DungeonEntity): BodyState {
    return {
        hp: body.stats.hp,
        stages: { ...body.stats.statStages },
        speed: body.stats.travelSpeed ?? 1,
        statuses: (body.statuses ?? []).map(({ type, data }) => (data?.moveName ? `${type}:${data.moveName}` : type)).sort(),
        types: [...body.stats.types],
        stockpile: body.stats.stockpile ?? 0,
        ability: body.stats.abilityOverride,
        grudge: body.stats.grudge === true,
    };
}

/** The fields of `after` that `before` does not have: what a move did to a body. */
function changed(before: BodyState, after: BodyState | undefined): Partial<BodyState> {
    return Object.fromEntries(
        Object.entries(after ?? {}).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(before[key as keyof BodyState])),
    );
}

interface Scenario {
    /** How everybody but the caster stands before it. */
    hurt?: (body: DungeonEntity) => void;
    /** How the caster stands before it. */
    caster?: (body: DungeonEntity) => void;
    /** Every seat is an arena's (2v2 for four, 1v1 for two). */
    arena?: boolean;
    /** Lunar Veil in the caster's bag: a move on itself reaches its team. */
    veil?: boolean;
    hail?: boolean;
}

describe('what one player’s move does to another player’s Pokémon', () => {
    let net: FakeNet;
    let players: Player[];
    let offBus: (() => void)[];
    /** The caster's own copy of each other player, as its engine left it at the strike (the host's strike only). */
    let resolved: Map<string, BodyState>;

    beforeEach(() => {
        vi.useFakeTimers();
        net = new FakeNet();
        players = [];
        offBus = [];
        resolved = new Map();
    });

    afterEach(async () => {
        await leave();
        vi.useRealTimers();
    });

    async function leave(): Promise<void> {
        for (const off of offBus.splice(0)) off();
        for (const player of players.splice(0)) await player.stop();
    }

    function join(id: string, ids: readonly string[], caster: string, move: string, scenario: Scenario): Player {
        let cast = false;
        const seat = SEATS.find(s => s.peerId === id)!;
        const client = coopClient(
            net, id, ids.find(other => other !== id)!,
            round => {
                if (id === caster && round === CAST_ROUND && !cast) {
                    cast = true;
                    return { type: 'attack', moveName: move, direction: id === HOST ? 'right' : 'left' };
                }
                return round < LAST_ROUND ? { type: 'wait' } : null;
            },
            { spawns: SEATS.filter(s => ids.includes(s.peerId)), fight: FIGHT },
            {
                moves: ['Tackle', move],
                ...(scenario.arena
                    ? { arena: { ruleset: { ...DOJO_DEFAULT_RULESET, mode: ids.length === 4 ? '2v2' : '1v1' }, seats: [...ids] } }
                    : {}),
            },
        );
        client.session.presence = ids.filter(other => other !== id).map(other => dungeonPresence(other, 1));
        const { engine, sync } = client;
        const body = client.player as unknown as DungeonEntity;
        const speciesName = NAMES[id];
        Object.assign(body, {
            speciesName, stats: createEntityStats(speciesName, 10),
            position: { ...seat.pos }, direction: id === HOST ? 'right' : 'left',
            playResolvedSwing: () => undefined, getAttackAnimMs: () => 0,
        });
        body.stats.maxHp = 100;
        body.stats.hp = 40;
        vi.spyOn(engine, 'isWalkable').mockImplementation(inRoom);
        vi.spyOn(engine, 'getRoomIndex').mockImplementation(at => (inRoom(at) ? 0 : 0xff));
        vi.spyOn(engine as unknown as { applyNaturalRegen(): void }, 'applyNaturalRegen').mockReturnValue();
        // A round's own wear and tear is not the subject.
        vi.spyOn((engine as unknown as { statusEngine: StatusEngine }).statusEngine, 'tick').mockReturnValue({ damage: 0 });
        Object.assign(client.store, { addDamageTrace: vi.fn(), setFloorCondition: vi.fn(), floorConditions: () => [], setWeather: vi.fn(), setMpSpectating: vi.fn() });

        const mirrors = new Map<string, RemotePeerEntity>();
        const grid = (engine as unknown as { entityGrid: EntityGrid }).entityGrid;
        grid.add(body);
        const scene = Object.assign(Object.create(DungeonScene.prototype), {
            time: { get now() { return Date.now(); }, delayedCall: (ms: number, run: () => void) => setTimeout(run, ms) },
            attackTimeline: new AttackTimeline({ now: () => Date.now(), after: (ms, run) => void setTimeout(run, ms) }, 2000),
            partyPresenceController: { ghosts: new Map(), statusRigs: new Map() },
            strikeFaints: new Map(),
            ownStrikes: new Map(),
            lastEnemyHpSync: new Map(),
            peerMirrors: mirrors,
            entityGrid: grid,
            turnEngine: engine,
            floorSync: sync,
            playerAdapter: body,
            session: {
                selfId: id, isActive: () => true,
                peers: () => ids.filter(other => other !== id).map(peerId => ({ peerId, name: NAMES[peerId] })),
            },
            dungeonTurnStore: { addMessage: client.log, floorNumber: () => 1 },
        }) as DungeonScene;

        // ── DungeonScene.create()'s wiring of a strike ──
        engine.localPeerId = () => id;
        engine.onPlayerStrikeResolving = () => sync.holdStrikeReports();
        engine.onPlayerStrikeHit = strike => {
            for (const [other, mirror] of mirrors) resolved.set(other, stateOf(mirror));
            call(scene, 'mirrorStrikeToParty', strike);
        };
        engine.strikesViaHost = () => sync.strikesViaHost();
        engine.onHostStrike = strike => call(scene, 'sendOwnStrike', strike) as never;
        sync.onStrikeResolved = (strike, hosting) => call(scene, 'renderResolvedStrike', strike, hosting) as never;
        sync.onOwnStrikeResolved = strike => void call(scene, 'landOwnStrike', strike);
        sync.onPeerAttackApplied = (...hit) => call(scene, 'takePeerHit', ...hit) as never;
        sync.onStrikeIntent = (from, seq, intent) => resolveHostedStrike(
            {
                engine, floorSeed: FLOOR_SEED, localPeerId: id, runCap: undefined,
                sharedPos: peerId => sync.peerSharedPos(peerId),
                mirrorAt: peerId => mirrors.get(peerId),
                bystanders: peerId => [body, ...[...mirrors].filter(([other]) => other !== peerId).map(([, m]) => m)],
                note: () => undefined,
            },
            from, seq, intent,
        );
        // One bus for every client here: only the caster's own engine raises it.
        const onPeerHit = (hit: EventMap[typeof AppEvents.PEER_ATTACK_HIT]) => {
            if (id === caster) call(scene, 'reportPeerHit', hit);
        };
        EventBus.on(AppEvents.PEER_ATTACK_HIT, onPeerHit);
        offBus.push(() => EventBus.off(AppEvents.PEER_ATTACK_HIT, onPeerHit));

        return Object.assign(client, {
            scene, body, mirrors,
            lines: () => client.log.mock.calls.map(([line, params]) => toLogLine(line as string, params as never)),
        });
    }

    /** Presence, as its owner says it: what every other screen's mirror is. */
    function mirrorEverybody(): void {
        for (const player of players) {
            const grid = (player.engine as unknown as { entityGrid: EntityGrid }).entityGrid;
            for (const other of players) {
                if (other === player) continue;
                const mirror = new RemotePeerEntity(other.id, other.body.speciesName, other.body.stats.level, { ...other.body.position });
                applyPeerPresenceToMirror(mirror, {
                    hp: other.body.stats.hp, maxHp: other.body.stats.maxHp,
                    ab: other.body.stats.abilityOverride ?? '',
                    st: (other.body.statuses ?? []).map(s => s.type).join(','),
                    stg: Object.entries(other.body.stats.statStages).map(([key, stage]) => `${key}:${stage}`).join(','),
                });
                mirror.setSparringTeams(player.sync.teamFor(other.id), player.sync.myTeam());
                grid.add(mirror);
                player.mirrors.set(other.id, mirror);
            }
        }
    }

    /** `caster` uses `move` once with `ids` on the floor, and every screen settles. */
    async function cast(move: string, caster: string, ids: readonly string[], scenario: Scenario = {}): Promise<Record<string, Player>> {
        for (const id of ids) players.push(join(id, ids, caster, move, scenario));
        for (const player of players) (player.id === caster ? scenario.caster : scenario.hurt)?.(player.body);
        mirrorEverybody();
        for (const { engine, body, mirrors } of players) {
            if (scenario.hail) vi.spyOn(engine, 'getWeather').mockReturnValue('hail');
            if (!scenario.veil) continue;
            for (const each of [body, ...mirrors.values()]) each.stats.exclusiveGrant = { mechanics: [LUNAR_VEIL] };
        }
        for (let pass = 0; pass < 10; pass++) {
            net.flush();
            await vi.advanceTimersByTimeAsync(BALANCE.turnGateWakeBoundMs + 400);
        }
        for (const { sync, tickErrors } of players) {
            expect(sync.desync()).toBeNull();
            expect(tickErrors).toEqual([]);
        }
        return Object.fromEntries(players.map(player => [player.id, player]));
    }

    const afflict = (body: DungeonEntity) => void (body.statuses = [{ type: 'burn' as StatusType, turnsLeft: 50 }]);
    const said = (player: Player, key: string) => player.lines().filter(line => line.key === key);
    const nameOf = (value: unknown) => (typeof value === 'object' && value ? (value as { name?: string }).name ?? JSON.stringify(value) : String(value));

    const seats: [string, string, string, string[]][] = [
        ['the host', 'a guest', HOST, [HOST, GUEST]],
        ['a guest', 'the host', GUEST, [HOST, GUEST]],
        ['the host', 'two guests', HOST, [HOST, GUEST, THIRD]],
        ['a guest', 'the host and another guest', GUEST, [HOST, GUEST, THIRD]],
    ];

    it.each(seats)('Life Dew from %s gives %s the HP once, and every log agrees', async (_from, _to, caster, ids) => {
        const party = await cast('Life Dew', caster, ids);
        for (const id of ids) expect([id, party[id].body.stats.hp]).toEqual([id, 65]);
        const recovered = (player: Player) => said(player, 'dungeon.log.combat.recovered').map(line => [nameOf(line.params?.['name']), line.params?.['amount']]);
        const told = recovered(party[caster]);
        expect(told).toHaveLength(ids.length);
        for (const id of ids) expect(recovered(party[id])).toEqual(told);
    });

    it.each(seats)('Heal Bell from %s cures %s', async (_from, _to, caster, ids) => {
        const party = await cast('Heal Bell', caster, ids, { hurt: afflict });
        for (const id of ids) expect([id, party[id].body.statuses]).toEqual([id, []]);
    });

    it.each(seats)('Helping Hand from %s raises the attacks of %s once', async (_from, _to, caster, ids) => {
        const party = await cast('Helping Hand', caster, ids);
        const stages = ids.map(id => [id, party[id].body.stats.statStages.atk, party[id].body.stats.statStages.spAtk]);
        expect(stages).toEqual(ids.map(id => (id === caster ? [id, 10, 10] : [id, 11, 11])));
    });

    it.each(seats)('Tailwind from %s speeds up %s by one level', async (_from, _to, caster, ids) => {
        const party = await cast('Tailwind', caster, ids);
        for (const id of ids) expect([id, party[id].body.stats.travelSpeed]).toEqual([id, 2]);
    });

    it.each(seats)('Lucky Chant from %s shields %s', async (_from, _to, caster, ids) => {
        const party = await cast('Lucky Chant', caster, ids);
        const held = ids.map(id => [id, (party[id].body.statuses ?? []).map(s => s.type)]);
        expect(held).toEqual(ids.map(id => [id, ['luckyChant']]));
    });

    it.each(seats)('Surf from %s hurts %s once, and every log agrees', async (_from, _to, caster, ids) => {
        const party = await cast('Surf', caster, ids, { hurt: body => void (body.stats.hp = body.stats.maxHp) });
        const took = (player: Player) => said(player, 'dungeon.log.combat.took-damage').map(line => [nameOf(line.params?.['name']), line.params?.['damage']]);
        const told = took(party[caster]);
        const others = ids.filter(id => id !== caster);
        expect(told).toHaveLength(others.length);
        for (const id of ids) expect(took(party[id])).toEqual(told);
        others.forEach((id, at) => expect([id, party[id].body.stats.hp]).toEqual([id, 100 - (told[at][1] as number)]));
        // The strike carried it: nothing beside it said it again.
        for (const id of ids) expect(said(party[id], 'dungeon.log.party.peer-friendly-fire')).toEqual([]);
    });

    /**
     * The whole class: every move this game performs that can land on
     * another player's Pokémon, its own side's or, with Lunar Veil, the ones
     * used on the user itself. What the host's engine did to its copy of the
     * guest is what the guest's own body must end up with, and the host's
     * body gets the same from the guest's cast. A new move joins by itself.
     */
    const reaching = [...pmdGenerations.get(9).moves].flatMap(({ name }) => {
        if (!isMoveImplemented(name)) return [];
        const move = getPMDMove(name);
        const own = move.range === 'self' || move.target === 'self';
        const floorState = move.range === 'floor' && move.target === 'all';
        if (own ? !isSharedSelfMove(name) : move.category !== 'Status' || move.target === 'enemy' || floorState) return [];
        return [{ name, veil: own }];
    });

    /** What reaches no other player's body by design, or is told another way. */
    const NOTHING_LANDS: Readonly<Record<string, string>> = {
        'Beat Up': 'calls partners of the user’s own game to it, never a player',
        'Flower Shield': 'does nothing on a solo floor either',
        Mimic: 'the user learns it',
        'Psych Up': 'the user copies the stages',
        Rototiller: 'does nothing on a solo floor either',
        Safeguard: 'guards the user alone in this game',
        Substitute: 'the user stands a decoy up',
        Teleport: 'the owner warps (`ReplicatedHit.warp`, party-strike-resolver and exclusive-combat-kinds specs)',
    };

    const SETUPS: Record<string, Scenario> = {
        hurt: {
            hurt: body => {
                body.statuses = [{ type: 'poison', turnsLeft: 50 }];
                body.stats.statStages.atk = 8;
                body.stats.abilityOverride = 'Plus';
            },
            hail: true,
        },
        healthy: {
            caster: body => {
                body.statuses = [{ type: 'burn', turnsLeft: 50 }];
                body.stats.hp = 90;
                body.stats.statStages.def = 13;
            },
        },
    };

    it('names no move that lands nothing which does not reach another player', () => {
        const names = new Set<string>(reaching.map(move => move.name));
        expect(Object.keys(NOTHING_LANDS).filter(name => !names.has(name))).toEqual([]);
    });

    /** A few moves to a test, so that a busy machine has the time for each. */
    const groups = Array.from({ length: Math.ceil(reaching.length / 10) }, (_, at) => reaching.slice(at * 10, at * 10 + 10))
        .map(moves => ({ moves, from: moves[0].name, to: moves[moves.length - 1].name }));

    it.each(groups)('every move that reaches another player leaves on their own game what it did on the caster’s: $from to $to', async ({ moves }) => {
        const wrong: string[] = [];
        const landed = new Set<string>();
        for (const { name, veil } of moves) {
            for (const [setup, scenario] of Object.entries(SETUPS)) {
                const outcome = async (caster: string, owner: string) => {
                    net = new FakeNet();
                    resolved = new Map();
                    // One roll for everything: the guard goes up, the pick is the first.
                    setGameplayRng(() => 0);
                    let before!: BodyState;
                    const party = await cast(name, caster, [HOST, GUEST], {
                        ...scenario, veil,
                        hurt: body => {
                            scenario.hurt?.(body);
                            before = stateOf(body);
                        },
                    });
                    const got = changed(before, stateOf(party[owner].body));
                    const want = changed(before, resolved.get(owner));
                    await leave();
                    return { got, want };
                };
                const fromHost = await outcome(HOST, GUEST);
                const fromGuest = await outcome(GUEST, HOST);
                const want = JSON.stringify(fromHost.want);
                if (want !== '{}') landed.add(name);
                if (JSON.stringify(fromHost.got) !== want) wrong.push(`${name} (${setup}) host → guest: ${JSON.stringify(fromHost.got)}, not ${want}`);
                // Acupressure's stat is each cast's own pick.
                if (name !== 'Acupressure' && JSON.stringify(fromGuest.got) !== want) {
                    wrong.push(`${name} (${setup}) guest → host: ${JSON.stringify(fromGuest.got)}, not ${want}`);
                }
            }
        }
        expect(wrong).toEqual([]);
        const names = moves.map(move => move.name);
        expect(names.filter(name => !landed.has(name)).sort()).toEqual(names.filter(name => name in NOTHING_LANDS).sort());
    });

    describe('on a spar, where each seat resolves its own moves', () => {
        const pairs: [string, string][] = [[HOST, GUEST], [GUEST, HOST], [THIRD, FOURTH], [FOURTH, THIRD]];

        it.each(pairs)('2v2: %s’s Life Dew heals %s once, and neither opponent', async (caster, mate) => {
            const ids = [HOST, GUEST, THIRD, FOURTH];
            const party = await cast('Life Dew', caster, ids, { arena: true });
            expect(party[caster].sync.teamFor(mate)).toBe(party[caster].sync.teamFor(caster));
            for (const id of ids) expect([id, party[id].body.stats.hp]).toEqual([id, id === caster || id === mate ? 65 : 40]);
            expect(said(party[mate], 'dungeon.log.combat.recovered')).toHaveLength(1);
            // A heal caught nobody in a blast.
            expect(said(party[mate], 'dungeon.log.party.peer-friendly-fire')).toEqual([]);
        });

        it.each([[HOST, GUEST], [GUEST, HOST]])('1v1: %s’s Growl lowers %s’s Attack once', async (caster, foe) => {
            const party = await cast('Growl', caster, [HOST, GUEST], { arena: true });
            expect(party[foe].body.stats.statStages.atk).toBe(9);
            expect(party[caster].body.stats.statStages.atk).toBe(10);
        });
    });
});
