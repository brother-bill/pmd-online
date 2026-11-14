/**
 * Netcode debug logging (doc 10). Switched on by the Dev tools hub's
 * "Netcode log" switch (`DebugToolsService`, off by default and remembered
 * per browser, through {@link setMpLogConsole}), or at runtime from the
 * console via `window.__mpDebug = true` (set false to silence again), which
 * wins over the switch.
 *
 * Every line is prefixed `[MPSync:<tag>]` with a session-relative ms
 * timestamp, so two clients' logs can be pasted side by side and lined up.
 * Keep call sites single-line and cheap — args are only stringified by the
 * console itself when logging is on.
 *
 * Whether or not the console is on, every line also reaches the attached
 * sink: `MpEventLogService` keeps it as a `sys` entry (doc 51 §5), with the
 * ids `sid()` shortened rewritten to aliases.
 */

const origin = Date.now();
let consoleOn = false;

/** The hub's switch: print `mplog` lines to the console. */
export function setMpLogConsole(on: boolean): void {
    consoleOn = on;
}

/** Where `mplog` lines and `sid()` ids go besides the console. */
export interface MpLogSink {
    line(tag: string, args: readonly unknown[]): void;
    /** A full peer id `sid()` was asked to shorten, so the sink can alias it. */
    peer(id: string): void;
}

let sink: MpLogSink | null = null;

/**
 * Attach the one sink (the root `MpEventLogService`). The returned detach
 * clears it only while it is still this sink, so a second injector (a spec's
 * next TestBed) that attached its own is not unhooked by the first one's
 * teardown.
 */
export function attachMpLogSink(next: MpLogSink): () => void {
    sink = next;
    return () => {
        if (sink === next) sink = null;
    };
}

function enabled(): boolean {
    const w = typeof window !== 'undefined' ? (window as { __mpDebug?: boolean }) : undefined;
    if (w?.__mpDebug !== undefined) return w.__mpDebug === true;
    return consoleOn;
}

export function mplog(tag: string, ...args: unknown[]): void {
    sink?.line(tag, args);
    if (!enabled()) return;
    const t = ((Date.now() - origin) / 1000).toFixed(3);
    console.log(`[MPSync:${tag}] +${t}s`, ...args);
}

/** Short peer id for log lines — never throws on unexpected shapes. */
export function sid(id: unknown): string {
    if (typeof id === 'string' && id) sink?.peer(id);
    return typeof id === 'string' ? id.slice(0, 6) : String(id);
}
