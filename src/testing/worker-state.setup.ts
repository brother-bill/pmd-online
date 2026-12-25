import { afterAll, afterEach, beforeEach, vi } from 'vitest';
import { settleBackgroundChunkLoads } from '../app/shared/lib/util/background-chunk-loads';
import { EventBus } from '../app/shared/events/event-bus';
import { resetGameplayRng } from '../app/shared/lib/util/rng';
import { spriteLoadMeter } from '../app/shared/lib/sprites/sprite-load-meter';
import { setVirtualPadEnabled } from '../app/shared/lib/input/virtual-pad';
import { setReducedMotionOverride } from '../app/shared/lib/motion/reduced-motion';
import { resetGateWarnings } from '../app/shared/lib/progression-gate/gate';
import { clearStoryCampaigns } from '../app/features/story/lib/campaign-registry';
import { installBuiltInStoryCampaigns } from '../app/features/story/lib/campaigns';

/**
 * The state a WORKER shares, put back before every test.
 *
 * `@angular/build:unit-test` runs vitest with `isolate: false` and bundles
 * specs over shared chunks, so a module-level singleton is ONE object for
 * every spec file that lands in the same worker — and which files share a
 * worker depends on the host's core count and on how many spec files exist.
 * That is why adding an unrelated spec file could turn a green suite red:
 * the new file reshuffled the sharding and stood some spec next to a
 * singleton an earlier file had left dirty. Every file here was proved to
 * cross a spec-file boundary with a two-file probe (write in one, read in
 * the next) before it was added to the list.
 *
 * Each spec file cleaning up after ITSELF cannot fix this, and was what the
 * suite relied on: it is unenforceable (nothing fails when a new spec
 * forgets), it does not survive a test that throws before its own
 * `afterEach`, and it does not cover a write at import time — so the cost of
 * forgetting lands on a different file, usually the one whose author is
 * least placed to understand it. Resetting BEFORE each test instead of after
 * covers all three: whoever is about to run gets a clean stream whether or
 * not the file before it was tidy.
 *
 * Deliberately NOT here: state that is per-registry already
 * (`PokemonSpriteManager.refCounts` is scoped to a game's texture registry,
 * the world-text Transformer to the game's render-node manager). The fix for a
 * singleton that can be scoped is to scope it; this file is for the ones
 * that are genuinely global — one page has one localStorage, one event bus,
 * one gameplay RNG stream — where per-test is the only "per" available.
 */
let putAway = false;
if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', event => (putAway ||= event.persisted));
    window.addEventListener('pageshow', event => (putAway &&= !event.persisted));
}

