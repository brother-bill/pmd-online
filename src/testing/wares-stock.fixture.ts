import {
    GAME_DAY_RULE,
    WARES_SEASONS,
    WaresStockResponseSchema,
    gameDayKey,
    nextGameDayRollover,
    seasonForDayKey,
    waresStockForDayKey,
    waresWeekdayForDayKey,
} from '@singularity/pmd-contracts';
import type { WaresSeason, WaresSeasonId, WaresStockResponse } from '@singularity/pmd-contracts';

export interface WaresStockFixtureOptions {
    /**
     * The season the answer carries. Left out: the day's own (none outside
     * every window), exactly as api-time answers. `null`: no season, and the
     * day's seasonal rows dropped. A season id: that season's rows, as rolled
     * on the first day of its window, in place of the day's own seasonal rows,
     * so a spec can have a seasonal shelf on any day it likes.
     */
    season?: WaresSeasonId | null;
    /**
     * The instant api-time answered at, ISO. It has to fall inside the game
     * day `dayKey` names. Default: noon UTC that date (07:00 or 08:00 in New
     * York, well past the 02:00 rollover).
     */
    serverTime?: string;
}

/**
 * A `GET /pmd/wares` answer for the game day `dayKey`, built the way api-time
 * builds one: the rows are pmd-contracts' `waresStockForDayKey(dayKey)`, and
 * `nextRotationAt` is the next game-day rollover after `serverTime`. The
 * result passes `WaresStockResponseSchema` (checked here, so a fixture can
 * never drift from the contract).
 */
export function waresStockFixture(dayKey: string, options: WaresStockFixtureOptions = {}): WaresStockResponse {
    const rolled = waresStockForDayKey(dayKey);
    const weekday = waresWeekdayForDayKey(dayKey);
    if (!rolled || !weekday) throw new Error(`waresStockFixture: not a day key: ${dayKey}`);
    const serverTime = options.serverTime ?? `${dayKey}T12:00:00.000Z`;
    const at = new Date(serverTime);
    if (gameDayKey(at) !== dayKey) {
        throw new Error(`waresStockFixture: ${serverTime} is in game day ${gameDayKey(at)}, not ${dayKey}`);
    }

    let season: WaresStockResponse['season'];
    let rows = rolled;
    if (options.season === undefined) {
        const own = seasonForDayKey(dayKey);
        season = own ? { id: own.id, endsDayKey: windowEnd(dayKey, own) } : null;
    } else {
        rows = rolled.filter(row => !row.seasonal);
        if (options.season === null) {
            season = null;
        } else {
            const chosen = seasonById(options.season);
            const firstDay = `${dayKey.slice(0, 4)}-${chosen.from}`;
            rows = [...rows, ...(waresStockForDayKey(firstDay) ?? []).filter(row => row.seasonal)]
                .sort((a, b) => (a.itemKey < b.itemKey ? -1 : a.itemKey > b.itemKey ? 1 : 0));
            season = { id: chosen.id, endsDayKey: windowEnd(firstDay, chosen) };
        }
    }

    return WaresStockResponseSchema.parse({
        dayRule: GAME_DAY_RULE.version,
        dayKey,
        weekday,
        serverTime: at.toISOString(),
        nextRotationAt: nextGameDayRollover(at).toISOString(),
        season,
        rows,
    });
}

function seasonById(id: WaresSeasonId): WaresSeason {
    const season = WARES_SEASONS.find(candidate => candidate.id === id);
    if (!season) throw new Error(`waresStockFixture: no Wares season ${id} in WARES_SEASONS yet`);
    return season;
}

/** The last day key of `season`'s window as it stands on `dayKey`, inside it. */
function windowEnd(dayKey: string, season: WaresSeason): string {
    const year = Number(dayKey.slice(0, 4));
    // A window that wraps the year, read from its December side, ends next year.
    const wrapsAhead = season.from > season.to && dayKey.slice(5) >= season.from;
    return `${String(wrapsAhead ? year + 1 : year).padStart(4, '0')}-${season.to}`;
}
