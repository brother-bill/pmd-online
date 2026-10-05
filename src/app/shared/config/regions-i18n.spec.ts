import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REGIONS, THREADS } from './regions.config';

/**
 * Every string the dungeon gate can put on screen for a region or a lateral
 * route, in every locale the app ships (doc 21 §4.3's "locked regions expose
 * their state as TEXT" only holds if the text exists).
 *
 * `validate:story-keys` covers the `story.*` subtree; these keys live under
 * `dungeon_select.*`, which it does not read — so this spec is the guard.
 * A missing key renders as the raw key id, which is exactly the failure a
 * non-English player would hit and an English-speaking author never would.
 */

const LOCALES = ['en', 'es', 'ja'] as const;

function load(locale: string): Record<string, unknown> {
    const path = ['public/i18n', 'apps/pmd-online/public/i18n']
        .map(base => join(process.cwd(), base, `${locale}.json`))
        .find(existsSync);
    if (!path) throw new Error(`missing locale file: ${locale}.json`);
    return JSON.parse(readFileSync(path, 'utf-8')) as Record<string, unknown>;
}

function lookup(bundle: Record<string, unknown>, key: string): unknown {
    let node: unknown = bundle;
    for (const part of key.split('.')) {
        node = (node as Record<string, unknown> | undefined)?.[part];
    }
    return node;
}

/** Keys the gate renders that are not per-region or per-route. */
const SHARED_KEYS = [
    'dungeon_select.region_band',
    'dungeon_select.region_band_shut',
    'dungeon_select.route_band',
    'dungeon_select.route_band_shut',
    'dungeon_select.group_open',
    'dungeon_select.tier_range',
    'dungeon_select.lock.cleared',
    'dungeon_select.lock.cleared_times',
    'dungeon_select.lock.region',
    'dungeon_select.lock.rank',
    'dungeon_select.lock.token',
    'dungeon_select.lock.key',
    'dungeon_select.lock.beat',
    'dungeon_select.lock.choice',
    'dungeon_select.lock.unknown',
    'dungeon_select.lock.or_other',
    'dungeon_select.list_region',
    // The world map (doc 41 §9 W1) — the gate's first screen now.
    'world_map.title',
    'world_map.list',
    'world_map.close',
    'world_map.routes',
    'world_map.node_name',
    'world_map.short.pit',
    'world_map.short.raid',
    'world_map.state.current',
    'world_map.state.cleared',
    'world_map.hint.open',
    'world_map.hint.back',
    'world_map.hint.move',
    'world_map.hint.road',
];

/** The `{{param}}` names each templated key must keep in every locale. */
const PARAMS: Readonly<Record<string, readonly string[]>> = {
    'dungeon_select.group_open': ['open', 'total'],
    'dungeon_select.tier_range': ['min', 'max'],
    'dungeon_select.lock.cleared': ['dungeon'],
    'dungeon_select.lock.cleared_times': ['dungeon', 'times'],
    'dungeon_select.lock.region': ['region'],
    'dungeon_select.lock.rank': ['rank'],
    'dungeon_select.lock.token': ['count'],
    'dungeon_select.lock.or_other': ['reason'],
    'dungeon_select.list_region': ['region', 'total'],
    'world_map.list': ['total'],
    'world_map.routes': ['count'],
    'world_map.node_name': ['name', 'details'],
};

describe.each(LOCALES)('%s.json — the progression web', locale => {
    const bundle = load(locale);

    const required = [
        ...SHARED_KEYS,
        // `.short` is the world map's node label (doc 41 §11 Q3): the full
        // name collides with its neighbours at the map's label size.
        ...REGIONS.flatMap(r => [`${r.keyBase}.name`, `${r.keyBase}.rumour`, `${r.keyBase}.short`]),
        ...THREADS.flatMap(t => [`${t.keyBase}.name`, `${t.keyBase}.blurb`]),
    ];

    it.each(required)('has %s', key => {
        const value = lookup(bundle, key);
        expect(typeof value, key).toBe('string');
        expect((value as string).trim().length, key).toBeGreaterThan(0);
    });

    it('keeps every interpolation parameter', () => {
        for (const [key, params] of Object.entries(PARAMS)) {
            const value = lookup(bundle, key) as string;
            for (const param of params) {
                // A translator who drops `{{dungeon}}` ships "Clear  first".
                expect(value, `${locale} ${key}`).toContain(`{{${param}}}`);
            }
        }
    });

    it('never leaks a gate id to the player', () => {
        // Beat ids, choice ids and token ids are engineering strings. The
        // lock sentences say what to DO, never which flag is false.
        for (const key of ['dungeon_select.lock.beat', 'dungeon_select.lock.choice']) {
            expect(lookup(bundle, key)).not.toMatch(/\{\{/);
        }
    });
});
