import { BALANCE } from '../../../shared/config/balance.config';
import { DUNGEON_REGISTRY, getDungeonById } from '../../../shared/config/dungeon-registry';
import { DUNGEON_SPAWN_TABLES } from '../../../shared/config/dungeon-spawn-tables.generated';
import { RECIPES, getDish } from '../../../shared/config/recipes.config';
import type { DishDef } from '../../../shared/config/recipes.config';
import { BLUEPRINTS, getBlueprint } from '../../../shared/config/restaurant/blueprints';
import type { BlueprintDef } from '../../../shared/config/restaurant/blueprints';
import { getSwatchDef } from '../../../shared/config/swatch-registry';
import { compileKitchenGrid } from '../../../shared/lib/kitchen/kitchen-grid';
import type { KitchenAssists, KitchenChefSeat, KitchenRunSetup, KitchenSetup } from '../../../shared/lib/kitchen/kitchen-machine';
import { NO_ASSISTS } from '../../../shared/lib/kitchen/kitchen-machine';
import { parseKitchenSetup, parseRestaurantCheckpoint } from '../../../shared/lib/kitchen/kitchen-parse';
import type { RestaurantCheckpoint } from '../../../shared/lib/kitchen/kitchen-run';
import { cafeLevel } from '../../../shared/lib/economy/restaurant-records';
import type { PmdRestaurantRecord } from '../../../shared/lib/economy/restaurant-records';
import { dishCookableOn } from '../../../shared/lib/kitchen/kitchen-recipes';
import type { MinigameDef } from '../../../shared/lib/minigames/minigame-def';
import { moveKey } from '../../../shared/lib/minigames/minigame-def';
import type { TableHostOptions, TableState } from '../../../shared/lib/multiplayer/seq-table';
import { dailySpecial } from '../../scenes/restaurant/daily-special';
import { runPlaylist } from '../../scenes/restaurant/radio/radio-track';

/**
 * Spinda's chef's table (doc 45 §1.2, §3.8, §12) — the pure half of the lobby.
 *
 * The lobby is a `seq-table` with `gameId: 'restaurant'`: seats, spectators,
 * ready flags, a host and a start are the table protocol exactly, and the
 * two things a café needs on top — the host PROPOSING a card (layout,
 * palette, menu, assists) and a chef VETOING it — are the generic
 * `propose` / `veto` intents `seq-table.ts` grew for it. Everything here is
 * what those generic intents do not know: what a card IS, which cards the
 * kitchen can actually cook, and how a live lobby turns into the one start
 * payload every peer reads off the log.
 *
 * **The card is opaque on the wire and parsed on every read.** The protocol
 * carries `config` and `setup` untouched (`parse.ts` says why); every
 * consumer here goes through `parseRestaurantConfig` / `parseRestaurantStart`
 * first, so a malformed proposal from a modified peer is a card nobody can
 * ready on rather than a crash in the kitchen.
 *
 * **The start payload is derived, then checked.** The host builds it from
 * the live card and the seats (`buildRestaurantStart`) and sends it in the
 * `start` intent; `acceptRestaurantSetup` then refuses anything that is not
 * exactly what the lobby implies — same layout, menu, assists and palette as
 * the card everyone readied on, the seated chefs in seat order. That is the
 * doc's "the host's Start sends the seed, blueprint, menu, chef roster and
 * assist settings in one ordered event", with the host unable to slip a
 * different card past the chefs who readied on this one.
 */

export const RESTAURANT_GAME_ID = 'restaurant';

/** One chef's table per café: everybody in the party who walks in lands at the same one. */
export const RESTAURANT_TABLE_ID = 'restaurant:chef-table';

/** The dungeon that paints the room when nobody has picked (Tiny Woods — D3's gate). */
export const RESTAURANT_DEFAULT_PALETTE = 'tiny-woods';

const LOBBY = BALANCE.restaurantLobby;
const ASSIST = BALANCE.restaurant.assist;

