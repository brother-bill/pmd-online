vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { BALANCE } from '../../../shared/config/balance.config';
import { FakeNet, dungeonPresence, type LinkedSession } from '../../../../testing/floor-sync-net.harness';
import type { FloorSyncService } from '../../multiplayer/services/floor-sync.service';
import type { DungeonEntity } from '../lib/turn-system/entity-types';
import type { WeatherState, WeatherType } from '../lib/turn-system/dungeon-turn.store';
import { weatherSetterVerdicts } from '../lib/turn-system/ability-engine';
import { TurnEngine } from '../lib/turn-system/turn-engine';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { createEntityStats } from '../lib/turn-system/entity-stats-factory';
import {
    FloorWeather,
    parseTeamWeatherAbilities,
    teamWeatherAbilities,
    weatherFlavorKey,
    type FloorWeatherStore,
} from './floor-weather';

/**
 * Weather on a boss floor and in a party (player report: "Weather Setting
 * Abilities do not activate in the Boss's Floor"; owner: weather works on
 * boss floors AND stays in sync in multiplayer, faithful to Explorers of Sky).
 *
 * The party cases put two real `FloorSyncService`s on one fake wire, each
 * with its own `FloorWeather` over its own store, wired the way `DungeonScene`
 * wires them (`floorWeatherHost`, `startMultiplayerFloor`). Each screen's
 * board holds its OWN leader and the enemies; a teammate's team reaches it
 * only through presence (`wab`), as on the real wire.
 */

const HOST = 'aaa-host';
const GUEST = 'bbb-guest';
const SPAWNS = [
    { peerId: HOST, pos: { x: 5, y: 5 }, roomIndex: 0 },
    { peerId: GUEST, pos: { x: 6, y: 5 }, roomIndex: 0 },
];

/** A body with one ability, enough for `weatherSetterVerdicts`. */
function body(id: string, ability: string, hp = 30): DungeonEntity {
    return { id, speciesName: id, stats: { ability, hp, maxHp: 30 } } as unknown as DungeonEntity;
}

/** The dungeon store's weather slice and its log. */
class FakeStore implements FloorWeatherStore {
    sky: WeatherState | null = null;
    readonly log: { key: string; params?: Record<string, string> }[] = [];
    weather = (): WeatherState | null => this.sky;
    setWeather = (type: WeatherType, turns: number): void => {
        this.sky = { type, remainingTurns: turns };
    };
    clearWeather = (): void => {
        this.sky = null;
    };
    addMessage = (key: string, params?: Record<string, string>): void => {
        this.log.push({ key, params });
    };
    /** One round of the engine's tick, as a guest runs it (never ends the sky). */
    tick(expire: boolean): void {
        if (!this.sky) return;
        const left = this.sky.remainingTurns - 1;
        if (left > 0) this.sky = { ...this.sky, remainingTurns: left };
        else if (expire) this.sky = null;
        else this.sky = { ...this.sky, remainingTurns: 1 };
    }
}

interface Screen {
    id: string;
    sync: FloorSyncService;
    session: LinkedSession;
    store: FakeStore;
    weather: FloorWeather;
    /** This screen's own team (the leader first) and the enemies it sees. */
    team: DungeonEntity[];
    enemies: DungeonEntity[];
}

/** One party screen on `net`, its floor sync started and its sky wired. */
function screen(net: FakeNet, id: string, team: DungeonEntity[], enemies: DungeonEntity[] = []): Screen {
    const { session, sync } = net.client(id);
    const store = new FakeStore();
    const s: Screen = { id, sync, session, store, team, enemies, weather: undefined as unknown as FloorWeather };
    s.weather = new FloorWeather({
        store,
        party: () => sync,
        boardVerdicts: () => weatherSetterVerdicts([...s.team, ...s.enemies]),
    });
    return s;
}

/** `startMultiplayerFloor`'s half: the floor sync up, the hook set, the sky live. */
function startFloor(s: Screen): void {
    s.sync.startFloor(1);
    s.sync.seedExpectedPeers(SPAWNS);
    s.sync.onWeatherSynced = (weather, announce) => s.weather.adopt(weather, announce);
    s.weather.goLive();
}

/** What each screen's presence says about the other (`wab` from its own team). */
function exchangePresence(a: Screen, b: Screen): void {
    a.session.presence = [{ ...dungeonPresence(b.id, 1), wab: teamWeatherAbilities(weatherSetterVerdicts(b.team)) } as never];
    b.session.presence = [{ ...dungeonPresence(a.id, 1), wab: teamWeatherAbilities(weatherSetterVerdicts(a.team)) } as never];
}

/** Both screens tick (the scene's frame), then the wire delivers everything. */
function frame(net: FakeNet, ...screens: Screen[]): void {
    for (const s of screens) s.weather.tick();
    net.flush();
}

