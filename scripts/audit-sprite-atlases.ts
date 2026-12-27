/**
 * Sprite-atlas geometry audit (player report 2026-11-13: Fezandipiti's Idle
 * frames misaligned).
 *
 * The game cuts every animation frame where the sheet's atlas JSON says
 * (`PokemonSpriteManager.queueAnimationFiles` → Phaser `load.atlas`), so a
 * JSON left over from an older sheet cuts the new art in the wrong places.
 * This reads every sprite manifest on the CDN (the Substitute 0000 and dex
 * 1..1025) and, for every coat and animation the game can load, checks the
 * Anim and Shadow atlas JSON (and, unless `--no-images`, the PNG's own
 * header) against the manifest's grid, by `atlasGeometryFaults`, the rule
 * `atlas-geometry.spec.ts` pins.
 *
 * It also lists every direction a sheet truly lacks, read off its atlas
 * (`atlasDirectionGaps`), with whether the picture is tall enough to hold the
 * row anyway, and counts the manifests' `available_directions` that disagree
 * with their atlas. That list is not a gap: 391 of them leave out drawn rows
 * (2026-12-24, `sheet-directions.ts`).
 *
 * And it lists every sheet over a phone's texture limit (4096 px), with its
 * size. Those are no fault: the game folds them on a GPU that refuses them
 * (`shared/lib/rendering/fold-sheet.ts`), unless the list says one does not
 * fold.
 *
 * It prints the broken files as a markdown table: those are files for the
 * asset pipeline to re-publish, never something for the game to work
 * around. A broken file is one whose JSON does not tile its sheet at the
 * manifest's frame size; the fix is the JSON regenerated from the current
 * PNG and AnimData.xml.
 *
 * Run:
 *   pnpm run audit:sprite-atlases                       # markdown to stdout
 *   pnpm run audit:sprite-atlases -- --species 1016     # one or more dex numbers
 *   pnpm run audit:sprite-atlases -- --no-images        # JSON vs manifest only
 *   pnpm run audit:sprite-atlases -- --json             # machine-readable
 *   pnpm run audit:sprite-atlases -- --json > run.json      # then render it without re-fetching:
 *   pnpm run audit:sprite-atlases -- --from run.json --out "$(node scripts/lib/records-dir.cjs audit/2026-11-14-sprite-atlases.md)"
 */
import { readFileSync, writeFileSync } from 'node:fs';

import {
    atlasDirectionGaps,
    atlasDirections,
    atlasGeometryFaults,
    describeAtlasFaults,
    overGpuLimit,
    type AtlasGeometryFault,
    type AtlasGridSpec,
    type AtlasSize,
    type SpriteAtlasJson,
} from '../src/app/features/dungeon/lib/dungeon-player/atlas-geometry.ts';
import { assetBase } from './assets/asset-base.ts';
import { PHONE_TEXTURE_PX } from './move-vfx-sheets.ts';

const ASSET_BASE = assetBase();
const MAX_SPRITE_ID = 1025;
const CONCURRENCY = Number(process.env['AUDIT_CONCURRENCY'] ?? 32);
const RETRIES = 2;

interface ManifestAnimation extends AtlasGridSpec {
    files: {
        Anim?: { image: string; json: string };
        Shadow?: { image: string; json: string };
    };
}

interface Manifest {
    id: string;
    name: string;
    variants: Record<string, { animations: Record<string, ManifestAnimation>; metadata?: { path?: string; name?: string } }>;
}

interface Finding {
    dex: string;
    species: string;
    variant: string;
    animation: string;
    layer: 'Anim' | 'Shadow';
    json: string;
    image: string;
    grid: string;
    lastModifiedJson: string | null;
    lastModifiedImage: string | null;
    /** The JSON's `meta.size`, and the PNG's own (null under `--no-images`). */
    jsonSize: AtlasSize | null;
    imageSize: AtlasSize | null;
    /** The JSON cuts one even grid of its own cell size (whatever that is). */
    jsonIsGrid: boolean;
    faults: AtlasGeometryFault[];
    verdict: Verdict;
}

/** A sheet of several rows whose atlas lacks some of the eight. */
interface DirectionGap {
    dex: string;
    species: string;
    variant: string;
    animation: string;
    layer: 'Anim' | 'Shadow';
    lacks: string[];
    /** The PNG's height in rows; null under `--no-images`. */
    pictureRows: number | null;
}

/** A sheet over `PHONE_TEXTURE_PX` on a side (`overGpuLimit`). */
interface WideSheet {
    dex: string;
    species: string;
    variant: string;
    animation: string;
    layer: 'Anim' | 'Shadow';
    size: AtlasSize;
    folds: boolean;
}

