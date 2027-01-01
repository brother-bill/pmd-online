import { computed, inject, Injectable, InjectionToken, signal } from '@angular/core';
import { BALANCE } from '../../../shared/config/balance.config';
import { prefersReducedMotion } from '../../../shared/lib/motion/reduced-motion';
import { CONNECTION_HEALTH } from './connection-health';
import type { RegionIconId } from '../../../shared/components/region-icon/region-icon.types';

/** A line of the title card: an i18n key, or text a registry already named (a dungeon). */
export type LoadingText = { key: string; params?: Record<string, unknown> } | { text: string };

/** What the curtain says while it is down: the place, and a second line when there is one (B3F). */
export interface LoadingTitle {
    place: LoadingText;
    detail?: LoadingText;
    /** The region icon over the card (doc 69 R4): a dungeon's region, or a region map's. */
    regionId?: RegionIconId;
}

export interface LoadingCurtain {
    /** Bumped by every `begin` and `retry`; a late answer for an older visit is ignored. */
    visit: number;
    /** The scene key being loaded. */
    target: string;
    title: LoadingTitle | null;
    /** The curtain is fading off a ready scene. */
    revealing: boolean;
    fadeMs: number;
    /**
     * How long the curtain takes to fade ON over the scene being left; 0 when
     * it is black at once (the scene being left is already gone or dark).
     */
    coverMs: number;
    /** Past `BALANCE.sceneLoading.indicatorAfterMs`: show the progress line. */
    indicator: boolean;
    /** Past `slowAfterMs`: say the connection is slow. */
    slow: boolean;
    /**
     * The scene failed to build, or Phaser's loop stopped: offer the way
     * out. (The time limit lifts the curtain instead, unless the opener
     * asked it to stall, `BeginLoading.onExpire`, or there is no picture
     * under it yet.)
     */
    stalled: boolean;
    /** 0..1 when the scene's loader can say, null when it cannot. */
    progress: number | null;
    /** Retry is on offer (the opener said how to start the scene again). */
    canRetry: boolean;
    /** The way out is on offer (back to the main menu). */
    canExit: boolean;
    /** What the way out's button says; null for the default (`story.loading.exit`, "Main menu"). */
    exitLabel: LoadingText | null;
    /**
     * Phaser's game loop has stopped (`loopStopped`): nothing behind the
     * card can arrive, retry or leave, so the card offers Reload instead.
     */
    canReload: boolean;
}

/** The line under the title, once there is one (`story.loading.status.*`). */
export type LoadingStatus = 'loading' | 'slow' | 'offline' | 'stalled' | 'stopped';

/** What the time limit does to a curtain over a scene that has begun `create` (`BeginLoading.onExpire`). */
export type LoadingExpiry = 'reveal' | 'stall';

/**
 * The target of the card put up over a scene that was already on screen when
 * Phaser's loop stopped (`showStopped`). No scene's key, so no scene's
 * arrival lifts it.
 */
export const STOPPED_LOOP_CARD = 'game-loop-stopped';

/** How the card's Reload leaves the page; specs pass their own. */
export const SCENE_LOADING_RELOAD = new InjectionToken<() => void>('SCENE_LOADING_RELOAD', {
    providedIn: 'root',
    factory: () => () => window.location.reload(),
});

export interface BeginLoading {
    title?: LoadingTitle | null;
    /**
     * Start the target again from scratch. Without one, a stall offers only
     * the way out. `null` takes back a Retry the curtain already holds for
     * this target: the dungeon's handoff does it, because the lazy door's
     * Retry (fetch the chunk again) stops being safe once the dungeon is
     * starting a run.
     */
    retry?: (() => void) | null;
    /** Give up on the target and go somewhere that works (the main menu). */
    exit?: () => void;
    /**
     * What the way out's button says, when `exit` goes somewhere other than
     * the main menu (a dungeon run given up goes back to town). Kept across
     * a same-target `begin`, like `exit`.
     */
    exitLabel?: LoadingText;
    /**
     * What the time limit does once the target has begun `create`.
     * `'reveal'` (the default) lifts the curtain off the live scene, the
     * revert of #1172. `'stall'` stalls the card instead, for a scene that
     * keeps its own picture dark until it is ready (the dungeon's camera
     * stays at alpha 0 until its floor is built), where lifting onto a hung
     * build is a black screen for good. A stall needs a way out to offer:
     * with neither Retry nor the way out, the limit still lifts the card.
     * Kept across a same-target `begin` unless given again.
     */
    onExpire?: LoadingExpiry;
    /** The least time the title stays up (a dungeon floor's card); loading counts toward it. */
    holdMs?: number;
    /**
     * Fade the curtain on over the scene being left, which is still drawing
     * (a door): the handoff waits for `covered()`. Without it the curtain is
     * black at once, for a scene that has already faded itself out (a road).
     */
    cover?: boolean;
}