/**
 * How a run begins (doc 45 §13.4, §17 "Amends R3"): a fresh run, optionally
 * with days 2–9 remixed, or a checkpoint continued. The checkpoint is R10's
 * `RestaurantCheckpoint`; it is carried opaquely here and re-validated where
 * it is loaded (`initKitchen({ resume })`), which is §13.4's rule — a
 * checkpoint that fails is dropped, never half-loaded.
 */
export interface RestaurantRunChoice {
    remix?: boolean;
    resume?: Readonly<Record<string, unknown>>;
}

/** The host's card — what `propose` puts on the table. */
export interface RestaurantConfig {
    blueprintId: string;
    /** Dungeon id whose walls and floor paint the room (§4.2). */
    palette: string;
    menu: string[];
    assists: KitchenAssists;
    run?: RestaurantRunChoice;
}

/** What every peer reads off `started` — the machine's setup plus what the room needs. */
export interface RestaurantStart {
    setup: KitchenSetup;
    palette: string;
    run?: RestaurantRunChoice;
}

/** A save's café progress, as far as the lobby needs it (R7's records fill it). */
export interface RestaurantUnlocks {
    /** Café level (§1.5): dish tiers and layouts at or below it are open. */
    level: number;
    /** Dishes unlocked some other way (a prize), beyond the tier rule. */
    dishes?: readonly string[];
    /** Layouts unlocked some other way, beyond `unlockLevel`. */
    blueprints?: readonly string[];
    /** The radio's run playlist (§16.1): the ten day tracks, then the records this café has earned. */
    playlist?: readonly string[];
}

/** A checkpoint a chef could continue (the *Continue* tab, §13.4). */
export interface RestaurantCheckpointEntry {
    runId: string;
    /** The day it would play next, 1–10. */
    day: number;
    blueprintId: string;
    palette: string;
    /** Who cooked it, for the row's "who" column. */
    cooks: readonly string[];
    checkpoint: Readonly<Record<string, unknown>>;
}

export const NEW_PLAYER_UNLOCKS: RestaurantUnlocks = { level: 0 };

// ─── the table's game ───

/** What the table's `game` holds once started — the kitchen runs elsewhere (`ck*`, §3.3). */
export interface RestaurantTableGame {
    seed: number;
    chefs: number;
}

/**
 * The chef's table as a `MinigameDef`. There are no moves: once `started`
 * the table's job is done and the service belongs to the kitchen machine,
 * which is why `terminal` never fires and `legal` is always empty.
 */
export const RESTAURANT_TABLE_DEF: MinigameDef<RestaurantTableGame, never> = {
    id: RESTAURANT_GAME_ID,
    minSeats: 1,
    maxSeats: BALANCE.restaurant.maxChefs,
    spectators: true,
    init: (seed, seats) => ({ seed, chefs: seats }),
    legal: () => [],
    apply: state => state,
    terminal: () => null,
    view: () => ({
        cols: 0,
        rows: 0,
        cells: [],
        labelKey: 'story.restaurant.lobby.title',
        turnSeat: null,
        log: [],
    }),
};

/** The host hooks `TableSessionService.openCustom` installs for the chef's table. */
export const RESTAURANT_TABLE_OPTIONS: TableHostOptions<RestaurantTableGame> = {
    requireConfig: true,
    acceptConfig: raw => {
        const config = parseRestaurantConfig(raw);
        return config !== null && configProblem(config) === null;
    },
    acceptSetup: (state, setup, seed) => acceptRestaurantSetup(state, setup, seed),
};

// ─── unlocks and choices ───

export function blueprintUnlocked(blueprint: BlueprintDef, unlocks: RestaurantUnlocks): boolean {
    return blueprint.unlockLevel <= unlocks.level || !!unlocks.blueprints?.includes(blueprint.id);
}

export function dishUnlocked(dish: DishDef, unlocks: RestaurantUnlocks): boolean {
    return dish.tier <= unlocks.level || !!unlocks.dishes?.includes(dish.id);
}