/**
 * Which file is out of step, read off the three that should agree: the PNG
 * (the art), its atlas JSON (where the game cuts it) and the manifest grid
 * (AnimData.xml's numbers, which set the frame count and durations).
 */
type Verdict = 'json-stale' | 'animdata-stale' | 'all-stale' | 'json-wrong' | 'unmeasured';

const VERDICT_TEXT: Record<Verdict, string> = {
    'json-stale': 'atlas JSON is older than its PNG: regenerate the JSON from the PNG and AnimData.xml',
    'animdata-stale': 'JSON matches the PNG, AnimData.xml and manifest.json do not: regenerate those from the sheet',
    'all-stale': 'the PNG is newer than its JSON, AnimData.xml and manifest.json: regenerate all three',
    'json-wrong': 'JSON matches the PNG size but cuts it off the grid: regenerate the JSON',
    unmeasured: 'PNG not measured (--no-images)',
};

function atlasVerdict(f: Pick<Finding, 'jsonSize' | 'imageSize' | 'jsonIsGrid' | 'faults'>): Verdict {
    if (!f.imageSize) return 'unmeasured';
    const jsonMatchesImage = !!f.jsonSize && f.jsonSize.w === f.imageSize.w && f.jsonSize.h === f.imageSize.h;
    const gridMatchesImage = !f.faults.some(x => x.kind === 'image-size');
    if (!jsonMatchesImage) return gridMatchesImage ? 'json-stale' : 'all-stale';
    // The JSON and the PNG are a pair. If the JSON is an even grid of its own
    // cells, it is the manifest's numbers that describe some other sheet.
    return f.jsonIsGrid ? 'animdata-stale' : 'json-wrong';
}

/** Does every frame of `atlas` sit on one even grid of the cell its first frame names? */
function isEvenGrid(atlas: SpriteAtlasJson): boolean {
    const entries = Object.entries(atlas.frames);
    const first = entries.find(([name]) => /_000_000\.png$/.test(name))?.[1]?.frame;
    if (!first || first.w <= 0 || first.h <= 0) return false;
    return entries.every(([name, entry]) => {
        const m = name.match(/_(\d{3})_(\d{3})\.png$/);
        const r = entry?.frame;
        return !!m && !!r && r.w === first.w && r.h === first.h &&
            r.x === Number(m[2]) * first.w && r.y === Number(m[1]) * first.h;
    });
}

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const option = (name: string) => {
    const at = args.indexOf(name);
    return at >= 0 ? args[at + 1] : undefined;
};
const speciesArg: string[] = [];
for (let i = 0; i < args.length; i++) {
    if (args[i] === '--species') {
        for (let j = i + 1; j < args.length && !args[j].startsWith('--'); j++) speciesArg.push(args[j]);
    }
}
const checkImages = !flag('--no-images');

async function withRetry<T>(what: string, run: () => Promise<T | 'retry'>): Promise<T> {
    for (let attempt = 0; attempt <= RETRIES; attempt++) {
        try {
            const result = await run();
            if (result !== 'retry') return result;
        } catch {
            /* a network hiccup: retry */
        }
        await new Promise(resolve => setTimeout(resolve, 500 * (attempt + 1)));
    }
    throw new Error(`${what}: no answer after ${RETRIES + 1} tries`);
}

async function fetchJson<T>(url: string): Promise<{ body: T; lastModified: string | null } | null> {
    return withRetry(url, async () => {
        const res = await fetch(url);
        if (res.status === 404) return null;
        if (!res.ok) return 'retry';
        return { body: (await res.json()) as T, lastModified: res.headers.get('last-modified') };
    });
}

/** A PNG's size from its IHDR chunk: the first 24 bytes are enough. */
async function fetchPngSize(url: string): Promise<{ size: AtlasSize; lastModified: string | null } | null> {
    return withRetry(url, async () => {
        const res = await fetch(url, { headers: { Range: 'bytes=0-23' } });
        if (res.status === 404) return null;
        if (!res.ok) return 'retry';
        const bytes = new Uint8Array(await res.arrayBuffer());
        if (bytes.length < 24) return 'retry';
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        return {
            size: { w: view.getUint32(16), h: view.getUint32(20) },
            lastModified: res.headers.get('last-modified'),
        };
    });
}

async function pool<T>(items: readonly T[], run: (item: T) => Promise<void>): Promise<void> {
    let next = 0;
    await Promise.all(
        Array.from({ length: CONCURRENCY }, async () => {
            while (next < items.length) await run(items[next++]);
        }),
    );
}

interface AuditRun {
    manifests: number;
    checked: number;
    findings: Finding[];
    directionGaps: DirectionGap[];
    /** Anim sheets whose manifest list is not the rows their atlas has. */
    wrongLists: number;
    /** Sheets a phone's GPU refuses whole. */
    wideSheets: WideSheet[];
    unreachable: string[];
}