/**
 * The loading curtain (doc 66): one black card over the game, put down at
 * every scene handoff and lifted when the scene that was asked for says it is
 * ready. The view is `SceneLoadingCurtainComponent`; this is the state, so a
 * scene, the HUD and a spec all read the same thing.
 *
 * - **Never a dead screen.** Past `indicatorAfterMs` the card grows a progress
 *   line, past `slowAfterMs` (or with the connection already reported slow
 *   or offline) it says why, and at `timeLimitMs` it comes up whatever
 *   happened, the way the boot's caps move on (or stalls, for an opener
 *   that asked, `onExpire`, and over a scene with no picture yet). A build that throws offers Try again and the
 *   way out instead, and a Phaser loop that stopped offers Reload.
 * - **Never in the way.** The curtain takes no pointer input (only its stall
 *   buttons do), so a scene that is ready under it is never blocked.
 * - **One visit at a time.** Every `begin` bumps `visit`; an `arrive`, a
 *   progress report or a reveal for an older visit does nothing, so a scene
 *   left half-built cannot lift the curtain over the next one.
 *
 * Who calls it: `BaseScene.transitionTo` / `transitionToKey` / `restartVisit`
 * begin, `BaseScene.create` arrives once `onCreate` settles, and the dungeon,
 * which builds floors inside one scene, begins and reveals each floor itself.
 */
@Injectable({ providedIn: 'root' })
export class SceneLoadingService {
    private readonly health = inject(CONNECTION_HEALTH);
    private readonly reloadPage = inject(SCENE_LOADING_RELOAD);

    private readonly state = signal<LoadingCurtain | null>(null);
    readonly curtain = this.state.asReadonly();

    /** The copy the card shows under the title, once it shows any. */
    readonly status = computed<LoadingStatus | null>(() => {
        const curtain = this.state();
        if (!curtain || curtain.revealing) return null;
        if (curtain.stalled) return curtain.canReload ? 'stopped' : 'stalled';
        const health = this.health();
        if (health === 'offline') return 'offline';
        if (!curtain.indicator) return null;
        return curtain.slow || health === 'slow' ? 'slow' : 'loading';
    });

    /** Every visit this page load, for `__pmdTestApi` and the transition spec. */
    readonly log: { visit: number; target: string; outcome: 'arrived' | 'stalled' | 'cleared' | 'pending' }[] = [];

    private visitCounter = 0;
    private startedAt = 0;
    private holdMs = 0;
    private retryFn?: () => void;
    private exitFn?: () => void;
    private onExpire: LoadingExpiry = 'reveal';
    private readonly loopHalted = signal(false);
    /** Phaser's loop stopped (`loopStopped`) and has not stepped since. */
    readonly stopped = this.loopHalted.asReadonly();
    private timers: ReturnType<typeof setTimeout>[] = [];
    private cancelWait?: () => void;
    private loaded = 0;
    private queued = 0;
    /** The visit whose target scene has begun (`markStarted`): the scene it took over from is stopped. */
    private startedVisit?: number;
    /** The visit whose target scene has begun `create` (`markCreated`). */
    private createdVisit?: number;
    /** Is the created scene's own picture still shut? (`markCreated`) */
    private stillDark?: () => boolean;
    /** `covered()` callers; a reset releases them, so no handoff waits on a curtain that went. */
    private coverWaiters: (() => void)[] = [];
    /** The visit whose cover fade the curtain has drawn to the end (`coverPainted`). */
    private paintedVisit?: number;
    /** `whenCoverPainted()` callers, released by the curtain's report or a reset. */
    private paintWaiters: (() => void)[] = [];

