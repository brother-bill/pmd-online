/**
 * Sync sprite-joint-coverage.ts with the CDN's body joint dots.
 *
 * SpriteCollab ships an `Offsets` sheet beside every animation, read as
 * `<Anim>-Offsets-Data.json`: per direction and frame, the four colored
 * dots PMD itself uses to hold an item or place an effect (`red` the left
 * hand, `blue` the right, `black` the head, `green` the body; the reading
 * `accessory-pose.ts` makes). Pecharunt's chains (`keeper-chains.ts`) bind
 * to those dots on whatever species stands there, so this sweep records,
 * for each dex number 1..1025, which dots its default coat's Idle, Walk and
 * Hurt sheets carry, and REWRITES
 * src/app/shared/config/sprite-joint-coverage.ts with the species that
 * have to fall back (no hand dots: the body point; no body dot either: the
 * frame's center). The chain reads the live dots every frame either way;
 * the file is the record a spec holds the fallback list to.
 *
 *   pnpm run sync:sprite-joints            # rewrite the file
 *   pnpm run sync:sprite-joints --dry-run  # the audit only
 *
 * Species with no sprite at all (`sprite-coverage.ts`) stand as the
 * Substitute, whose own dots are swept as dex 0.
 */
import { writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { assetBase } from './assets/asset-base.ts';
import { substituteVariantOf } from '../src/app/shared/lib/sprites/substitute-doll.ts';
import { MISSING_SPRITE_DEX_NOS } from '../src/app/shared/config/sprite-coverage.ts';

const MAX_DEX = 1025;
const CONCURRENCY = 16;
const RETRIES = 2;
/** The animations a chained body stands, walks and flinches in. */
export const JOINT_ANIMATIONS = ['Idle', 'Walk', 'Hurt'] as const;

export const JOINT_COVERAGE_FILE = join(dirname(fileURLToPath(import.meta.url)), '../src/app/shared/config/sprite-joint-coverage.ts');

type Dot = 'red' | 'blue' | 'black' | 'green';
type Frame = Partial<Record<Dot, readonly { x: number; y: number }[]>>;
type Sheet = readonly { direction: number; frames: readonly Frame[] }[];

/** What one species' sheets carry, frame by frame across `JOINT_ANIMATIONS`. */
export interface JointTally {
    frames: number;
    /** Frames with at least one hand dot. */
    hands: number;
    /** Frames with a body dot. */
    body: number;
    /** Frames with a head dot. */
    head: number;
    /** Frames with neither a hand dot nor a body dot (a chain there binds to the frame's center). */
    bare: number;
}

export function tallySheet(sheet: Sheet, into: JointTally): void {
    for (const row of sheet) {
        for (const frame of row.frames ?? []) {
            into.frames++;
            if (frame.red?.length || frame.blue?.length) into.hands++;
            if (frame.green?.length) into.body++;
            if (frame.black?.length) into.head++;
            if (!frame.red?.length && !frame.blue?.length && !frame.green?.length) into.bare++;
        }
    }
}

interface Deps {
    base: string;
    fetchJson: (url: string) => Promise<unknown | null>;
    log: (line: string) => void;
}

async function fetchJsonWithRetry(url: string): Promise<unknown | null> {
    for (let attempt = 0; attempt <= RETRIES; attempt++) {
        try {
            const res = await fetch(url);
            if (res.ok) return await res.json();
            if (res.status === 404) return null;
        } catch {
            /* a hiccup: retry */
        }
        await new Promise(r => setTimeout(r, 500 * (attempt + 1)));
    }
    return null;
}

interface Manifest {
    default_variant?: string;
    variants?: Record<string, { metadata?: { path?: string }; animations?: Record<string, { files?: { offset_data?: string } }> }>;
}

export async function tallySpecies(dexNo: number, deps: Deps): Promise<JointTally | null> {
    const id = String(dexNo).padStart(4, '0');
    const manifest = (await deps.fetchJson(`${deps.base}/sprites/${id}/manifest.json`)) as Manifest | null;
    if (!manifest?.variants) return null;
    // A manifest's `default_variant` is not always one of its keys (Pyroar's
    // and Oricorio's are '0000' over '0000/0000/0002' and '0001'): the first
    // variant then, as the game's own pick falls back. The Substitute's is the doll.
    const variantId = substituteVariantOf({ id, variants: manifest.variants }) ?? (manifest.default_variant && manifest.variants[manifest.default_variant] ? manifest.default_variant : Object.keys(manifest.variants)[0]);
    const variant = manifest.variants[variantId];
    if (!variant) return null;
    const path = variant.metadata?.path ?? variantId;
    const tally: JointTally = { frames: 0, hands: 0, body: 0, head: 0, bare: 0 };
    for (const anim of JOINT_ANIMATIONS) {
        const file = variant.animations?.[anim]?.files?.offset_data;
        if (!file) continue;
        const sheet = (await deps.fetchJson(`${deps.base}/sprites/${id}/${path}/${file}`)) as Sheet | null;
        if (Array.isArray(sheet)) tallySheet(sheet, tally);
    }
    return tally;
}

export interface JointCoverage {
    /** Hand dots on no frame: the chain binds to the body point. */
    noHands: number[];
    /** Hand dots on some frames only: those frames fall back to the body point. */
    someHands: number[];
    /** No body dot on any frame either: the chain binds to the frame's center. */
    noBody: number[];
    /** Some frames carry neither a hand nor a body dot: those frames bind to the frame's center. */
    someBare: number[];
    /** No head dot on any frame: a neck chain binds to the body point. */
    noHead: number[];
    /** The sheets could not be read at all (sweep it again). */
    unread: number[];
}

export async function sweep(deps: Deps): Promise<JointCoverage> {
    const out: JointCoverage = { noHands: [], someHands: [], noBody: [], someBare: [], noHead: [], unread: [] };
    // Dex 0 is the Substitute every sprite-less species stands as.
    const ids = [0, ...Array.from({ length: MAX_DEX }, (_, i) => i + 1).filter(id => !MISSING_SPRITE_DEX_NOS.has(id))];
    for (let i = 0; i < ids.length; i += CONCURRENCY) {
        await Promise.all(
            ids.slice(i, i + CONCURRENCY).map(async id => {
                const tally = await tallySpecies(id, deps);
                if (!tally || tally.frames === 0) {
                    out.unread.push(id);
                    return;
                }
                if (tally.hands === 0) out.noHands.push(id);
                else if (tally.hands < tally.frames) out.someHands.push(id);
                if (tally.body === 0) out.noBody.push(id);
                if (tally.bare > 0) out.someBare.push(id);
                if (tally.head === 0) out.noHead.push(id);
            }),
        );
        deps.log(`…${Math.min(i + CONCURRENCY, ids.length)}/${ids.length}`);
    }
    for (const list of Object.values(out)) (list as number[]).sort((a, b) => a - b);
    return out;
}

function numberLines(ids: readonly number[]): string {
    const lines: string[] = [];
    for (let i = 0; i < ids.length; i += 18) lines.push('    ' + ids.slice(i, i + 18).join(', ') + ',');
    return lines.join('\n');
}

export function renderJointCoverage(coverage: JointCoverage, today: string): string {
    const set = (name: string, doc: string, ids: readonly number[]) =>
        `/** ${doc} */\nexport const ${name}: ReadonlySet<number> = new Set(${ids.length ? `[\n${numberLines(ids)}\n]` : '[]'});\n`;
    return `/**
 * Which body joint dots each species' sprite sheets carry (SpriteCollab's
 * \`Offsets\`: red the left hand, blue the right, black the head, green the
 * body), as of the ${today} sweep of the default coat's ${JOINT_ANIMATIONS.join(', ')}
 * sheets. Dex 0 is the Substitute, which every species in
 * \`MISSING_SPRITE_DEX_NOS\` stands as.
 *
 * GENERATED FILE, do not hand-edit the sets: \`pnpm run sync:sprite-joints\`
 * rewrites it from the live CDN. Pecharunt's chains (\`keeper-chains.ts\`)
 * read the live dots every frame; this is the record of who falls back,
 * which \`body-joints.spec.ts\` lists by name.
 */
${set('NO_HAND_POINT_DEX_NOS', 'No hand dot on any frame: a chain binds to the body point.', coverage.noHands)}
${set('SOME_HAND_POINT_DEX_NOS', 'Hand dots on some frames only: the others fall back to the body point.', coverage.someHands)}
${set('NO_BODY_POINT_DEX_NOS', 'No body dot on any frame either: a chain binds to the frame center.', coverage.noBody)}
${set('SOME_BARE_FRAME_DEX_NOS', 'Some frames carry neither a hand nor a body dot: those bind to the frame center.', coverage.someBare)}
${set('NO_HEAD_POINT_DEX_NOS', 'No head dot on any frame: a neck chain binds to the body point.', coverage.noHead)}`;
}

async function main(argv: readonly string[]): Promise<void> {
    const dryRun = argv.includes('--dry-run');
    for (const arg of argv) if (arg !== '--dry-run') throw new Error(`Unknown argument: ${arg} (the one flag is --dry-run)`);
    const deps: Deps = { base: assetBase(), fetchJson: fetchJsonWithRetry, log: line => console.error(line) };
    const coverage = await sweep(deps);
    console.log(JSON.stringify(coverage));
    if (coverage.unread.length) throw new Error(`Could not read the sheets of ${coverage.unread.join(', ')}: sweep again before writing.`);
    if (dryRun) return;
    writeFileSync(JOINT_COVERAGE_FILE, renderJointCoverage(coverage, new Date().toISOString().slice(0, 10)));
    console.error(`Rewrote ${JOINT_COVERAGE_FILE}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    main(process.argv.slice(2)).catch((error: unknown) => {
        console.error(error instanceof Error ? error.message : error);
        process.exit(1);
    });
}
