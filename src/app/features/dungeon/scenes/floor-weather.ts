import { BALANCE } from '../../../shared/config/balance.config';
import {
    WEATHER_ABILITY_VERDICTS,
    type WeatherAbilityVerdict,
} from '../../../shared/lib/pokemon-data/pmd-ability-effects';
import type { SharedFloorWeather } from '../../multiplayer/lib/protocol';
import { resolveWeatherVerdicts } from '../lib/turn-system/ability-engine';
import type { WeatherState, WeatherType } from '../lib/turn-system/dungeon-turn.store';
import { isDamagingWeather } from '../lib/turn-system/weather-rules';

/**
 * A floor's weather on its way in, and in a party, on every screen.
 *
 * An arrival's sky is the seeded roll from the dungeon's pool, overridden by
 * the weather abilities on the floor (Drizzle, Drought, Sand Stream, Snow
 * Warning bring theirs; Air Lock and Cloud Nine cancel any), by Explorers of
 * Sky's rule (`resolveWeatherVerdicts`). A boss floor rolls nothing and keeps
 * only the abilities, once the boss and the team stand on it.
 *
 * Solo, `arrive` settles it on the spot. In a party no one screen can: the
 * abilities belong to every team on the floor, and each screen knows only its
 * own (the others' ride presence as `wab`). So the floor HOST settles it,
 * from its board (its team and the enemies) and every teammate's `wab`, and
 * sends it (`weatherSet`); everybody else takes it from there
 * (`adopt`). From then on the host's sky goes out whenever it changes (a
 * move, a Defog, the end of its turns), and a teammate whose abilities only
 * reach the host after the floor began (a first floor's presence lagging the
 * host's build) brings its sky the moment it does. The seeded roll is drawn
 * on every screen all the same, so the shared stream stays in step.
 */

/**
 * The floor's weather, in the log. Keyed off the weather id so a pool entry
 * added without its line fails `validate:story-keys` rather than shipping
 * the generic fallback to a player.
 */
const WEATHER_FLAVOR_KEYS = new Set([
    'sunny', 'rain', 'sandstorm', 'hail', 'snow', 'cloudy', 'fog',
]);
export function weatherFlavorKey(type: string): string {
    return WEATHER_FLAVOR_KEYS.has(type)
        ? `dungeon.log.weather.flavor.${type}`
        : 'dungeon.log.weather.changed';
}

/** The sky an ability verdict brings; null for Air Lock and Cloud Nine. */
export function abilitySky(verdict: WeatherAbilityVerdict): WeatherType | null {
    if (verdict === 'clear') return null;
    return verdict === 'sun' ? 'sunny' : verdict;
}

/** An arrival's sky lasts the floor, a damaging one only its usual run. */
export function arrivalTurns(type: WeatherType): number {
    return isDamagingWeather(type) ? BALANCE.damagingWeatherTurns : 999;
}

/** A team's verdicts as its presence carries them (`PeerPresence.wab`). */
export function teamWeatherAbilities(verdicts: readonly WeatherAbilityVerdict[]): string {
    return [...new Set(verdicts)].sort().join(',');
}

/** One teammate's `wab` read back; a word this build does not know is dropped. */
export function parseTeamWeatherAbilities(wab: string): WeatherAbilityVerdict[] {
    return wab
        .split(',')
        .filter((word): word is WeatherAbilityVerdict =>
            (WEATHER_ABILITY_VERDICTS as readonly string[]).includes(word),
        );
}

/** What the sky is kept in: the dungeon store's weather slice. */
export interface FloorWeatherStore {
    weather(): WeatherState | null;
    setWeather(type: WeatherType, turns: number): void;
    clearWeather(): void;
    addMessage(key: string, params?: Record<string, string>): void;
}

/** The party's half (`FloorSyncService`), on a floor a party shares. */
export interface FloorWeatherParty {
    isHosting(): boolean;
    round(): number;
    sharedWeather(): SharedFloorWeather | undefined;
    hostSetWeather(type: WeatherType | null, turns: number, announce?: boolean): boolean;
    floorTeammateWeatherAbilities(): string[];
}

export interface FloorWeatherHost {
    readonly store: FloorWeatherStore;
    /** The party floor this screen is on, or null solo (and in a dojo bout). */
    party(): FloorWeatherParty | null;
    /**
     * The weather verdicts of this board's own bodies: the leader, its own
     * allies and the enemies, never a teammate's mirror (whose abilities
     * this screen does not know; they come as `wab`).
     */
    boardVerdicts(): WeatherAbilityVerdict[];
}

export class FloorWeather {
    /** An arrival still to settle: the roll's sky (null: none, or a boss floor). */
    private pending: { roll: WeatherType | null } | null = null;
    /** The floor sync is up, so the sky can travel (`goLive`). */
    private live = false;
    /** The teammates' `wab` the host last resolved with; null = not hosting since. */
    private teammates: string | null = null;
    /** The ability verdict the floor last took. */
    private verdict: WeatherAbilityVerdict | undefined;
    /** The sky this host last put on the wire on this floor, before it comes back. */
    private sent: WeatherType | null | undefined;