    /**
     * Put the curtain down for `target`. A curtain already down for it keeps
     * its clock and takes the new title (the dungeon names the floor once
     * its run says which).
     */
    begin(target: string, options: BeginLoading = {}): number {
        const current = this.state();
        if (current && current.target === target && !current.revealing && !current.stalled) {
            this.write({
                ...current,
                title: options.title ?? current.title,
                canRetry: options.retry === null ? false : current.canRetry || !!options.retry,
                canExit: current.canExit || !!options.exit,
                exitLabel: options.exitLabel ?? current.exitLabel,
            });
            if (options.retry) this.retryFn = options.retry;
            else if (options.retry === null) this.retryFn = undefined;
            if (options.exit) this.exitFn = options.exit;
            if (options.holdMs !== undefined) this.holdMs = options.holdMs;
            if (options.onExpire) this.onExpire = options.onExpire;
            return current.visit;
        }
        this.reset();
        const visit = ++this.visitCounter;
        this.startedAt = performance.now();
        this.holdMs = options.holdMs ?? 0;
        this.retryFn = options.retry ?? undefined;
        this.exitFn = options.exit;
        this.onExpire = options.onExpire ?? 'reveal';
        this.loaded = 0;
        this.queued = 0;
        const reduced = prefersReducedMotion();
        this.write({
            visit,
            target,
            title: options.title ?? null,
            revealing: false,
            fadeMs: reduced ? BALANCE.sceneLoading.reducedFadeMs : BALANCE.sceneLoading.fadeInMs,
            coverMs: !options.cover ? 0 : reduced ? BALANCE.sceneLoading.reducedFadeMs : BALANCE.sceneLoading.coverMs,
            indicator: false,
            slow: false,
            stalled: false,
            progress: null,
            canRetry: !!options.retry,
            canExit: !!options.exit,
            exitLabel: options.exitLabel ?? null,
            canReload: false,
        });
        this.log.push({ visit, target, outcome: 'pending' });
        // A loop that has already stopped will never build the target:
        // offer Reload at once rather than a card that waits for nothing.
        if (this.loopHalted()) this.stallOnStoppedLoop(visit);
        else this.armTimers(visit);
        return visit;
    }

    /**
     * Resolves once the curtain has finished fading on (at once when it does
     * not fade), or when it is taken away first. A handoff behind a door
     * waits on this, so the room being left fades out under it.
     */
    covered(): Promise<void> {
        const current = this.state();
        const remaining = current ? current.coverMs - (performance.now() - this.startedAt) : 0;
        if (remaining <= 0) return Promise.resolve();
        return new Promise(resolve => {
            const timer = setTimeout(done, remaining);
            const waiters = this.coverWaiters;
            function done(): void {
                clearTimeout(timer);
                const at = waiters.indexOf(done);
                if (at >= 0) waiters.splice(at, 1);
                resolve();
            }
            waiters.push(done);
        });
    }

    /**
     * `covered()`, and then the curtain's own report that its fade reached
     * full black on screen (`coverPainted`), within `graceMs` more. The
     * clock in `covered()` starts at `begin`, but the CSS fade starts when
     * the curtain first renders, a frame or more later on a busy page; a
     * view that goes away at the clock's word shows the 2D picture under a
     * half-faded card for those frames (owner 2026-11-04, the tent door).
     */
    async whenCoverPainted(graceMs = 300): Promise<void> {
        await this.covered();
        const current = this.state();
        if (!current || current.coverMs <= 0 || this.paintedVisit === current.visit) return;
        await new Promise<void>(resolve => {
            const timer = setTimeout(done, graceMs);
            const waiters = this.paintWaiters;
            function done(): void {
                clearTimeout(timer);
                const at = waiters.indexOf(done);
                if (at >= 0) waiters.splice(at, 1);
                resolve();
            }
            waiters.push(done);
        });
    }

    /** The curtain's cover fade for `visit` ended on screen (its `animationend`). */
    coverPainted(visit: number): void {
        if (this.state()?.visit !== visit) return;
        this.paintedVisit = visit;
        for (const release of this.paintWaiters.slice()) release();
    }

    /** A file was queued (`queued`) or finished (`loaded`) for the scene behind the curtain. */
    reportFiles(target: string, change: { queued?: number; loaded?: number }): void {
        const current = this.state();
        if (!current || current.target !== target || current.revealing) return;
        this.queued += change.queued ?? 0;
        this.loaded += change.loaded ?? 0;
        const progress = this.queued > 0 ? Math.min(1, this.loaded / this.queued) : null;
        if (progress !== current.progress) this.write({ ...current, progress });
    }

