/**
 * The page-side half of "the same frame twice" — injected with
 * `context.addInitScript` BEFORE `title-capture/virtual-clock.js`, so the
 * virtual clock captures the fixed `Date` below as its native one.
 *
 * `window.__parityConfig` (`{ seed, epoch }`) is set by an init script of
 * its own just ahead of this one (capture.mjs).
 *
 * - **`Math.random` is seeded** (mulberry32). Phaser's own `Math.Between`,
 *   particle emitters, NPC wander timers and anything else that reaches for
 *   the browser's generator draw the same stream on every run. The GAMEPLAY
 *   RNG (`shared/lib/dungeon/rng.ts`) is seeded separately, by the run seed.
 * - **The wall clock starts at a fixed instant.** The square's light, the
 *   lake's sky, the daily board and every "today" in the HUD are read off
 *   `Date`, so a frame taken at 09:00 and one at 21:00 are two different
 *   pictures for reasons that have nothing to do with the renderer. `Date`
 *   runs forward from `epoch` at the page's own pace (`performance.now()`,
 *   which the virtual clock then freezes and steps).
 *
 * What this does NOT pin is anything the NETWORK or IndexedDB decides the
 * timing of — a sprite atlas that lands one frame later starts its idle
 * loop one frame later. That residue is measured, not assumed away: see
 * `noise` in the reference manifest.
 */
(() => {
    if (window.__parityDeterminism) return;
    const cfg = window.__parityConfig ?? { seed: 1, epoch: Date.UTC(2026, 8, 25, 12, 0, 0) };

    let state = cfg.seed >>> 0;
    Math.random = () => {
        state = (state + 0x6d2b79f5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };

    const NativeDate = Date;
    const start = performance.now();
    class FixedDate extends NativeDate {
        constructor(...args) {
            // FixedDate.now, not a closure: the virtual clock replaces
            // `Date.now` on THIS class, and a no-argument `new Date()` has to
            // agree with it while the clock is frozen.
            super(...(args.length === 0 ? [FixedDate.now()] : args));
        }
        static now() {
            return Math.floor(cfg.epoch + (performance.now() - start));
        }
    }
    window.Date = FixedDate;
    window.__parityDeterminism = { seed: cfg.seed, epoch: cfg.epoch };
})();
