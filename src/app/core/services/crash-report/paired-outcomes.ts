/**
 * Paired party links, COUNTED (doc 49 §7.6.4 (b)). Since 2026-12-02 a
 * pairing is a breadcrumb only (`Party connection paired`, PMD-ONLINE-H), so
 * Sentry held no success denominator: a failure rate, the relayed share of
 * pairs and a relayed pair's round trip could only be bounded from links
 * somebody had trouble with. Here a pairing is counted, per device and UTC
 * day, in the daily summary that already carries the expected-network
 * failures (`ForeignReportTally`, sampled per device-day at
 * `BALANCE.crashReportForeignSummarySampleRate`). No event of its own: a
 * failure and a pairing are counted on the same devices' days and sent in
 * the same summary, so the two divide.
 *
 * One count is one join attempt's first peer (`MpEventLogService`), keyed by
 * four enums and nothing else:
 *
 *  - `route`: the link's ICE route (`IceRoute`);
 *  - `account`: whether the page's last TURN fetch was signed in;
 *  - `rtt`: the median of the link's first game pings (`rttBucket`), or
 *    `none` when it closed before one answered;
 *  - `region`: the continent of the browser's time zone (`timeZoneRegion`),
 *    which the SDK already sends whole on every event
 *    (`contexts.culture.timezone`). No IP, no city, no precise location.
 *
 * The key is `route|account|rtt|region`, so the summary's `extra.paired`
 * reads as one count per combination.
 */

/** `IceRoute` (`features/multiplayer/lib/connection-diagnostics.ts`), repeated because `core/` may not import a feature. */
export const PAIRED_ROUTES = ['direct-lan', 'direct-nat', 'relayed', 'unknown'] as const;
export type PairedRoute = (typeof PAIRED_ROUTES)[number];

/** `TurnAccount`, or `unknown` when no TURN fetch has run. */
export const PAIRED_ACCOUNTS = ['signed-in', 'signed-out', 'unknown'] as const;
export type PairedAccount = (typeof PAIRED_ACCOUNTS)[number];

/**
 * Round-trip buckets. 200 ms is a boundary because it is the bar doc 49
 * §7.6.4 (b) set for an NA TURN box (a median relayed RTT of 200 ms or more);
 * 300 ms is `BALANCE.partyPingPoorMs`, where the Party Status row reads poor.
 */
export const RTT_BUCKETS = ['<50ms', '50-100ms', '100-200ms', '200-300ms', '300-500ms', '>500ms', 'none'] as const;
export type RttBucket = (typeof RTT_BUCKETS)[number];

/**
 * Continents, from the time zone's IANA area: North America (Central
 * America and the Caribbean included), South America, Europe, Africa,
 * Asia, Oceania; `other` for an area that names no continent (an ocean's
 * islands, Antarctica), `unknown` for no zone or a bare offset (`UTC`,
 * `Etc/GMT+5`).
 */
export const REGIONS = ['na', 'sa', 'eu', 'af', 'as', 'oc', 'other', 'unknown'] as const;
export type Region = (typeof REGIONS)[number];

export interface PairedOutcome {
    route: PairedRoute;
    account: PairedAccount;
    rtt: RttBucket;
    region: Region;
}

/** The most combinations one device's day keeps; a count beyond it is dropped, never a new key. */
export const PAIRED_KEYS_PER_DAY_MAX = 32;

/** The bucket a round trip in ms falls in; `null` (none measured) or a value that is no time is `none`. */
export function rttBucket(ms: number | null): RttBucket {
    if (ms === null || !Number.isFinite(ms) || ms < 0) return 'none';
    if (ms < 50) return '<50ms';
    if (ms < 100) return '50-100ms';
    if (ms < 200) return '100-200ms';
    if (ms < 300) return '200-300ms';
    if (ms < 500) return '300-500ms';
    return '>500ms';
}

/**
 * The `America/*` zones (and their old aliases) that are South American.
 * Every other `America/*` zone is North America: the rest of the area is
 * the US, Canada, Mexico, Central America, the Caribbean and Greenland.
 * `America/Argentina/*` is matched by its prefix.
 */