    constructor(private readonly host: FloorWeatherHost) {}

    /** A new floor is coming in: nothing of the last one's sky goes on. */
    reset(): void {
        this.pending = null;
        this.live = false;
        this.teammates = null;
        this.verdict = undefined;
        this.sent = undefined;
    }

    /**
     * The floor's arrival sky, once its bodies are on it. `roll` is the
     * seeded roll's sky, already drawn (null when it came up clear, and on a
     * boss floor, which rolls none). Solo it is settled now; in a party it
     * waits for the floor host (`tick`).
     */
    arrive(roll: WeatherType | null): void {
        const party = this.host.party();
        if (!party) {
            this.settle(roll, this.host.boardVerdicts(), null);
            return;
        }
        this.pending = { roll };
        this.tick();
    }

    /**
     * The party's floor sync has started: the sky can travel from now on.
     * Also after a leader switch, which restarts the floor sync on the floor
     * the party still stands on: the sky this board kept goes out again into
     * the fresh state (a host's), or comes back with the host's snapshot.
     */
    goLive(): void {
        this.live = true;
        this.teammates = null;
        this.sent = undefined;
        this.tick();
    }

    /**
     * Every frame on a party floor. The host settles a waiting arrival, takes
     * a late teammate's abilities and sends its sky whenever it changes; on
     * anybody else this only notices that the host has spoken.
     */
    tick(): void {
        const party = this.host.party();
        if (!party || !this.live) return;
        const shared = party.sharedWeather();
        if (!party.isHosting()) {
            if (shared !== undefined) this.pending = null;
            // A promotion starts from what the floor holds then.
            this.teammates = null;
            this.sent = undefined;
            return;
        }
        const teammates = party.floorTeammateWeatherAbilities().slice().sort().join('|');
        if (shared === undefined && this.pending) {
            const { roll } = this.pending;
            this.pending = null;
            this.teammates = teammates;
            this.settle(roll, this.floorVerdicts(party), party);
            return;
        }
        this.pending = null;
        if (this.teammates === null) {
            // Promoted (or the floor began before we hosted it): the sky the
            // floor has stands, and only a change from here on is news.
            this.teammates = teammates;
            this.verdict = resolveWeatherVerdicts(this.floorVerdicts(party));
        } else if (teammates !== this.teammates) {
            this.teammates = teammates;
            const verdict = resolveWeatherVerdicts(this.floorVerdicts(party));
            if (verdict !== undefined && verdict !== this.verdict) this.applyAbility(verdict, party);
            this.verdict = verdict;
        }
        const current = this.host.store.weather();
        const type = current?.type ?? null;
        const onWire = this.sent !== undefined ? this.sent : shared?.type;
        if (onWire === undefined ? type === null : onWire === type) return;
        if (party.hostSetWeather(type, current?.remainingTurns ?? 0)) this.sent = type;
    }

    /**
     * Not the host: the host's sky arrived (`FloorSyncService.onWeatherSynced`).
     * Its turns count down the rounds since the host set it.
     */
    adopt(weather: SharedFloorWeather, announce: boolean): void {
        this.pending = null;
        const store = this.host.store;
        const before = store.weather()?.type ?? null;
        if (weather.type === null) {
            if (before !== null) store.clearWeather();
            return;
        }
        const since = Math.max(0, (this.host.party()?.round() ?? weather.round) - weather.round);
        store.setWeather(weather.type, Math.max(1, weather.turns - since));
        if (announce && before !== weather.type) {
            store.addMessage(weatherFlavorKey(weather.type), { weather: weather.type });
        }
    }

    /** Every verdict on the floor the host can see: its board and every teammate's team. */
    private floorVerdicts(party: FloorWeatherParty): WeatherAbilityVerdict[] {
        return [
            ...this.host.boardVerdicts(),
            ...party.floorTeammateWeatherAbilities().flatMap(parseTeamWeatherAbilities),
        ];
    }

    private settle(
        roll: WeatherType | null,
        verdicts: readonly WeatherAbilityVerdict[],
        party: FloorWeatherParty | null,
    ): void {
        const verdict = resolveWeatherVerdicts(verdicts);
        this.verdict = verdict;
        const store = this.host.store;
        const type = verdict !== undefined ? abilitySky(verdict) : roll;
        if (type) {
            store.setWeather(type, arrivalTurns(type));
            store.addMessage(weatherFlavorKey(type), { weather: type });
        } else if (verdict === 'clear' && store.weather()) {
            store.clearWeather();
        }
        if (party && party.hostSetWeather(type, type ? arrivalTurns(type) : 0, true)) this.sent = type;
    }

    /** A teammate's ability reached the host after the floor began. */
    private applyAbility(verdict: WeatherAbilityVerdict, party: FloorWeatherParty): void {
        const store = this.host.store;
        const type = abilitySky(verdict);
        if (type) {
            store.setWeather(type, arrivalTurns(type));
            store.addMessage(weatherFlavorKey(type), { weather: type });
        } else {
            store.clearWeather();
        }
        if (party.hostSetWeather(type, type ? arrivalTurns(type) : 0, true)) this.sent = type;
    }
}