    /**
     * The scene `target` is ready: lift the curtain. Resolves false when a
     * later visit (or `clear`) took the curtain first. `show` runs at the
     * start of the fade, for whatever the scene held back behind the card.
     */
    async arrive(target: string, show?: () => void): Promise<boolean> {
        const current = this.state();
        if (!current || current.target !== target || current.revealing) return false;
        const visit = current.visit;
        const remaining = this.holdMs - (performance.now() - this.startedAt);
        if (remaining > 0) await this.wait(remaining);
        // A 3D view coming up behind the card (`holdReveal`): lift onto its
        // first frame, never onto the 2D picture it is about to cover.
        const holds = this.revealHolds.filter(hold => hold.visit === visit).map(hold => hold.until);
        this.revealHolds = this.revealHolds.filter(hold => hold.visit !== visit);
        if (holds.length) await Promise.all(holds);
        const held = this.state();
        if (!held || held.visit !== visit) return false;
        this.clearTimers();
        show?.();
        this.write({ ...held, revealing: true, stalled: false });
        await this.wait(held.fadeMs);
        if (this.state()?.visit !== visit) return false;
        this.write(null);
        this.mark(visit, 'arrived');
        return true;
    }

    /**
     * Keep the curtain down over `target` until `until` settles, or `maxMs`
     * has passed, whichever is first: the arrival lifts it only then. The
     * room or camp scene holds it for its 3D view's first frame (doc 58
     * §1.3, owner 2026-11-04: no 2D flash at a door), so the card fades off
     * the picture the player will walk in. A no-op with no curtain down for
     * `target`, or one already lifting. The time limit still lifts it.
     */
    holdReveal(target: string, until: Promise<unknown>, maxMs: number): void {
        const current = this.state();
        if (!current || current.target !== target || current.revealing) return;
        const limited = new Promise<void>(resolve => {
            const timer = setTimeout(resolve, Math.max(0, maxMs));
            void until.then(() => undefined, () => undefined).then(() => {
                clearTimeout(timer);
                resolve();
            });
        });
        this.revealHolds.push({ visit: current.visit, until: limited });
    }

    /**
     * The scene behind the curtain failed to build: stop waiting and offer
     * Retry now. `codeMissing`: its code did not download, which the browser
     * never asks for again on this page (`isCodeDownloadFailure`), so the
     * Retry on offer reloads the page.
     */
    fail(target: string, codeMissing = false): void {
        const current = this.state();
        if (!current || current.target !== target || current.revealing) return;
        if (codeMissing && this.retryFn) this.retryFn = () => this.reloadPage();
        this.stall(current.visit);
    }

    /** Retry from the card: start the scene again under a fresh clock. */
    retry(): void {
        const current = this.state();
        const retry = this.retryFn;
        if (!current || !retry) return;
        this.begin(current.target, {
            title: current.title,
            retry,
            exit: this.exitFn,
            exitLabel: current.exitLabel ?? undefined,
            holdMs: this.holdMs,
            onExpire: this.onExpire,
        });
        retry();
    }

    /** The way out from the card. The handoff it makes puts its own curtain down. */
    exit(): void {
        const exit = this.exitFn;
        if (!this.state() || !exit) return;
        this.clear();
        exit();
    }

    /**
     * Stall `target`'s card now and offer `retry`, for a scene that is up
     * already and waits where it stands for the answer. The card keeps its
     * title and, unless `exit` is given, the way out it holds, even when the
     * time limit has stalled it before. It stalls again, never lifts, at the
     * limit of every try: the scene has no picture under it yet.
     */
    askRetry(target: string, options: { retry: () => void; exit?: () => void; exitLabel?: LoadingText }): void {
        const current = this.state();
        // `begin` starts a stalled card over from nothing; this is the same one.
        if (current?.target === target && current.stalled && !current.revealing) {
            this.write({ ...current, stalled: false });
        }
        this.begin(target, {
            ...options,
            retry: () => {
                this.markCreated(target);
                options.retry();
            },
            onExpire: 'stall',
        });
        this.markCreated(target);
        this.fail(target);
    }