const SOUTH_AMERICA = new Set([
    'Araguaina', 'Asuncion', 'Bahia', 'Belem', 'Boa_Vista', 'Bogota', 'Buenos_Aires', 'Campo_Grande', 'Caracas',
    'Catamarca', 'Cayenne', 'Cordoba', 'Cuiaba', 'Eirunepe', 'Fortaleza', 'Guayaquil', 'Guyana', 'Jujuy', 'La_Paz',
    'Lima', 'Maceio', 'Manaus', 'Mendoza', 'Montevideo', 'Noronha', 'Paramaribo', 'Porto_Acre', 'Porto_Velho',
    'Punta_Arenas', 'Recife', 'Rio_Branco', 'Rosario', 'Santarem', 'Santiago', 'Sao_Paulo',
]);

/** `Atlantic/*` islands that belong to a continent; the rest of the ocean is `other`. */
const ATLANTIC: Readonly<Record<string, Region>> = {
    Azores: 'eu', Canary: 'eu', Faeroe: 'eu', Faroe: 'eu', Jan_Mayen: 'eu', Madeira: 'eu', Reykjavik: 'eu',
    Bermuda: 'na', Stanley: 'sa', Cape_Verde: 'af', St_Helena: 'af',
};

/** IANA areas that are a continent outright, and the old country aliases still shipped (`US/Eastern`, `Brazil/East`). */
const AREAS: Readonly<Record<string, Region>> = {
    Europe: 'eu', Africa: 'af', Asia: 'as', Australia: 'oc', Pacific: 'oc', Arctic: 'eu',
    US: 'na', Canada: 'na', Mexico: 'na', Brazil: 'sa', Chile: 'sa',
    Indian: 'other', Antarctica: 'other',
};

/** The continent of an IANA time zone (`America/Chicago` → `na`). Only the area is read, and for America which side of Panama the zone is on. */
export function timeZoneRegion(timeZone: string | null | undefined): Region {
    if (typeof timeZone !== 'string') return 'unknown';
    const [area, place = ''] = timeZone.split('/');
    if (!place) return 'unknown';
    // A sub-area (`America/Indiana/Knox`) is North American, but Argentina's.
    if (area === 'America') return place === 'Argentina' || SOUTH_AMERICA.has(place) ? 'sa' : 'na';
    if (area === 'Atlantic') return ATLANTIC[place] ?? 'other';
    return AREAS[area] ?? 'unknown';
}

/** This browser's continent, from its resolved time zone; `unknown` where `Intl` cannot say. */
export function deviceRegion(): Region {
    try {
        return timeZoneRegion(Intl.DateTimeFormat().resolvedOptions().timeZone);
    } catch {
        return 'unknown';
    }
}

/** `route|account|rtt|region`: the summary's key for one combination. */
export function pairedOutcomeKey(outcome: PairedOutcome): string {
    return `${outcome.route}|${outcome.account}|${outcome.rtt}|${outcome.region}`;
}

/** Whether every field of `outcome` is one of its enum's values: nothing else is ever counted. */
export function isPairedOutcome(outcome: PairedOutcome): boolean {
    return (PAIRED_ROUTES as readonly string[]).includes(outcome.route)
        && (PAIRED_ACCOUNTS as readonly string[]).includes(outcome.account)
        && (RTT_BUCKETS as readonly string[]).includes(outcome.rtt)
        && (REGIONS as readonly string[]).includes(outcome.region);
}

/** A stored key, back to its outcome; null for anything that is not four known values. */
export function parsePairedOutcomeKey(key: string): PairedOutcome | null {
    const parts = key.split('|');
    if (parts.length !== 4) return null;
    const [route, account, rtt, region] = parts as [PairedRoute, PairedAccount, RttBucket, Region];
    const outcome = { route, account, rtt, region };
    return isPairedOutcome(outcome) ? outcome : null;
}

/** The median of a few round trips in ms, or null with none. */
export function medianMs(samples: readonly number[]): number | null {
    const sorted = samples.filter(Number.isFinite).sort((a, b) => a - b);
    if (sorted.length === 0) return null;
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