/**
 * Can this layout cook `dish` on its own? Its stations, its vessels and a
 * crate for each ingredient — the lobby greys out a dish that fails (§2.4).
 */
export function dishCookable(blueprintId: string, dishId: string): boolean {
    const blueprint = getBlueprint(blueprintId);
    const dish = getDish(dishId);
    if (!blueprint || !dish) return false;
    const grid = compileKitchenGrid(blueprintId, [], [dishId]);
    if (grid.missingCrates.length > 0) return false;
    return dishCookableOn(dish, grid, Object.values(blueprint.vessels));
}

/**
 * Why a card cannot be dealt, as an i18n key — or null when it can. The host
 * checks its own card with this before proposing (`acceptConfig`), and the
 * dialog prints the same key beside the disabled button, so "why can't I
 * start" always has an answer on screen.
 */
export function configProblem(config: RestaurantConfig): string | null {
    const blueprint = getBlueprint(config.blueprintId);
    if (!blueprint) return 'story.restaurant.lobby.problem.layout';
    if (!paletteUsable(config.palette)) return 'story.restaurant.lobby.problem.palette';
    if (config.menu.length < LOBBY.menuMin) return 'story.restaurant.lobby.problem.menuShort';
    if (config.menu.length > LOBBY.menuMax) return 'story.restaurant.lobby.problem.menuLong';
    if (!config.menu.every(id => dishCookable(config.blueprintId, id))) {
        return 'story.restaurant.lobby.problem.uncookable';
    }
    // Crates follow the menu (§4.2): together the dishes may need more
    // ingredients than the layout has crates for.
    if (compileKitchenGrid(config.blueprintId, [], config.menu).missingCrates.length > 0) {
        return 'story.restaurant.lobby.problem.crates';
    }
    return null;
}

/** A dungeon lends the room walls and floor when its atlas has both swatches. */
export function paletteUsable(dungeonId: string): boolean {
    const tileset = getDungeonById(dungeonId)?.tileset.toLowerCase();
    if (!tileset) return false;
    return !!getSwatchDef(`swatch_wall_${tileset}`) && !!getSwatchDef(`swatch_floor_${tileset}`);
}

/** A save's café record as the lobby offers from it (§1.2): its level, its prizes, its run playlist. */
export function unlocksOfRecord(record: PmdRestaurantRecord): RestaurantUnlocks {
    return {
        level: cafeLevel(record.xp),
        dishes: [...record.dishes],
        blueprints: [...record.blueprints],
        playlist: runPlaylist(record.records ?? []),
    };
}

/**
 * A save's checkpoints as *Continue* rows (§13.4), newest first. Each is
 * re-validated here, and one that fails is not offered: a row that could
 * only start a fresh run would be a lie. The palette is the first usable
 * dungeon dressed in the checkpoint's tileset, else `fallbackPalette`.
 */
export function checkpointEntriesOf(
    runs: readonly unknown[] | undefined,
    fallbackPalette: string = RESTAURANT_DEFAULT_PALETTE,
): RestaurantCheckpointEntry[] {
    return (runs ?? [])
        .map(raw => parseRestaurantCheckpoint(raw))
        .filter((cp): cp is RestaurantCheckpoint => cp !== null)
        .sort((a, b) => b.savedAt - a.savedAt)
        .map(cp => ({
            runId: cp.runId,
            day: cp.day,
            blueprintId: cp.blueprintId,
            palette:
                DUNGEON_REGISTRY.find(d => d.tileset === cp.palette.tileset && paletteUsable(d.id))?.id ?? fallbackPalette,
            cooks: cp.cooks.map(cook => cook.name),
            checkpoint: cp as unknown as Readonly<Record<string, unknown>>,
        }));
}

/**
 * The palettes a save may paint the café in: every cleared dungeon that
 * lends walls and a floor — the swatch rule ("you can only decorate with a
 * place you remember"). Tiny Woods is always first: the café opens on its
 * clear (D3), and a first visit should not open on an empty list.
 */