async function scan(): Promise<AuditRun> {
    const dexIds = speciesArg.length
        ? speciesArg.map(id => id.padStart(4, '0'))
        : ['0000', ...Array.from({ length: MAX_SPRITE_ID }, (_, i) => String(i + 1).padStart(4, '0'))];

    const manifests = new Map<string, Manifest>();
    await pool(dexIds, async dex => {
        const got = await fetchJson<Manifest>(`${ASSET_BASE}/sprites/${dex}/manifest.json`);
        if (got) manifests.set(dex, got.body);
    });

    interface Job {
        dex: string;
        species: string;
        variant: string;
        animation: string;
        layer: 'Anim' | 'Shadow';
        spec: ManifestAnimation;
        image: string;
        json: string;
    }
    const jobs: Job[] = [];
    for (const [dex, manifest] of manifests) {
        for (const [variantId, variant] of Object.entries(manifest.variants)) {
            const rel = `sprites/${dex}/${variant.metadata?.path ?? variantId}/`;
            for (const [animation, spec] of Object.entries(variant.animations)) {
                for (const layer of ['Anim', 'Shadow'] as const) {
                    const file = spec.files[layer];
                    if (!file) continue;
                    jobs.push({
                        dex,
                        species: manifest.name.replace(/_/g, ' '),
                        variant: variantId,
                        animation,
                        layer,
                        spec,
                        image: `${rel}${file.image}`,
                        json: `${rel}${file.json}`,
                    });
                }
            }
        }
    }

    const findings: Finding[] = [];
    const directionGaps: DirectionGap[] = [];
    const wideSheets: WideSheet[] = [];
    const unreachable: string[] = [];
    let wrongLists = 0;
    let checked = 0;
    await pool(jobs, async job => {
        const [atlas, png] = await Promise.all([
            fetchJson<SpriteAtlasJson>(`${ASSET_BASE}/${job.json}`),
            checkImages ? fetchPngSize(`${ASSET_BASE}/${job.image}`) : Promise.resolve(undefined),
        ]);
        checked++;
        if (!atlas) {
            unreachable.push(job.json);
            return;
        }
        const prefix = `${job.animation}-${job.layer}`;
        const lacks = atlasDirectionGaps(prefix, atlas.body);
        if (lacks.length > 0) {
            directionGaps.push({
                dex: job.dex,
                species: job.species,
                variant: job.variant,
                animation: job.animation,
                layer: job.layer,
                lacks,
                pictureRows: png ? png.size.h / job.spec.frame_height : null,
            });
        }
        const wide = overGpuLimit(atlas.body, PHONE_TEXTURE_PX, png?.size);
        if (wide) {
            const { dex, species, variant, animation, layer } = job;
            wideSheets.push({ dex, species, variant, animation, layer, ...wide });
        }
        const listed = job.spec.available_directions;
        const drawn = atlasDirections(prefix, atlas.body);
        if (job.layer === 'Anim' && listed && (listed.length !== drawn.length || drawn.some(d => !listed.includes(d)))) {
            wrongLists++;
        }
        const faults = atlasGeometryFaults(prefix, job.spec, atlas.body, png?.size);
        if (faults.length === 0) return;
        findings.push({
            dex: job.dex,
            species: job.species,
            variant: job.variant,
            animation: job.animation,
            layer: job.layer,
            json: job.json,
            image: job.image,
            grid: `${job.spec.frame_width}x${job.spec.frame_height} x${job.spec.frame_count}`,
            lastModifiedJson: atlas.lastModified,
            lastModifiedImage: png?.lastModified ?? null,
            jsonSize: atlas.body.meta?.size ?? null,
            imageSize: png?.size ?? null,
            jsonIsGrid: isEvenGrid(atlas.body),
            faults,
            verdict: 'unmeasured',
        });
    });

    return { manifests: manifests.size, checked, findings, directionGaps, wrongLists, wideSheets, unreachable };
}

const from = option('--from');
const run: AuditRun = from ? (JSON.parse(readFileSync(from, 'utf8')) as AuditRun) : await scan();
const { checked, findings, unreachable } = run;
// A run saved before 2026-12-24 has neither.
const directionGaps = run.directionGaps ?? [];
const wrongLists = run.wrongLists ?? 0;
// Nor has one saved before 2026-12-26 this.
const wideSheets = run.wideSheets ?? [];
for (const f of findings) f.verdict = atlasVerdict(f);

type SheetId = Pick<Finding, 'dex' | 'variant' | 'animation' | 'layer'>;
const order = (a: SheetId, b: SheetId) =>
    a.dex.localeCompare(b.dex) || a.variant.localeCompare(b.variant) ||
    a.animation.localeCompare(b.animation) || a.layer.localeCompare(b.layer);