    /**
     * Take back the Retry this target's curtain holds, stalled or not, and
     * leave the rest of the card as it is: what it would retry is done.
     */
    withdrawRetry(target: string): void {
        const current = this.state();
        if (current?.target !== target) return;
        this.retryFn = undefined;
        if (current.canRetry) this.write({ ...current, canRetry: false });
    }

    /** Reload from the card: the one way out once Phaser's loop has stopped. */
    reload(): void {
        if (!this.state()?.canReload) return;
        this.reloadPage();
    }

    /**
     * Phaser's game loop has stopped stepping (the shell's watchdog,
     * `game-loop-watch.ts`): a throw inside Phaser's frame step ends its
     * requestAnimationFrame chain for good. Nothing behind the card can
     * arrive, and Retry and the way out are scene handoffs that need the
     * loop too, so a curtain down now, or put down later, stalls with
     * Reload. A curtain already lifting is left to finish: its fade is CSS.
     */
    loopStopped(): void {
        this.loopHalted.set(true);
        const current = this.state();
        if (current && !current.revealing) this.stallOnStoppedLoop(current.visit);
    }

    /**
     * Put the stopped card up with no load behind it: the loop stopped over a
     * scene that was already on screen, so there is no curtain to stall and
     * the player has a frozen picture with nothing to press. A curtain that
     * is down says it already. The shell calls it (`stopped-loop-card.ts`),
     * which knows when a dialog is open over the game.
     */
    showStopped(): void {
        if (this.loopHalted() && !this.state()) this.begin(STOPPED_LOOP_CARD, { cover: true });
    }

    /**
     * The loop stepped again after `loopStopped` (it never does after a
     * throw, but a debugger pause, or a browser that held its frames back,
     * looks the same): later curtains load as usual. The card over a live
     * scene (`showStopped`) goes, since the game under it plays again. A
     * load's card already offering Reload keeps it, which is always a safe
     * way out.
     */
    loopResumed(): void {
        this.loopHalted.set(false);
        this.abandon(STOPPED_LOOP_CARD);
    }

    /**
     * The target scene has begun (its `init`): the scene it took over from is
     * stopped, so there is no picture under the card until the target draws
     * one, and the time limit stalls the card rather than taking it away.
     */
    markStarted(target: string): void {
        const current = this.state();
        if (current?.target === target && !current.revealing) this.startedVisit = current.visit;
    }

    /**
     * The target scene has begun `create`: it is live, so the time limit
     * lifts the curtain off it rather than abandoning a handoff that never
     * landed. `dark` is asked at the limit: a scene that still keeps its own
     * camera shut has nothing to show, and the card stalls over it instead
     * (the square waiting on a file that never came was a black picture
     * under a live HUD, with nothing said; in-game reports 2026-12-29).
     */
    markCreated(target: string, dark?: () => boolean): void {
        const current = this.state();
        if (current?.target !== target || current.revealing) return;
        this.createdVisit = current.visit;
        this.stillDark = dark;
    }

    /** The scene a visit was for left before arriving: take that visit's curtain away. */
    abandonVisit(visit: number): void {
        const current = this.state();
        if (current?.visit === visit && !current.revealing) this.clear();
    }

    /** A handoff to `target` never started: take its curtain away, if it is down. */
    abandon(target: string): void {
        const current = this.state();
        if (current?.target === target && !current.revealing) this.clear();
    }

    /** Take the curtain away without a reveal (the scene was left, the page is resetting). */
    clear(): void {
        const current = this.state();
        this.reset();
        if (current) this.mark(current.visit, 'cleared');
    }

    /**
     * Resolves once no curtain is down over `target`: at once when none is,
     * otherwise when it has lifted, been taken away or given way to another
     * scene's. Never later than the time limit, which always lifts it.
     *
     * What a scene opens on arrival waits on this (the square's entry flow:
     * the expedition board, gifts, story), so a dialog never comes up under
     * the loading card, and the player sees the place before being asked
     * anything in it.
     */
    whenClear(target: string): Promise<void> {
        if (!this.downFor(target)) return Promise.resolve();
        return new Promise(resolve => this.clearWaiters.push({ target, resolve }));
    }

    private downFor(target: string): boolean {
        const current = this.state();
        return !!current && current.target === target;
    }