export function paletteChoices(cleared: ReadonlySet<string>): string[] {
    const rest = DUNGEON_REGISTRY.filter(
        dungeon =>
            dungeon.id !== RESTAURANT_DEFAULT_PALETTE &&
            cleared.has(dungeon.id) &&
            paletteUsable(dungeon.id),
    )
        .sort((a, b) => a.index - b.index)
        .map(dungeon => dungeon.id);
    return [RESTAURANT_DEFAULT_PALETTE, ...rest];
}

/** Layouts in catalogue order. */
export function blueprintChoices(): readonly BlueprintDef[] {
    return BLUEPRINTS;
}

/** Dishes in catalogue order. */
export function dishChoices(): readonly DishDef[] {
    return RECIPES;
}

/** The quick-start card: the layout's own three (§1.2), no assists, a fresh run. */
export function quickStartConfig(
    blueprintId: string,
    palette: string = RESTAURANT_DEFAULT_PALETTE,
    assists: KitchenAssists = NO_ASSISTS,
): RestaurantConfig {
    const blueprint = getBlueprint(blueprintId) ?? BLUEPRINTS[0];
    return {
        blueprintId: blueprint.id,
        palette,
        menu: [...blueprint.defaultMenu],
        assists: { ...assists },
    };
}

/** Two cards are the same card — by canonical form, the way the host dedupes a re-proposal. */
export function sameConfig(a: RestaurantConfig | null, b: RestaurantConfig | null): boolean {
    if (!a || !b) return a === b;
    return moveKey(a) === moveKey(b);
}

// ─── parsing (untrusted: every card and start is somebody's wire payload) ───

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

function assistIndex(value: unknown, table: readonly unknown[]): number | null {
    return Number.isInteger(value) && (value as number) >= 0 && (value as number) < table.length
        ? (value as number)
        : null;
}

function parseAssists(raw: unknown): KitchenAssists | null {
    if (!isRecord(raw)) return null;
    const patience = assistIndex(raw['patience'], ASSIST.patience);
    const speed = assistIndex(raw['speed'], ASSIST.speed);
    const burn = assistIndex(raw['burn'], ASSIST.burn);
    return patience === null || speed === null || burn === null ? null : { patience, speed, burn };
}

function parseRun(raw: unknown): RestaurantRunChoice | null {
    if (!isRecord(raw)) return null;
    const run: RestaurantRunChoice = {};
    if (raw['remix'] !== undefined) {
        if (typeof raw['remix'] !== 'boolean') return null;
        run.remix = raw['remix'];
    }
    if (raw['resume'] !== undefined) {
        if (!isRecord(raw['resume'])) return null;
        run.resume = raw['resume'];
    }
    return run;
}

/** A card off the wire, or null. Shape only — `configProblem` is the playability check. */
export function parseRestaurantConfig(raw: unknown): RestaurantConfig | null {
    if (!isRecord(raw)) return null;
    const blueprintId = raw['blueprintId'];
    const palette = raw['palette'];
    const menu = raw['menu'];
    if (typeof blueprintId !== 'string' || !getBlueprint(blueprintId)) return null;
    if (typeof palette !== 'string' || !getDungeonById(palette)) return null;
    if (!Array.isArray(menu) || menu.length > LOBBY.menuMax) return null;
    if (!menu.every(id => typeof id === 'string' && !!getDish(id))) return null;
    if (new Set(menu).size !== menu.length) return null;
    const assists = parseAssists(raw['assists']);
    if (!assists) return null;
    const config: RestaurantConfig = { blueprintId, palette, menu: [...(menu as string[])], assists };
    if (raw['run'] !== undefined) {
        const run = parseRun(raw['run']);
        if (!run) return null;
        config.run = run;
    }
    return config;
}

