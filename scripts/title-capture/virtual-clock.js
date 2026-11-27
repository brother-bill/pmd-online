/**
 * A page-side clock the capture can stop and step — injected with
 * `context.addInitScript`, so it is in place before the app's first line.
 *
 * WHY: this box renders WebGL in software (SwiftShader). At 1920×1080 the
 * game runs ~39 fps and a CDP screencast delivers ~10, so anything recorded
 * in real time is a slideshow — and it gets worse whenever another job
 * shares the CPU. So the film is not recorded, it is RENDERED: freeze the
 * page's clock, advance it exactly 1/30 s, let the game draw that frame,
 * screenshot it, repeat. Every frame of the film is a frame the game
 * actually drew at the right moment of game time, however long it took.
 *
 * What is virtualised while frozen: `requestAnimationFrame` (Phaser's loop
 * and Angular's scheduler), `setTimeout` / `setInterval` (cutscene waits,
 * typewriter text), `performance.now()` and `Date.now()` — the last one is
 * not optional: Phaser 3.60+'s TweenManager keeps its own wall clock off
 * `Date.now()`, so without it every tween on film ran at however fast the
 * screenshots happened to be. What is NOT virtualised is anything the network
 * or IndexedDB resolves — those land in real time, which in a frozen page
 * just means "by the next frame".
 *
 * While running (the default) every call goes straight to the native one,
 * so booting, loading and menu clicks cost what they always cost. Thawing
 * snaps both clocks forward to real time rather than carrying the lag: a
 * forward jump reads as one long frame (which Phaser clamps), where a clock
 * that stayed minutes behind would stamp stale times on everything a peer
 * or a signalling relay sees afterwards.
 */