function flavor(type: string) {
    return { key: weatherFlavorKey(type), params: { weather: type } };
}

describe('FloorWeather — a boss floor (no roll, the abilities still work)', () => {
    it('brings the boss\'s sky onto the floor once the boss stands on it', () => {
        const store = new FakeStore();
        const weather = new FloorWeather({
            store,
            party: () => null,
            boardVerdicts: () => weatherSetterVerdicts([body('leader', 'Blaze'), body('groudon', 'Drought')]),
        });
        weather.reset();
        // The scene's boss arrival: the pool is never rolled, so `roll` is null
        weather.arrive(null);
        expect(store.sky).toEqual({ type: 'sunny', remainingTurns: 999 });
        expect(store.log).toEqual([flavor('sunny')]);
    });

    it('brings the team\'s sky too, and a damaging one for its usual run', () => {
        const store = new FakeStore();
        const weather = new FloorWeather({
            store,
            party: () => null,
            boardVerdicts: () => weatherSetterVerdicts([body('leader', 'Sand Stream'), body('boss', 'Pressure')]),
        });
        weather.arrive(null);
        expect(store.sky).toEqual({ type: 'sandstorm', remainingTurns: BALANCE.damagingWeatherTurns });
    });

    it('stays clear when nobody on the boss floor sets weather, and under Cloud Nine', () => {
        const floors = [
            [body('leader', 'Static'), body('boss', 'Pressure')],
            [body('leader', 'Drizzle'), body('boss', 'Cloud Nine')],
        ];
        for (const floor of floors) {
            const store = new FakeStore();
            new FloorWeather({ store, party: () => null, boardVerdicts: () => weatherSetterVerdicts(floor) }).arrive(null);
            expect(store.sky).toBeNull();
            expect(store.log).toEqual([]);
        }
    });

    it('lets the floor\'s abilities win over the roll on an ordinary floor', () => {
        const store = new FakeStore();
        const weather = new FloorWeather({
            store,
            party: () => null,
            boardVerdicts: () => weatherSetterVerdicts([body('leader', 'Drizzle')]),
        });
        weather.arrive('sandstorm');
        expect(store.sky?.type).toBe('rain');
        const plain = new FakeStore();
        new FloorWeather({ store: plain, party: () => null, boardVerdicts: () => [] }).arrive('sandstorm');
        expect(plain.sky).toEqual({ type: 'sandstorm', remainingTurns: BALANCE.damagingWeatherTurns });
    });
});