    private clearWaiters: { target: string; resolve: () => void }[] = [];
    /** `holdReveal`'s promises, each for the visit it was taken in. */
    private revealHolds: { visit: number; until: Promise<void> }[] = [];

    private write(next: LoadingCurtain | null): void {
        this.state.set(next);
        if (!this.clearWaiters.length) return;
        const waiting = this.clearWaiters;
        this.clearWaiters = [];
        for (const waiter of waiting) {
            if (this.downFor(waiter.target)) this.clearWaiters.push(waiter);
            else waiter.resolve();
        }
    }

    private reset(): void {
        this.revealHolds = [];
        for (const release of this.coverWaiters.slice()) release();
        for (const release of this.paintWaiters.slice()) release();
        this.clearTimers();
        this.cancelWait?.();
        this.write(null);
    }

    private armTimers(visit: number): void {
        const at = (ms: number, apply: (curtain: LoadingCurtain) => LoadingCurtain) => {
            this.timers.push(setTimeout(() => {
                const current = this.state();
                if (current?.visit === visit && !current.revealing) this.write(apply(current));
            }, ms));
        };
        const limits = BALANCE.sceneLoading;
        at(limits.indicatorAfterMs, curtain => ({ ...curtain, indicator: true }));
        at(limits.slowAfterMs, curtain => ({ ...curtain, slow: true }));
        this.timers.push(setTimeout(() => this.expire(visit), limits.timeLimitMs));
    }

    /**
     * The time limit. By default the curtain comes up here (the revert of
     * #1172: a scene that does long work inside its create, the Colosseum
     * playing a resumed bout, held it down for good). A scene that has begun
     * `create` is live and owns the screen from now on, whatever it is
     * doing; a handoff that never landed leaves the player where they were,
     * and a door's pending handoff sees its visit gone and does not fire.
     *
     * An opener that asked for `onExpire: 'stall'` gets the stalled card
     * over its created scene instead, when it has a way out to offer: its
     * own picture is dark until it is ready, so a lift would show black.
     * So does any scene that says its picture is still shut (`markCreated`),
     * and one that has started and is still fetching its first files
     * (`markStarted`). A late arrival lifts a stalled card all the same.
     */
    private expire(visit: number): void {
        const current = this.state();
        if (current?.visit !== visit || current.revealing) return;
        const nothingToShow = this.createdVisit === visit
            ? this.onExpire === 'stall' || this.stillDark?.() === true
            : this.startedVisit === visit;
        if (nothingToShow && (current.canRetry || current.canExit)) {
            this.stall(visit);
        } else if (this.createdVisit !== visit) {
            this.clear();
        } else {
            this.holdMs = 0;
            void this.arrive(current.target);
        }
    }

    /** Stall `visit` for good with Reload: no timer may lift it onto a loop that draws nothing. */
    private stallOnStoppedLoop(visit: number): void {
        const current = this.state();
        if (current?.visit !== visit || current.revealing) return;
        this.clearTimers();
        this.revealHolds = this.revealHolds.filter(hold => hold.visit !== visit);
        this.write({ ...current, canReload: true });
        this.stall(visit);
    }

    private stall(visit: number): void {
        const current = this.state();
        if (current?.visit !== visit || current.revealing) return;
        // The time limit stays armed: a failed build offers Try again and
        // Main menu, and if the player takes neither the curtain still comes
        // up at the limit (`expire`), or stays stalled under `onExpire:
        // 'stall'`. Every exit clears.
        this.write({ ...current, indicator: true, slow: true, stalled: true });
        this.mark(visit, 'stalled');
    }

    private clearTimers(): void {
        for (const timer of this.timers.splice(0)) clearTimeout(timer);
    }

    private mark(visit: number, outcome: 'arrived' | 'stalled' | 'cleared'): void {
        const entry = this.log.find(row => row.visit === visit);
        if (entry && entry.outcome !== 'arrived') entry.outcome = outcome;
        // Bounded: a long session crosses hundreds of doors.
        if (this.log.length > 200) this.log.splice(0, this.log.length - 200);
    }

    private wait(ms: number): Promise<void> {
        return new Promise(resolve => {
            const finish = () => {
                clearTimeout(timer);
                if (this.cancelWait === finish) this.cancelWait = undefined;
                resolve();
            };
            const timer = setTimeout(finish, ms);
            this.cancelWait = finish;
        });
    }
}
