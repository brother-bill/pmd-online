import { beforeEach } from 'vitest';
import { EventBus } from '../app/shared/events/event-bus';
import { resetGameplayRng } from '../app/shared/lib/dungeon/rng';
import { spriteLoadMeter } from '../app/shared/lib/dungeon/dungeon-player/sprite-load-meter';
import { resetGateWarnings } from '../app/shared/lib/progression/gate';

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
beforeEach(() => {
    // The gameplay RNG (doc 10 §2): 26 spec files install a stream on it,
    // and an uninstalled one is `Math.random`. A stream left behind does not
    // just make the next file deterministic — it hands it a stream already
    // some unknowable number of draws in, which is how "passes here, fails
    // on the runner" happens to a spec that never mentions the RNG.
    resetGameplayRng();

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
});
