import { environment } from './environments/environment';

/**
 * Pre-bootstrap password gate (2026-07-23): production builds show a
 * plain-DOM password prompt BEFORE Angular bootstraps — main.ts only
 * dynamic-imports the app after this resolves, so the game bundle, CDN
 * assets, RxDB and API traffic all wait behind it.
 *
 * - The password is compared as a SHA-256 digest so the bundle carries no
 *   grep-able plaintext (this is a soft lock, not real auth — anyone who
 *   reads the source can lift the hash into localStorage).
 * - Wrong attempts back off exponentially (1s → 30s cap) and the counter
 *   persists in localStorage, so refresh-spamming doesn't reset it. The
 *   point is to keep casual visitors from hammering the API server.
 * - A correct unlock stores the hash in localStorage; rotating the
 *   password invalidates old unlocks automatically.
 * - Dev builds skip the gate entirely (e2e + probes stay frictionless).
 *   Automation against a PROD build can pre-seed
 *   localStorage['pmd:gate:ok'] with GATE_HASH via addInitScript.
 */

/**
 * SHA-256 of the current password. The password itself is written nowhere in
 * this repository, which is public: whoever rotates it shares it out of band
 * and changes only this digest (and the spec that pins it).
 */
export const GATE_HASH = 'eaa2bded32cc585d3f37c5319abe8890ad28a697ed66d5823f10536cc9c0fdb9';

const OK_KEY = 'pmd:gate:ok';
const ATTEMPTS_KEY = 'pmd:gate:attempts';
const LOCKED_UNTIL_KEY = 'pmd:gate:lockedUntil';

/** Backoff after the nth wrong attempt: 1s, 2s, 4s, … capped at 30s. */
export function gateBackoffMs(wrongAttempts: number): number {
    if (wrongAttempts <= 0) return 0;
    return Math.min(2 ** (wrongAttempts - 1), 30) * 1000;
}

async function sha256Hex(text: string): Promise<string> {
    const data = new TextEncoder().encode(text);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
        .map(b => b.toString(16).padStart(2, '0'))
        .join('');
}

function storage(): Storage | null {
    try {
        return window.localStorage;
    } catch {
        return null; // blocked storage → gate still works, throttle per-load
    }
}

export async function passwordGate(): Promise<void> {
    if (!environment.production) return;
    if (storage()?.getItem(OK_KEY) === GATE_HASH) return;

    document.body.insertAdjacentHTML(
        'beforeend',
        `<div id="pmd-gate" style="position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;background:#12132b;font-family:system-ui,sans-serif;">
            <form id="pmd-gate-form" style="background:#1d1f3e;border:2px solid #d4af37;border-radius:8px;padding:28px 32px;max-width:320px;width:90%;text-align:center;">
                <h1 style="color:#f5e9c8;font-size:1.2rem;margin:0 0 16px;">PMD Online</h1>
                <label for="pmd-gate-input" style="display:block;color:#f5e9c8;font-size:0.95rem;margin-bottom:8px;">Enter the password to play</label>
                <input id="pmd-gate-input" type="password" autocomplete="off" style="width:100%;box-sizing:border-box;padding:8px 10px;border-radius:4px;border:1px solid #d4af37;background:#12132b;color:#fff;font-size:1rem;" />
                <button id="pmd-gate-btn" type="submit" style="margin-top:14px;width:100%;padding:8px;border-radius:4px;border:1px solid #d4af37;background:#d4af37;color:#12132b;font-size:1rem;font-weight:600;cursor:pointer;">Enter</button>
                <p id="pmd-gate-msg" role="status" aria-live="polite" style="min-height:1.2em;color:#ff9d9d;font-size:0.85rem;margin:10px 0 0;"></p>
            </form>
        </div>`,
    );

    const overlay = document.getElementById('pmd-gate') as HTMLDivElement;
    const form = document.getElementById('pmd-gate-form') as HTMLFormElement;
    const input = document.getElementById('pmd-gate-input') as HTMLInputElement;
    const button = document.getElementById('pmd-gate-btn') as HTMLButtonElement;
    const msg = document.getElementById('pmd-gate-msg') as HTMLParagraphElement;
    input.focus();

    const store = storage();
    let attempts = Number(store?.getItem(ATTEMPTS_KEY) ?? '0') || 0;
    let lockedUntil = Number(store?.getItem(LOCKED_UNTIL_KEY) ?? '0') || 0;
    let countdownTimer: ReturnType<typeof setInterval> | undefined;

    const applyLockState = (): void => {
        const remaining = lockedUntil - Date.now();
        if (remaining > 0) {
            input.disabled = true;
            button.disabled = true;
            button.style.opacity = '0.5';
            msg.textContent = `Wrong password — wait ${Math.ceil(remaining / 1000)}s`;
        } else {
            input.disabled = false;
            button.disabled = false;
            button.style.opacity = '1';
            if (countdownTimer !== undefined) {
                clearInterval(countdownTimer);
                countdownTimer = undefined;
            }
            input.focus();
        }
    };

    const startCountdown = (): void => {
        applyLockState();
        if (lockedUntil > Date.now() && countdownTimer === undefined) {
            countdownTimer = setInterval(applyLockState, 250);
        }
    };

    // A mid-backoff refresh resumes the countdown instead of resetting it
    startCountdown();

    await new Promise<void>(resolve => {
        form.addEventListener('submit', e => {
            e.preventDefault();
            if (Date.now() < lockedUntil) return;
            void (async () => {
                let hash = '';
                try {
                    hash = await sha256Hex(input.value);
                } catch {
                    /* no crypto.subtle (non-secure context) → treated as wrong */
                }
                if (hash === GATE_HASH) {
                    store?.setItem(OK_KEY, GATE_HASH);
                    store?.removeItem(ATTEMPTS_KEY);
                    store?.removeItem(LOCKED_UNTIL_KEY);
                    overlay.remove();
                    resolve();
                    return;
                }
                attempts++;
                lockedUntil = Date.now() + gateBackoffMs(attempts);
                store?.setItem(ATTEMPTS_KEY, String(attempts));
                store?.setItem(LOCKED_UNTIL_KEY, String(lockedUntil));
                input.value = '';
                startCountdown();
            })();
        });
    });
}