describe('FloorWeather — a party floor, host and guest on one wire', () => {
    let net: FakeNet;
    let screens: Screen[];

    beforeEach(() => {
        vi.useFakeTimers();
        net = new FakeNet();
        screens = [];
    });

    afterEach(() => {
        for (const s of screens) s.sync.stopFloor();
        vi.useRealTimers();
    });

    function party(hostTeam: DungeonEntity[], guestTeam: DungeonEntity[], enemies: DungeonEntity[] = []) {
        const host = screen(net, HOST, hostTeam, enemies);
        const guest = screen(net, GUEST, guestTeam, enemies);
        screens.push(host, guest);
        exchangePresence(host, guest);
        return { host, guest };
    }

    /** Both screens build the floor: the same roll drawn, then the sync starts. */
    function arrive(host: Screen, guest: Screen, roll: WeatherType | null): void {
        for (const s of [host, guest]) {
            s.weather.reset();
            s.weather.arrive(roll);
            startFloor(s);
        }
        net.flush();
        frame(net, host, guest);
    }

    it('settles one sky from BOTH teams, though each screen holds only its own leader', () => {
        // Host's leader: Drizzle. Guest's leader: Drought. EoS: Sunny (1)
        // outranks Rain (4), whoever's screen it is.
        const { host, guest } = party([body('politoed', 'Drizzle')], [body('ninetales', 'Drought')]);
        expect(host.weather).toBeDefined();
        arrive(host, guest, 'hail');
        expect(host.sync.isHosting()).toBe(true);
        expect(host.store.sky?.type).toBe('sunny');
        expect(guest.store.sky?.type).toBe('sunny');
        expect(guest.store.sky).toEqual(host.store.sky);
        // Said once on each screen, as the arrival's sky
        expect(host.store.log).toEqual([flavor('sunny')]);
        expect(guest.store.log).toEqual([flavor('sunny')]);
        expect(host.sync.sharedWeather()).toEqual({ type: 'sunny', turns: 999, round: 0 });
        expect(guest.sync.sharedWeather()).toEqual(host.sync.sharedWeather());
    });

    it('reaches the same sky with the leaders the other way round', () => {
        const { host, guest } = party([body('ninetales', 'Drought')], [body('politoed', 'Drizzle')]);
        arrive(host, guest, null);
        expect(host.store.sky?.type).toBe('sunny');
        expect(guest.store.sky?.type).toBe('sunny');
    });

    it('lets a guest\'s Cloud Nine clear the sky on the host\'s screen too', () => {
        const { host, guest } = party([body('politoed', 'Drizzle')], [body('golduck', 'Cloud Nine')]);
        arrive(host, guest, 'rain');
        expect(host.store.sky).toBeNull();
        expect(guest.store.sky).toBeNull();
        expect(guest.sync.sharedWeather()).toEqual({ type: null, turns: 0, round: 0 });
    });

    it('carries the seeded roll to the guest when no ability speaks', () => {
        const { host, guest } = party([body('pikachu', 'Static')], [body('eevee', 'Run Away')]);
        arrive(host, guest, 'fog');
        expect(host.store.sky).toEqual({ type: 'fog', remainingTurns: 999 });
        expect(guest.store.sky).toEqual(host.store.sky);
        expect(guest.store.log).toEqual([flavor('fog')]);
    });

    it('takes a teammate\'s ability that reached the host only after the floor began', () => {
        const { host, guest } = party([body('pikachu', 'Static')], [body('hippowdon', 'Sand Stream')]);
        // A first floor: the guest's dungeon presence has not carried `wab` yet
        host.session.presence = [{ ...dungeonPresence(GUEST, 1), wab: '' } as never];
        arrive(host, guest, null);
        expect(host.store.sky).toBeNull();
        expect(guest.store.sky).toBeNull();
        // …and here it is
        exchangePresence(host, guest);
        frame(net, host, guest);
        expect(host.store.sky?.type).toBe('sandstorm');
        expect(guest.store.sky?.type).toBe('sandstorm');
        expect(guest.store.log).toEqual([flavor('sandstorm')]);
        // A teammate arriving with nothing to say changes nothing
        frame(net, host, guest);
        expect(host.store.log.filter(line => line.key === weatherFlavorKey('sandstorm'))).toHaveLength(1);
    });

    it('shows a guest the sky a move set on the host, and its end', () => {
        const { host, guest } = party([body('pikachu', 'Static')], [body('eevee', 'Run Away')]);
        arrive(host, guest, null);
        expect(guest.store.sky).toBeNull();
        // The host's engine casts Rain Dance (`checkWeatherMove`: 10 turns)
        host.store.setWeather('rain', 10);
        frame(net, host, guest);
        expect(guest.store.sky).toEqual({ type: 'rain', remainingTurns: 10 });
        // Ten rounds: the host's tick ends the sky, the guest's never does
        for (let round = 0; round < 10; round++) {
            host.store.tick(true);
            guest.store.tick(false);
            frame(net, host, guest);
            if (round < 9) expect(guest.store.sky?.type).toBe('rain');
        }
        expect(host.store.sky).toBeNull();
        expect(guest.store.sky).toBeNull();
        expect(guest.sync.sharedWeather()?.type).toBeNull();
    });

    it('never ends a guest\'s sky on the guest\'s own count', () => {
        const { host, guest } = party([body('pikachu', 'Static')], [body('eevee', 'Run Away')]);
        arrive(host, guest, null);
        host.store.setWeather('hail', 2);
        frame(net, host, guest);
        // The guest's rounds run ahead of the host's word: the sky waits
        for (let round = 0; round < 5; round++) guest.store.tick(false);
        expect(guest.store.sky).toEqual({ type: 'hail', remainingTurns: 1 });
        host.store.tick(true);
        host.store.tick(true);
        frame(net, host, guest);
        expect(guest.store.sky).toBeNull();
    });

    it('gives a cold joiner the floor\'s sky with the snapshot, counted from the round it was set', () => {
        const host = screen(net, HOST, [body('politoed', 'Drizzle')]);
        screens.push(host);
        host.session.presence = [];
        host.sync.startFloor(1);
        host.sync.seedExpectedPeers(SPAWNS.filter(spawn => spawn.peerId === HOST));
        host.sync.onWeatherSynced = (weather, announce) => host.weather.adopt(weather, announce);
        host.weather.reset();
        host.weather.arrive(null);
        host.weather.goLive();
        net.flush();
        expect(host.sync.sharedWeather()?.type).toBe('rain');

        const joiner = screen(net, GUEST, [body('eevee', 'Run Away')]);
        screens.push(joiner);
        joiner.session.presence = [dungeonPresence(HOST, 1)];
        host.session.presence = [dungeonPresence(GUEST, 1)];
        joiner.sync.startFloor(1, undefined, { joiningInProgress: true });
        joiner.sync.seedExpectedPeers(SPAWNS);
        joiner.sync.onWeatherSynced = (weather, announce) => joiner.weather.adopt(weather, announce);
        joiner.weather.reset();
        joiner.weather.arrive(null);
        joiner.weather.goLive();
        net.flush();
        for (const s of [host, joiner]) s.sync.reevaluateHost();
        net.flush();
        expect(joiner.sync.isHosting()).toBe(false);
        expect(joiner.store.sky).toEqual({ type: 'rain', remainingTurns: 999 });
        expect(joiner.store.log).toEqual([flavor('rain')]);
    });

    it('goes on from the floor\'s sky after a leader switch restarts the host\'s floor sync', () => {
        const { host, guest } = party([body('pikachu', 'Static')], [body('eevee', 'Run Away')]);
        arrive(host, guest, null);
        host.store.setWeather('sunny', 10);
        frame(net, host, guest);
        // `rebuildLeaderSprite` stops and restarts the floor sync; the store keeps its sky
        host.sync.stopFloor(true);
        startFloor(host);
        net.flush();
        expect(host.sync.sharedWeather()?.type).toBe('sunny');
        expect(host.store.sky?.type).toBe('sunny');
        expect(guest.store.sky?.type).toBe('sunny');
    });

    it('lets a guest promoted to host carry the sky on without settling a new one', () => {
        const { host, guest } = party([body('politoed', 'Drizzle')], [body('ninetales', 'Drought')]);
        arrive(host, guest, null);
        host.store.setWeather('hail', 10);
        frame(net, host, guest);
        expect(guest.store.sky?.type).toBe('hail');
        // The host leaves; the guest's election promotes it
        net.cut(HOST, GUEST);
        guest.session.presence = [];
        guest.sync.reevaluateHost();
        net.flush();
        expect(guest.sync.isHosting()).toBe(true);
        frame(net, guest);
        // Hail stands (no re-settle from Drought), and the count goes on
        expect(guest.store.sky?.type).toBe('hail');
        guest.store.tick(true);
        expect(guest.store.sky?.type).toBe('hail');
    });
});