(() => {
    if (window.__tcClock) return;
    const native = {
        raf: window.requestAnimationFrame.bind(window),
        caf: window.cancelAnimationFrame.bind(window),
        setTimeout: window.setTimeout.bind(window),
        clearTimeout: window.clearTimeout.bind(window),
        now: performance.now.bind(performance),
        dateNow: Date.now.bind(Date),
    };

    let frozen = false;
    /** performance.now() while frozen; native while running. */
    let vnow = 0;
    /** Date.now() − performance.now() at the moment of freezing. */
    let epoch = 0;
    /**
     * How far ahead of the browser's clocks the page's run, once a
     * `freeze(at)` has jumped it forward and it has been thawed since. 0
     * unless `at` was used, so the title capture never sees it.
     */
    let offset = 0;
    const realNow = () => native.now() + offset;
    const now = () => (frozen ? vnow : realNow());

    let nextId = 1;
    /** id → { fn, args, due, every, handle } */
    const timers = new Map();
    /** id → { cb, handle } */
    const frames = new Map();

    const armTimer = (id, t) => {
        t.handle = native.setTimeout(() => fireTimer(id), Math.max(0, t.due - now()));
    };
    const fireTimer = id => {
        const t = timers.get(id);
        if (!t) return;
        if (t.every === null) timers.delete(id);
        else t.due += Math.max(1, t.every);
        if (t.every !== null && !frozen) armTimer(id, t);
        else t.handle = null;
        try {
            t.fn(...t.args);
        } catch (e) {
            setTimeout(() => {
                throw e;
            });
        }
    };

    window.setTimeout = (fn, ms = 0, ...args) => {
        if (typeof fn !== 'function') return native.setTimeout(fn, ms, ...args);
        const id = nextId++;
        const t = { fn, args, due: now() + Math.max(0, Number(ms) || 0), every: null, handle: null };
        timers.set(id, t);
        if (!frozen) armTimer(id, t);
        return id;
    };
    window.setInterval = (fn, ms = 0, ...args) => {
        const id = nextId++;
        const every = Math.max(1, Number(ms) || 0);
        const t = { fn, args, due: now() + every, every, handle: null };
        timers.set(id, t);
        if (!frozen) armTimer(id, t);
        return id;
    };
    window.clearTimeout = window.clearInterval = id => {
        const t = timers.get(id);
        if (!t) return native.clearTimeout(id);
        if (t.handle !== null) native.clearTimeout(t.handle);
        timers.delete(id);
    };

    window.requestAnimationFrame = cb => {
        const id = nextId++;
        const f = { cb, handle: null };
        frames.set(id, f);
        if (!frozen) f.handle = native.raf(() => runFrame(id));
        return id;
    };
    window.cancelAnimationFrame = id => {
        const f = frames.get(id);
        if (!f) return;
        if (f.handle !== null) native.caf(f.handle);
        frames.delete(id);
    };
    const runFrame = id => {
        const f = frames.get(id);
        if (!f) return;
        frames.delete(id);
        try {
            f.cb(now());
        } catch (e) {
            setTimeout(() => {
                throw e;
            });
        }
    };

    performance.now = now;
    Date.now = () => (frozen ? Math.floor(epoch + vnow) : native.dateNow() + offset);

    window.__tcClock = {
        isFrozen: () => frozen,
        now,
        /**
         * Stop the clock where it is; everything pending waits for `advance`.
         *
         * `at` (ms of `performance.now()`) freezes it at that instant instead
         * — a jump FORWARD, so it must be later than now. The Phaser parity
         * capture (removed 2026-11-14) used it because a scene's update gets the raw frame
         * timestamp, and anything drawn off `sin(time)` (the Stadium's
         * spotlights) is only the same picture twice if that absolute number
         * is. Timers that fall due inside the jump run on the first advance.
         */
        freeze(at) {
            if (frozen) return;
            const current = realNow();
            if (at !== undefined && at < current) {
                throw new Error(`freeze(${at}) is in the past (now ${Math.round(current)})`);
            }
            vnow = at ?? current;
            epoch = native.dateNow() + offset - current;
            frozen = true;
            for (const t of timers.values()) {
                if (t.handle !== null) native.clearTimeout(t.handle);
                t.handle = null;
            }
            for (const f of frames.values()) {
                if (f.handle !== null) native.caf(f.handle);
                f.handle = null;
            }
        },
        /** Hand time back to the browser (both clocks jump forward to real). */
        thaw() {
            if (!frozen) return;
            // Never backwards: a clock frozen at a jumped-forward instant
            // keeps its lead instead of snapping back to the browser's.
            offset = Math.max(offset, vnow - native.now());
            frozen = false;
            for (const [id, t] of timers) armTimer(id, t);
            for (const [id, f] of frames) f.handle = native.raf(() => runFrame(id));
        },
        /**
         * Move frozen time on by `ms`: every timer that falls due runs in
         * order, then every animation frame requested BEFORE this call runs
         * once with the new timestamp — one displayed frame.
         */
        advance(ms) {
            if (!frozen) throw new Error('advance() on a running clock');
            const target = vnow + ms;
            for (let guard = 0; guard < 10_000; guard++) {
                let soonest = null;
                for (const [id, t] of timers) {
                    if (t.due <= target && (soonest === null || t.due < timers.get(soonest).due)) {
                        soonest = id;
                    }
                }
                if (soonest === null) break;
                vnow = Math.max(vnow, timers.get(soonest).due);
                fireTimer(soonest);
            }
            vnow = target;
            for (const id of [...frames.keys()]) runFrame(id);
            // What those frames asked for "at once" (a zero-delay timer) lands
            // in this same displayed frame, as it does in a running browser.
            // Angular's change detection is such a timer: left for the next
            // advance, a signal set every frame reached the DOM every SECOND
            // frame, and the Stadium's arrows moved at 15 a second on film.
            for (let guard = 0; guard < 1000; guard++) {
                let due = null;
                for (const [id, t] of timers) {
                    if (t.due <= target && (due === null || t.due < timers.get(due).due)) due = id;
                }
                if (due === null) break;
                fireTimer(due);
            }
            return frames.size;
        },
    };
})();
