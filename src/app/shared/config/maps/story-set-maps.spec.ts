import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readDistrictMap, type TiledMapJson } from '../../../core/scenes/district-kit/district-map';
import { mapReach, type ObstacleFixture } from '../../../../testing/station-reach';

/**
 * The two story sets (doc 70 §14.1): Team Rascal's hideout (A3-3b, A3-4a)
 * and the Temporal Tower summit (A3-2a), each a PixelLab painting with
 * collision from a hand-drawn mask (`author:zone-collision`), staged in
 * `docs/reference/story-sets/`. The hideout is A3-3b's and A3-4a's set
 * since 2026-12-15 (`HideoutSetScene`) and the summit A3-2a's since
 * 2026-12-16 (`TemporalSummitScene`); each scene's cutscene spec floods its
 * own marks too (`hideout-set-cutscenes.spec.ts`, `summit-set-cutscene.spec.ts`).
 * This holds each map to its staged painting, and every point a scene stands
 * somebody on to the floor a walker can reach from the spawn. A point that is
 * meant to be off the floor is named in `PERCHES`.
 */
const SETS = {
    'set-hideout': {
        image: 'feature/set/hideout.png',
        stations: ['spawn', 'door', 'label-latias', 'label-canal', 'label-whiscash', 'cushion', 'nib-perch'],
        exits: { mill: 'S' },
    },
    'set-temporal-summit': {
        image: 'feature/set/temporal-summit.png',
        stations: ['spawn', 'door', 'dialga', 'palkia', 'hero', 'partner'],
        exits: { stairs: 'S' },
    },
} as const;

/** Points staged on a piece of the set, not on its floor: Nib sits on the top shelf in A3-4a. */
const PERCHES: ReadonlySet<string> = new Set(['set-hideout:nib-perch']);

interface AllowlistRow {
    key: string;
    bytes: number;
    sha256: string;
    width: number;
    height: number;
}

const ALLOWLIST = JSON.parse(readFileSync('docs/reference/story-sets/upload-allowlist.json', 'utf8')) as AllowlistRow[];

describe('story set maps', () => {
    for (const [file, set] of Object.entries(SETS)) {
        describe(file, () => {
            const json = JSON.parse(readFileSync(`public/maps/${file}.json`, 'utf8')) as TiledMapJson;
            const map = readDistrictMap(json);

            it('draws its staged painting at the painting\'s own size', () => {
                const row = ALLOWLIST.find(entry => entry.key === set.image);
                expect(row, set.image).toBeDefined();
                expect(json.layers.find(layer => layer.name === 'Below Player')?.image).toBe(set.image);
                expect([map.widthPx, map.heightPx]).toEqual([row!.width, row!.height]);
                const png = readFileSync(`docs/reference/story-sets/staging/${set.image}`);
                expect(createHash('sha256').update(png).digest('hex')).toBe(row!.sha256);
            });

            it('names the points its scenes stand people on, and each is on the floor the spawn reaches', () => {
                expect([...map.anchors.keys()]).toEqual([...set.stations]);
                const fixture: ObstacleFixture = { mapWidth: map.widthPx, mapHeight: map.heightPx, colliders: map.colliders };
                const reach = mapReach(fixture, map.anchors.get('spawn')!);
                for (const name of set.stations) {
                    const on = reach.standable(map.anchors.get(name)!);
                    expect(on, name).toBe(!PERCHES.has(`${file}:${name}`));
                }
            });

            it('can be left by walking into its exit from the spawn', () => {
                const reach = mapReach({ mapWidth: map.widthPx, mapHeight: map.heightPx, colliders: map.colliders }, map.anchors.get('spawn')!);
                for (const [name, into] of Object.entries(set.exits)) {
                    const rect = map.exits.get(name);
                    expect(rect, name).toBeDefined();
                    expect(reach.walkInto(map.anchors.get('spawn')!, rect!, into).arrived, name).toBe(true);
                }
            });
        });
    }
});