/** A start payload off the wire, or null. The kitchen half is `parseKitchenSetup`'s. */
export function parseRestaurantStart(raw: unknown): RestaurantStart | null {
    if (!isRecord(raw)) return null;
    const setup = parseKitchenSetup(raw['setup']);
    const palette = raw['palette'];
    if (!setup || typeof palette !== 'string' || !getDungeonById(palette)) return null;
    const start: RestaurantStart = { setup, palette };
    if (raw['run'] !== undefined) {
        const run = parseRun(raw['run']);
        if (!run) return null;
        start.run = run;
    }
    return start;
}

// ─── the start payload ───

/** The customer pool for a palette: that dungeon's own spawn table (§2.6). */
export function speciesForPalette(palette: string): string[] {
    return (DUNGEON_SPAWN_TABLES[palette] ?? []).map(entry => entry.species);
}

/**
 * Build the start payload from a card, a seed and the seated chefs in seat
 * order. `dayKey` picks today's special (§1.5) — decided by the host, here,
 * once, and carried in the payload so no peer's clock ever gets a vote.
 *
 * `run` makes it a RUN (§12, §13.1 — Solo and Cook together both start one):
 * the dealer's café dishes and radio playlist, the card's remix, and — on the
 * Continue tab — the card's checkpoint as the machine's `resume`. Absent, it
 * is one service.
 */
export function buildRestaurantStart(
    config: RestaurantConfig,
    seed: number,
    chefs: readonly KitchenChefSeat[],
    dayKey: string,
    run?: KitchenRunSetup,
): RestaurantStart {
    const special = dailySpecial(dayKey).id;
    const setup: KitchenSetup = {
        seed,
        blueprintId: config.blueprintId,
        menu: [...config.menu],
        chefs: chefs.map(chef => ({ ...chef })),
        assists: { ...config.assists },
        species: speciesForPalette(config.palette),
    };
    if (config.menu.includes(special)) setup.special = special;
    if (run) {
        setup.run = { ...run, remix: config.run?.remix === true };
        const resume = parseRestaurantCheckpoint(config.run?.resume);
        if (resume) setup.resume = resume;
    }
    const start: RestaurantStart = { setup, palette: config.palette };
    if (config.run) start.run = { ...config.run };
    return start;
}

/**
 * The host's check on a `start`: the payload parses, its seed is the
 * intent's, and it is the live card dealt to the seated chefs in seat order.
 * Species and the special are the host's to state (the chefs' own leaders,
 * today's dish); everything a chef READIED on has to match.
 */
export function acceptRestaurantSetup(state: TableState, raw: unknown, seed: number): boolean {
    const start = parseRestaurantStart(raw);
    const config = parseRestaurantConfig(state.config);
    if (!start || !config) return false;
    const { setup } = start;
    if ((setup.seed | 0) !== (seed | 0)) return false;
    if (setup.blueprintId !== config.blueprintId || start.palette !== config.palette) return false;
    if (moveKey(setup.menu) !== moveKey(config.menu)) return false;
    if (moveKey(setup.assists ?? NO_ASSISTS) !== moveKey(config.assists)) return false;
    if (moveKey(start.run ?? null) !== moveKey(config.run ?? null)) return false;
    // A run's facts (dishes, playlist) are the dealer's to state; its remix
    // and its checkpoint are the card's, which everyone readied on.
    if (setup.run && setup.run.remix !== (config.run?.remix === true)) return false;
    const resume = parseRestaurantCheckpoint(config.run?.resume);
    if (moveKey(setup.resume ?? null) !== moveKey(resume ?? null)) return false;
    const seated = state.seats.filter(seat => seat.kind === 'peer').map(seat => seat.id);
    return moveKey(setup.chefs.map(chef => chef.peer)) === moveKey(seated);
}

/** The start payload every peer reads off a started table, or null while it is a lobby. */
export function restaurantStartOf(state: TableState | null): RestaurantStart | null {
    if (!state || state.phase === 'lobby' || state.setup === undefined) return null;
    return parseRestaurantStart(state.setup);
}