findings.sort(order);
directionGaps.sort(order);
wideSheets.sort(order);
unreachable.sort();

const day = (stamp: string | null) => (stamp ? new Date(stamp).toISOString().slice(0, 10) : '?');

if (flag('--json')) {
    console.log(JSON.stringify(run, null, 2));
} else {
    const lines: string[] = [
        `# Sprite atlas geometry audit`,
        '',
        `${run.manifests} manifests, ${checked} atlases checked (Anim + Shadow, every coat and animation),` +
            ` ${checkImages ? 'PNG headers read' : 'PNG headers NOT read (--no-images)'}.`,
        `${findings.length} atlases break the manifest's grid; ${unreachable.length} atlas JSONs were not on the CDN.`,
        `${directionGaps.length} sheets lack a direction their atlas should have; ${wrongLists} manifest lists` +
            ' (`available_directions`) are not the rows their atlas has, and the game does not read those.',
        `${wideSheets.length} sheets are over ${PHONE_TEXTURE_PX} px on a side.`,
        '',
        'Rule: `atlasGeometryFaults` (`src/app/features/dungeon/lib/dungeon-player/atlas-geometry.ts`).',
        'Every atlas that breaks it is an ASSET fix, to re-publish on the CDN; the game cuts frames where the JSON says and does not work around it.',
        '',
    ];
    if (findings.length) {
        lines.push('## By species', '', '| dex | species | coat | animations (Anim + Shadow unless noted) | which file is stale |', '|---|---|---|---|---|');
        const groups = new Map<string, Finding[]>();
        for (const f of findings) {
            const key = `${f.dex}|${f.species}|${f.variant}|${f.verdict}`;
            groups.set(key, [...(groups.get(key) ?? []), f]);
        }
        for (const [key, rows] of groups) {
            const [dex, species, variant, verdict] = key.split('|');
            const anims = new Map<string, Set<string>>();
            for (const r of rows) anims.set(r.animation, (anims.get(r.animation) ?? new Set()).add(r.layer));
            const list = [...anims].map(([a, layers]) => (layers.size === 2 ? a : `${a} (${[...layers].join('')} only)`));
            lines.push(`| ${dex} | ${species} | ${variant} | ${list.join(', ')} | ${VERDICT_TEXT[verdict as Verdict]} |`);
        }
        lines.push('', '## Every atlas', '');
        lines.push('| dex | species | coat | animation | file | grid (manifest) | json size | png size | what is wrong | json modified | png modified |');
        lines.push('|---|---|---|---|---|---|---|---|---|---|---|');
        const size = (s: AtlasSize | null) => (s ? `${s.w}x${s.h}` : '?');
        for (const f of findings) {
            lines.push(
                `| ${f.dex} | ${f.species} | ${f.variant} | ${f.animation} | \`${f.json}\` | ${f.grid} |` +
                    ` ${size(f.jsonSize)} | ${size(f.imageSize)} | ${describeAtlasFaults(f.faults)} |` +
                    ` ${day(f.lastModifiedJson)} | ${day(f.lastModifiedImage)} |`,
            );
        }
    }
    if (directionGaps.length) {
        lines.push('', '## Directions a sheet lacks', '');
        lines.push('| dex | species | coat | animation | layer | lacks | rows in the picture |', '|---|---|---|---|---|---|---|');
        for (const g of directionGaps) {
            lines.push(
                `| ${g.dex} | ${g.species} | ${g.variant} | ${g.animation} | ${g.layer} | ${g.lacks.join(', ')} | ${g.pictureRows ?? '?'} |`,
            );
        }
    }
    if (wideSheets.length) {
        lines.push('', `## Sheets over ${PHONE_TEXTURE_PX} px, folded by the game on a GPU that stops there`, '');
        lines.push('| dex | species | coat | animation | layer | png size | folds |', '|---|---|---|---|---|---|---|');
        for (const w of wideSheets) {
            lines.push(
                `| ${w.dex} | ${w.species} | ${w.variant} | ${w.animation} | ${w.layer} | ${w.size.w}x${w.size.h} |` +
                    ` ${w.folds ? 'yes' : 'NO: it is never drawn there, so publish a smaller sheet'} |`,
            );
        }
    }
    if (unreachable.length) {
        lines.push('', '## Atlas JSONs listed by a manifest but not on the CDN', '');
        for (const url of unreachable) lines.push(`- \`${url}\``);
    }
    const text = lines.join('\n') + '\n';
    const out = option('--out');
    if (out) {
        writeFileSync(out, text);
        console.log(`wrote ${out}: ${findings.length} broken atlases`);
    } else {
        process.stdout.write(text);
    }
}