describe('FloorWeather — the team\'s abilities on the wire (`wab`)', () => {
    it('writes a team\'s verdicts once each and reads only the words this build knows', () => {
        expect(teamWeatherAbilities(['sun', 'rain', 'sun'])).toBe('rain,sun');
        expect(teamWeatherAbilities([])).toBe('');
        expect(parseTeamWeatherAbilities('rain,sun')).toEqual(['rain', 'sun']);
        expect(parseTeamWeatherAbilities('rain,meteor,')).toEqual(['rain']);
        expect(parseTeamWeatherAbilities('')).toEqual([]);
    });
});

describe('TurnEngine — a party guest takes the sky from the host (`weatherFromHost`)', () => {
    /** A bare engine over a store spy, the way the co-op harness builds one. */
    function engine(sky: WeatherState | null) {
        const state = { sky };
        const store = {
            currentWeather: () => state.sky?.type ?? null,
            setWeather: vi.fn((type: WeatherType, turns: number) => { state.sky = { type, remainingTurns: turns }; }),
            clearWeather: vi.fn(() => { state.sky = null; }),
            addMessage: vi.fn(),
            floorConditions: () => [],
        };
        const player = {
            id: 'player', speciesName: 'Pikachu', position: { x: 1, y: 1 }, direction: 'down',
            stats: createEntityStats('Pikachu', 10), moves: ['Tackle'], isPlayer: true, statuses: [],
        };
        const turnEngine = new TurnEngine(
            store as never, new EntityGrid(), { getTileAt: () => null } as never, player as never,
            { getStairLocations: () => [], getItemLocations: () => [], getTrapLocations: () => [], getBuriedItemLocations: () => [] } as never,
        );
        return { turnEngine, store, state };
    }

    it('says a replayed Rain Dance on a guest, and leaves the sky to the host\'s word', () => {
        const guest = engine(null);
        guest.turnEngine.weatherFromHost = () => true;
        guest.turnEngine.applyWeatherMove('Rain Dance');
        expect(guest.store.setWeather).not.toHaveBeenCalled();
        expect(guest.store.addMessage).toHaveBeenCalledWith('dungeon.log.weather.changed', { weather: 'rain' });
        // A Defog over fog: said, and the fog stays until the host clears it
        const foggy = engine({ type: 'fog', remainingTurns: 999 });
        foggy.turnEngine.weatherFromHost = () => true;
        foggy.turnEngine.applyWeatherMove('Defog');
        expect(foggy.store.clearWeather).not.toHaveBeenCalled();
        expect(foggy.state.sky?.type).toBe('fog');
    });

    it('still sets the sky on the host and solo', () => {
        for (const fromHost of [undefined, () => false]) {
            const own = engine(null);
            own.turnEngine.weatherFromHost = fromHost;
            own.turnEngine.applyWeatherMove('Sunny Day');
            expect(own.state.sky).toEqual({ type: 'sunny', remainingTurns: 10 });
        }
    });
});
