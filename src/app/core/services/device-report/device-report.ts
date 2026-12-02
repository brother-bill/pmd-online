/**
 * The device report (owner 2026-11-29, api-time's `pmd/devices/README.md`):
 * what a signed-in player plays on, as the one request header
 * {@link DEVICE_REPORT_HEADER} on a signed-in `/pmd` request the game
 * already makes. `DeviceReportService` gathers the facts and decides when one
 * is due; this file only turns facts into the header's value.
 *
 * Form-encoded, version 1, the format api-time's `device-report.ts` parses:
 *
 * ```
 * v=1&vw=1280&vh=720&dpr=2&touch=0&pad=1&gl=ANGLE+(...)&preset=3d-high&app=2026.11.29%2Babc1234&pv=15.0.0&persist=1
 * ```
 *
 * `persist` (`navigator.storage.persisted()`, iPhone audit A2/T5) is newer
 * than api-time's parser, which skips a key it does not read, so the report
 * is recorded as before and `persist` is kept from the day api-time reads it
 * (`1` or `0`, the same as `touch`).
 *
 * Every key is held here to the pattern the server validates it with, and a
 * value that would not pass is left out rather than sent: the server keeps a
 * row's last good value for a missing key, and a junk one would cost the same
 * and say less. The whole value stays under {@link DEVICE_REPORT_MAX_BYTES},
 * which the server refuses outright; the renderer string is the only key
 * long enough to reach it, so it is the first to go.
 *
 * Pure: no `window`, no `navigator`, so every case is a unit spec.
 */

/** The request header. api-time reads it lowercased (`x-pmd-device`); HTTP header names are case-blind. */
export const DEVICE_REPORT_HEADER = 'X-PMD-Device';

/** The longest value api-time accepts, in bytes (its `DEVICE_REPORT_MAX`). A longer one is no report at all. */
export const DEVICE_REPORT_MAX_BYTES = 1024;

/** What the game knows about the device; a key it cannot read is absent or null. */
export interface DeviceFacts {
    /** The viewport's CSS size (`innerWidth`/`innerHeight`). The server keeps its bucket. */
    readonly viewportWidth?: number | null;
    readonly viewportHeight?: number | null;
    /** `devicePixelRatio`. */
    readonly pixelRatio?: number | null;
    /** `navigator.maxTouchPoints > 0`. */
    readonly touch?: boolean | null;
    /** A gamepad was connected this session. */
    readonly gamepad?: boolean | null;
    /** The unmasked WebGL renderer, as the game reads it to pick a graphics preset. */
    readonly webglRenderer?: string | null;
    /** The 2D/3D view and graphics preset: `2d`, `3d-high`. */
    readonly preset?: string | null;
    /** The build (`version.json`'s stamp). */
    readonly appVersion?: string | null;
    /** `navigator.userAgentData`'s high-entropy `platformVersion`. */
    readonly platformVersion?: string | null;
    /** `navigator.storage.persisted()`: is this origin's storage kept from eviction. */
    readonly persisted?: boolean | null;
}

/** The server's own patterns (api-time `device-report.ts`), so nothing is sent that it would drop. */
const PRESET = /^[a-z0-9][a-z0-9-]{0,23}$/;
const APP_VERSION = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,39}$/;
const PLATFORM_VERSION = /^\d{1,5}(?:\.\d{1,5}){0,3}$/;
/** Printable ASCII and Latin-1: what the server keeps of a renderer string. */
const RENDERER = /^[\x20-\x7E\u00A0-\u00FF]{1,200}$/;
const RENDERER_MAX_CHARS = 200;
/** `vw`/`vh` are at most five digits. */
const MAX_VIEWPORT = 99_999;
/** The server keeps a pixel ratio between these. */
const MIN_PIXEL_RATIO = 0.25;
const MAX_PIXEL_RATIO = 10;

/** Dropped in this order while the value is over the cap: the longest first. */
const DROP_ORDER = ['gl', 'app', 'preset', 'pv'] as const;

function viewport(value: number | null | undefined): string | null {
    if (typeof value !== 'number' || !Number.isFinite(value)) return null;
    const px = Math.round(value);
    return px >= 1 && px <= MAX_VIEWPORT ? String(px) : null;
}

/** At most four decimals, the server's `\d{1,2}(\.\d{1,4})?`, inside its range. */
function pixelRatio(value: number | null | undefined): string | null {
    if (typeof value !== 'number' || !Number.isFinite(value)) return null;
    const rounded = Math.round(value * 10_000) / 10_000;
    return rounded >= MIN_PIXEL_RATIO && rounded <= MAX_PIXEL_RATIO ? String(rounded) : null;
}

function flag(value: boolean | null | undefined): string | null {
    return typeof value === 'boolean' ? (value ? '1' : '0') : null;
}

/** Trimmed and cut to the server's 200 characters; null when it holds a character the server would refuse. */
function renderer(value: string | null | undefined): string | null {
    if (typeof value !== 'string') return null;
    const cut = value.trim().slice(0, RENDERER_MAX_CHARS).trim();
    return RENDERER.test(cut) ? cut : null;
}

function matching(value: string | null | undefined, pattern: RegExp): string | null {
    return typeof value === 'string' && pattern.test(value) ? value : null;
}

/** Bytes of an ASCII string: a form-encoded value is ASCII, so it is its length. */
function bytes(value: string): number {
    return new TextEncoder().encode(value).length;
}

/** The header's value for `facts`: always `v=1`, then each key that reads. */
export function deviceReportHeader(facts: DeviceFacts): string {
    const entries: [string, string | null][] = [
        ['vw', viewport(facts.viewportWidth)],
        ['vh', viewport(facts.viewportHeight)],
        ['dpr', pixelRatio(facts.pixelRatio)],
        ['touch', flag(facts.touch)],
        ['pad', flag(facts.gamepad)],
        ['gl', renderer(facts.webglRenderer)],
        ['preset', matching(facts.preset, PRESET)],
        ['app', matching(facts.appVersion, APP_VERSION)],
        ['pv', matching(facts.platformVersion, PLATFORM_VERSION)],
        ['persist', flag(facts.persisted)],
    ];
    const params = new URLSearchParams([['v', '1']]);
    for (const [key, value] of entries) {
        if (value !== null) params.append(key, value);
    }
    for (const key of DROP_ORDER) {
        if (bytes(params.toString()) <= DEVICE_REPORT_MAX_BYTES) break;
        params.delete(key);
    }
    return params.toString();
}