beforeEach(() => {
    // A page a spec put away (`pagehide` with `persisted` true) and never
    // brought back. Dexie closes its one BroadcastChannel on the first and
    // opens it again only on the second, so every database a later file in
    // the worker created failed to open: `InvalidStateError`, "BroadcastChannel
    // is closed", seen as FOLD_FAILED in a spec that never left the page
    // (2026-12-24).
    if (putAway) {
        const back = new Event('pageshow');
        Object.defineProperty(back, 'persisted', { value: true });
        window.dispatchEvent(back);
    }

    // The gameplay RNG (doc 10 §2): 26 spec files install a stream on it,
    // and an uninstalled one is `Math.random`. A stream left behind does not
    // just make the next file deterministic — it hands it a stream already
    // some unknowable number of draws in, which is how "passes here, fails
    // on the runner" happens to a spec that never mentions the RNG.
    resetGameplayRng();

    // One player choice for the whole page. A settings spec must not hand
    // its explicit choice to the next file's scenes or UI.
    setReducedMotionOverride(undefined);

    // One bus for the whole app, and 40 spec files put listeners on it.
    // A listener left behind runs inside the NEXT file's emit, closed over
    // a fixture that no longer exists.
    EventBus.removeAllListeners();

    // Enabled-ness, the byte source and the recorded scopes are all process
    // state; `sprite-load-meter.spec.ts` forces the meter on with a fixture
    // byte source, which every later file in its worker would otherwise
    // inherit.
    spriteLoadMeter.reset();

    // The gate evaluator says "unknown kind" once per kind, for the life of
    // the process. Two files assert against that ledger from opposite sides
    // — `offline-gates.spec.ts` proves `{ kind: 'server' }` evaluates false,
    // `gate.spec.ts` proves an unknown kind warns exactly once — so whichever
    // ran second saw a ledger the first had already written. Proved with the
    // committed order probe, not guessed at.
    resetGateWarnings();

    // jsdom gives the worker ONE Storage. Services read it when they are
    // constructed (input bindings, UI scale, audio, asset base, auth
    // tokens), so a key left behind is the next file's component booting
    // with somebody else's saved preferences.
    if (typeof localStorage !== 'undefined') localStorage.clear();

    // …and ONE location. `devFlag`, `shouldShowTitle`, the asset base and
    // the auth/Twitch callback readers all read the live URL, so a
    // \`?title=0\` or \`?debug\` a spec put there (and did not take off, or
    // took off only at the end of a test that then failed) is the next
    // file's boot. Proved across a file boundary with a two-file order probe
    // (2026-10-16): the next file read the previous file's search string.
    if (typeof window !== 'undefined') window.history.replaceState(null, '', '/');

    // The touch pad is module state that gameplay polls like a real pad: a
    // spec that mounts the touch controls (or presses a virtual button) and
    // stops before unmounting leaves a CONNECTED pad, with buttons held, for
    // the next file's \`activeGamepad()\`. Disabling also zeroes the stick
    // and releases every button. Proved across a file boundary with the
    // order probe (2026-10-13).
    setVirtualPadEnabled(false);

    // The story campaign registry is a map a DLC bundle writes at runtime,
    // so a spec that registers a fixture campaign and does not take it out
    // hands every later file a story with an extra act in it. Put back to
    // exactly the shipped campaigns: cleared (a fixture, or a built-in a
    // spec replaced by id) and re-installed (a spec that cleared the
    // registry to test one campaign alone). Proved across a file boundary
    // with the order probe (2026-10-13).
    clearStoryCampaigns();
    installBuiltInStoryCampaigns();

    // Every \`vi.spyOn\` goes back to the real method. A spy is per-FILE at
    // worst (vitest gives each spec file its own console, which the order
    // probe confirmed), but inside a file it outlives the test that made
    // it: a \`console.error\` silenced in one describe's \`beforeEach\` was
    // still silent in every later describe of that file. Here rather than
    // \`restoreMocks\` in \`vitest.config.ts\` because the order probe's
    // config REPLACES that one, and the probe must run what the suite runs.
    // The cost is that a spy made in \`beforeAll\` (or a describe body) is
    // gone by the first test: make it in \`beforeEach\`. None exists today.
    // \`vi.fn()\` mocks and \`vi.mock\` modules are untouched (vitest 4).
    vi.restoreAllMocks();
});

/**
 * A lazy load a test starts ends inside that test.
 *
 * Not state to put back but work to wait for: the test API's chunk, which
 * the real `TEST_API_LOADER` fetches whenever something calls
 * `DebugToolsService.installTestApi()` in a dev build (`AppComponent`'s
 * constructor does). Left in flight, it ran on into the next spec files, and
 * the module fetch it had pending when vitest ended a file was rejected with
 * `EnvironmentTeardownError` and stayed cached on the module mid-evaluation,
 * so every later file in that worker importing `test-api.service` collected
 * 0 tests (pointer-bump gate, run 43561426986, 2026-11-14;
 * `background-chunk-loads.ts` has the mechanism). RxDB's dev-mode plugin,
 * which a real `DatabaseService` loads the same way, is waited for here too. Waiting here, last of every
 * test's `afterEach` hooks, makes the fetch impossible to strand. A spec that
 * does not mean to load the test API provides `TEST_API_LOADER` instead
 * (`app.component.spec.ts`), and pays nothing. `afterAll` covers a load a
 * `beforeAll` or a describe body started.
 * `worker-state-is-per-test.spec.ts` fails if this file stops being loaded.
 */
afterEach(() => settleBackgroundChunkLoads().then(() => undefined));
afterAll(() => settleBackgroundChunkLoads().then(() => undefined));
