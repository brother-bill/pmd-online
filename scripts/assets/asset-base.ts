/**
 * The asset tree every asset script reads: one `ASSET_BASE_URL`.
 *
 * The game's generators, audits, validators and measurements read sprites,
 * manifests, atlases and models over HTTP. By default that is our CDN,
 * `https://assets.tahatime.com`. Set `ASSET_BASE_URL` to point a run at
 * another tree with the same layout, for example a community builder's own
 * folder served by `pmd-assets serve <folder>` (http://localhost:8788):
 *
 *     ASSET_BASE_URL=http://localhost:8788 pnpm run audit:items
 *
 * The value loses its trailing slashes, so a script joins paths with
 * `${base}/${path}` and never doubles one. An empty value means "not set".
 * Anything but an http or https URL is refused before a request goes out.
 *
 * Every run prints which tree it read, on stderr, before its own output, so
 * a report can never be mistaken for one about another tree (stdout stays
 * the script's own, for whatever reads it).
 *
 * Two scripts describe OUR CDN rather than any tree:
 * `generate-asset-attribution.ts` and `verify-spritecollab-bytes.ts`. They
 * read the same variable, and their headers say what their output means
 * when it points somewhere else.
 */
import { basename } from 'node:path';

/** The tree a run reads when `ASSET_BASE_URL` is not set. */
export const DEFAULT_ASSET_BASE = 'https://assets.tahatime.com';

/** The one variable every asset script reads. */
export const ASSET_BASE_ENV = 'ASSET_BASE_URL';

export interface AssetBase {
    /** The base URL, with no trailing slash. */
    url: string;
    /** True when `ASSET_BASE_URL` chose it, false for the default. */
    fromEnv: boolean;
}

type Env = Readonly<Record<string, string | undefined>>;

/** Read `ASSET_BASE_URL` (or the default) without printing anything. */
export function resolveAssetBase(env: Env = process.env): AssetBase {
    const raw = env[ASSET_BASE_ENV]?.trim() ?? '';
    if (!raw) return { url: DEFAULT_ASSET_BASE, fromEnv: false };
    const url = raw.replace(/\/+$/, '');
    let parsed: URL;
    try {
        parsed = new URL(url);
    } catch {
        throw new Error(`${ASSET_BASE_ENV} is not a URL: ${JSON.stringify(raw)} (try http://localhost:8788)`);
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error(`${ASSET_BASE_ENV} must be an http or https URL, not ${parsed.protocol} (${JSON.stringify(raw)})`);
    }
    return { url, fromEnv: true };
}

/** The line a run prints: which tree, and where that choice came from. */
export function describeAssetBase(base: AssetBase, script: string): string {
    const why = base.fromEnv ? `from ${ASSET_BASE_ENV}` : `the default; set ${ASSET_BASE_ENV} to read another tree`;
    return `[${script}] asset tree: ${base.url} (${why})`;
}

/**
 * The base URL a script joins its asset paths onto. Call it once, at the
 * start of a run: it prints the tree it read.
 */
export function assetBase(opts: { script?: string; env?: Env; log?: (line: string) => void } = {}): string {
    const base = resolveAssetBase(opts.env);
    const script = opts.script ?? basename(process.argv[1] ?? 'script').replace(/\.[cm]?[jt]s$/, '');
    (opts.log ?? (line => console.error(line)))(describeAssetBase(base, script));
    return base.url;
}
