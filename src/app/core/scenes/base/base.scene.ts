import Phaser, { Scene } from 'phaser';
import { Subject } from 'rxjs';
import { SceneLoadCancelled, SceneLoadVisit } from './scene-load-visit';
import { inject, isDevMode } from '@angular/core';
import { SceneService } from '../../services/scene/scene.service';
import { InjectableService } from '../../services/injectable/injectable.service';
import { Scenes } from '../../../shared/enums/scenes';
import { LoggerService } from '../../services/logger/logger.service';
import { COLLIDER_MARKERS } from './collider-markers';
import { CrashReportService } from '../../services/crash-report/crash-report.service';
import { SceneLoadingService } from '../../services/scene/scene-loading.service';
import { SceneCatalog } from '../scene-catalog';
import type { SceneClass } from '../scene-catalog';
import { BALANCE } from '../../../shared/config/balance.config';
import { loadingTitleFor, OWN_ENTRANCE } from '../../../shared/config/loading-titles';
import { EventBus } from '../../../shared/events';
import { claimCanvasTouches } from '../../../shared/lib/input/virtual-pad';
import { scheduleFrontDoorRelease } from '../../boot/front-door-textures';
import { capQueuedFileTimeouts } from '../../boot/boot-file-retry';
import { sceneIsLive } from '../../../shared/lib/rendering/district-texture-budget';
import { cutsceneRunFor, isCutsceneCancelled } from '../../../shared/lib/cutscene-stage/cutscene-run';
import type { EventMap } from '../../../shared/events';
import { isCodeDownloadFailure } from '../../../shared/lib/util/code-download-failure';
import {
    formatSpriteLoadReport,
    spriteLoadMeter,
} from '../../../shared/lib/sprites/sprite-load-meter';

/** The scene's per-frame events: Phaser's `Scenes.Events.PRE_UPDATE`, `UPDATE`, `POST_UPDATE`. */
export type SceneFrameEvent = 'preupdate' | 'update' | 'postupdate';
/** A frame listener: Phaser passes the game time and the frame's delta, in ms. */
export type SceneFrameListener = (time: number, delta: number) => void;

/** What `applyPhysicsDebug` reads of an Arcade world (`Phaser.Physics.Arcade.World`). */
interface PhysicsDebugWorld {
    drawDebug: boolean;
    debugGraphic?: { clear(): void } | null;
    createDebugGraphic(): unknown;
}

export class BaseScene extends Scene {
    protected readonly destroy$ = new Subject<void>();
    protected readonly sceneService = inject(SceneService);
    protected readonly injectableService = inject(InjectableService);
    protected readonly logger = inject(LoggerService);
    /** Where a caught failure goes: `.catch(this.crashReports.reportRejection('<where>'))`. */
    protected readonly crashReports = inject(CrashReportService);
    /** Optional: a scene built on a bare injector (a spec's) has no root to find it in. */
    private readonly colliderMarkers = inject(COLLIDER_MARKERS, { optional: true });
    /**
     * The loading curtain every handoff puts down and every arrival lifts
     * (doc 66). Optional only for the specs that build a scene on a bare
     * `Injector.create`, which has no root scope; the game always has one.
     */
    protected readonly sceneLoading = inject(SceneLoadingService, { optional: true });
    /** Scene key → class, for every handoff (`transitionTo`). */
    private readonly sceneCatalog = inject(SceneCatalog);
    /**
     * This scene lifts the curtain itself rather than when `onCreate`
     * settles: the dungeon, whose create resolves before its first floor is
     * staged, and which reveals each floor behind its own title card.
     */
    protected readonly liftsOwnCurtain: boolean = false;

    /** EventBus subscriptions this scene made via onBus (auto-cleaned). */
    private busSubscriptions: {
        event: keyof EventMap;
        fn: (args: EventMap[keyof EventMap]) => void;
    }[] = [];

    /**
     * This visit's frame listeners, made via `onFrame` (removed at shutdown).
     * Lazy: some specs build scenes without running field initialisers.
     */
    private frameListeners?: { event: SceneFrameEvent; fn: SceneFrameListener }[];

    constructor(config: string | Phaser.Types.Scenes.SettingsConfig) {
        super(config);
    }

    /**
     * The sweep-up, and only the sweep-up: whatever a scene's own teardown
     * did not take down goes here. It runs LAST (see `handleShutdown`) —
     * `children.removeAll(true)` destroys the entire display list, so
     * nothing a scene owns is still usable once this has run.
     */
    protected cleanupScene() {
        this.sound.stopAll();
        this.tweens.killAll();
        // No `anims.pauseAll()` here. `this.anims` is the GAME's animation
        // manager, not this scene's: pausing it on the way out froze every
        // animation that existed anywhere at that moment, and since nothing
        // resumes it (and its `paused` latch makes every later call a no-op)
        // it struck once per page load — the first scene shutdown, which is
        // the main menu's. A 0ms transition creates the next scene before the
        // outgoing one shuts down, so the beach cold open's water shimmer,
        // made in its create, was frozen on its first frame for good. This
        // scene's own sprites stop with `children.removeAll(true)` below.
        this.time.removeAllEvents();
        this.children.removeAll(true); // remove game objects
    }

    init(data?: object): void {
        // SceneService publishes at init, before preload/create. A matching
        // key therefore does not yet mean this visit has a usable walker.
        this.debugVisit = (this.debugVisit ?? 0) + 1;
        this.reportDebugLifecycle('init');
        this.trackDebugLifecycle(new Promise<void>((resolve, reject) => {
            this.debugVisitReady = { resolve, reject };
        }), true);
        this.logger.info('INIT', data);
        this.sceneService.setCurrentScene(this);
        this.sceneLoading?.markStarted(this.scene.key);
        this.events.on(Phaser.Scenes.Events.SHUTDOWN, this.handleShutdown, this);
        this.events.on(Phaser.Scenes.Events.DESTROY, this.handleDestroy, this);
        this.releaseHandoffStill?.();
        const still = (): void => this.stillObjectsForHandoff();
        this.events.on(Phaser.Scenes.Events.TRANSITION_OUT, still);
        this.releaseHandoffStill = () => {
            this.events.off(Phaser.Scenes.Events.TRANSITION_OUT, still);
            this.releaseHandoffStill = undefined;
        };
        this.watchLoaderForCurtain();
        // A new visit: nothing is left from the last one's handoff, and the
        // player's input waits for this one to be ready (`acceptsInput`).
        this.leavingFor = undefined;
        this.holdInputUntilReady();
        this.awaitingArrival = true;
        const curtain = this.sceneLoading?.curtain();
        this.arrivalVisit = curtain && curtain.target === this.scene?.key ? curtain.visit : undefined;
        try { this.onInit(data); }
        catch (error) {
            this.debugVisitReady?.reject(error);
            this.debugVisitReady = undefined;
            throw error;
        }
    }

    preload(): void {
        this.logger.info('PRELOAD');
        try { this.onPreload(); }
        catch (error) {
            this.debugVisitReady?.reject(error);
            this.debugVisitReady = undefined;
            throw error;
        }
        // Phaser waits for every queued file before `create`, and gives each
        // one no request bound (`timeout: 0`). So a CDN request that hung
        // held the scene in LOADING with no end, and a later start of the
        // same scene is a no-op while it is there (`SceneManager.start`
        // returns at once for a scene between START and CREATING). The
        // beach cold open's painting is one such file since #1496. A file
        // that times out is a load error: the scene's own fallback draws.
        const queued = (this.load as Partial<Phaser.Loader.LoaderPlugin> | undefined)?.list;
        if (queued) capQueuedFileTimeouts(queued, BALANCE.sceneLoading.fileTimeoutMs);
    }

    /** Await chains belonging to this scene instance, including an outgoing visit. */
    private debugCreation?: Promise<void>;
    private debugVisit = 0;

    get debugLifecycleVisit(): number { return this.debugVisit ?? 0; }

    /** Observed only during debug reset; never changes task ownership. */
    private reportDebugLifecycle(event: string, visit = this.debugLifecycleVisit): void {
        this.events?.emit?.('debug-lifecycle', { event, visit });
    }

    private debugVisitReady?: { resolve(): void; reject(error: unknown): void };
    private debugLifecycleWork?: Map<Promise<unknown>, { label: string; visit: number }>;
    private debugLifecycleFailure?: unknown;

    protected trackDebugLifecycle<T>(work: Promise<T>, readiness = false, label = readiness ? 'pre-create' : 'scene work'): Promise<T> {
        const visit = this.debugLifecycleVisit;
        const pending = (this.debugLifecycleWork ??= new Map());
        const tracked = work.then(
            value => { pending.delete(tracked); this.reportDebugLifecycle(`resolved: ${label}`, visit); return value; },
            error => {
                pending.delete(tracked);
                // A story stopped by its scene shutting down ended as meant
                // (`cutscene-run.ts`); a reset that shut it down is not failed by it.
                if (isCutsceneCancelled(error)) this.reportDebugLifecycle(`cancelled: ${label}`, visit);
                else {
                    this.debugLifecycleFailure = error;
                    this.reportDebugLifecycle(`rejected: ${label}`, visit);
                }
                // Keep the existing rejection path for production callers.
                throw error;
            },
        );
        // Delete the captured task, never another visit's task.
        pending.set(tracked, { label, visit });
        this.reportDebugLifecycle(`tracked: ${label}`, visit);
        // Readiness may fail before a debug caller starts awaiting it.
        // Retain the failure for settlement without an orphan rejection.
        if (readiness) void tracked.catch(() => {});
        return tracked;
    }

    get debugLifecyclePending(): boolean {
        return (this.debugLifecycleWork?.size ?? 0) > 0;
    }

    /** Test diagnostics retain cancelled visits rather than hiding their work. */
    get debugLifecycleTasks(): readonly string[] {
        return [...(this.debugLifecycleWork?.values() ?? [])].map(task => task.label);
    }

    get debugLifecycleTaskOwners(): readonly { label: string; visit: number }[] {
        return [...(this.debugLifecycleWork?.values() ?? [])].map(task => ({ ...task }));
    }

    async settleDebugLifecycle(): Promise<void> {
        // Every piece settled, then the failure recorded, if any: a story the
        // rebuild cancelled rejects too, and is not one (`trackDebugLifecycle`).
        while (this.debugLifecycleWork?.size) await Promise.allSettled(this.debugLifecycleWork.keys());
        if (this.debugLifecycleFailure !== undefined) throw this.debugLifecycleFailure;
    }

    /**
     * Arcade physics' body outlines: built in a dev build (the game config's
     * `debug: isDevMode()`), DRAWN only while Dev tools → Maps → Collider
     * markers is on (owner 2026-11-14: opening the tools turns no overlay
     * on). Read at each scene entry, like the district markers.
     *
     * Any other build (the e2e build, production behind `?dev` and an admin)
     * has no graphic to draw on, and Arcade's `postUpdate` clears it every
     * frame `drawDebug` is set: the switch threw there and stopped the game
     * loop on the main menu. So the world makes one first; each scene entry
     * has a new world, so this runs once per visit.
     */
    private applyPhysicsDebug(): void {
        const world = (this as { physics?: { world?: PhysicsDebugWorld } }).physics?.world;
        if (!world) return;
        const on = this.colliderMarkers?.() ?? false;
        if (on && !world.debugGraphic) world.createDebugGraphic();
        world.drawDebug = on;
        if (!on) world.debugGraphic?.clear();
    }

    create(data?: object): void {
        this.logger.info('CREATE');
        this.reportDebugLifecycle('create');
        // One sprite-load scope per scene ENTRY (sprite-load-meter): the
        // question the meter answers is "what does walking into the hub
        // cost", which is a per-entry question, so re-entering opens a new
        // one rather than adding to the old.
        spriteLoadMeter.beginScope(this.scene.key);
        this.applyPhysicsDebug();
        this.sceneLoading?.markCreated(this.scene.key, () => this.cameraShut());
        const ready = this.debugVisitReady;
        this.debugVisitReady = undefined;
        let creation: void | Promise<void>;
        try { creation = this.onCreate(data); }
        catch (error) {
            ready?.reject(error);
            this.debugLifecycleFailure = error;
            throw error;
        }
        this.debugCreation = this.trackDebugLifecycle(Promise.resolve(creation).then(
            () => {
                ready?.resolve();
                this.releaseFrontDoorArt();
                this.releaseInputHold();
                if (!this.liftsOwnCurtain) {
                    this.awaitingArrival = false;
                    void this.liftCurtain();
                }
            },
            error => {
                // A stopped visit has no arrival to publish, but its owner must
                // settle before reset. Real creation failures still reject.
                this.awaitingArrival = false;
                if (error instanceof SceneLoadCancelled) { ready?.resolve(); return; }
                ready?.reject(error);
                // Never a dead screen: the curtain offers Retry at once.
                this.sceneLoading?.fail(this.scene.key);
                throw error;
            },
        ), false, 'create');
    }

    /**
     * Should the player be looking at this scene's own picture right now? Asked
     * by the watch for a town that stays black (`black-picture-watch.ts`); a
     * scene that can be dark on purpose at any time answers no, as this does.
     */
    pictureDue(): boolean {
        return false;
    }

    /** Show the picture again, whatever left the camera shut. The fade-in takes over a fade-out still waited on. */
    reopenPicture(): void {
        const camera = this.cameras.main;
        camera.setVisible(true).setAlpha(1);
        camera.fadeIn(BALANCE.sceneLoading.fadeInMs, 0, 0, 0);
    }

    /** This scene's camera draws nothing: a town map holds it at alpha 0 until it is staged. */
    private cameraShut(): boolean {
        return this.cameras?.main?.alpha === 0;
    }

    /** Takes this visit's TRANSITION_OUT listener off (`stillObjectsForHandoff`). */
    private releaseHandoffStill?: () => void;

    override update(time: number, delta: number): void {
        this.onUpdate(time, delta);
    }

    /**
     * Phaser has started the handoff out of this scene: its game objects
     * stop stepping for the frame it has left (Sentry PMD-ONLINE-J, "Cannot
     * read properties of null (reading 'key')").
     *
     * A 0 ms transition starts the next scene first and stops this one on
     * its next step, and that step still runs the update list
     * (`UpdateList.sceneUpdate`: every sprite's `preUpdate`, whose
     * `AnimationState.update` sets the next frame). The next scene's entry
     * sweeps every sprite sheet but its own (`unloadAllExcept`), and a swept
     * atlas's frames have no texture, so an animation stepping onto one threw
     * in `setFrame` reading `frame.texture.key`. The Colosseum stopped its own
     * sprites for this; every scene has the same last frame. So the list's
     * listener comes off here, where the scene starts leaving, rather than at
     * shutdown (one step too late), and `UpdateList.start` puts it back when
     * the scene next starts. The transition's own step is the ScenePlugin's
     * listener and keeps running.
     */
    private stillObjectsForHandoff(): void {
        this.releaseHandoffStill?.();
        const updateList = this.sys?.updateList;
        if (updateList) this.events.off(Phaser.Scenes.Events.UPDATE, updateList.sceneUpdate, updateList);
        // Phaser's own `transitionOut` does this too (no `allowInput`), and
        // the hold already did (`holdHandOff`); said here as well so the
        // rule stands on its own: a scene that is leaving hears no pointer.
        this.setPointerInput(false);
    }

    /**
     * Turn this scene's pointer input on or off (`InputPlugin.enabled`).
     * Off, Phaser hands it no `pointermove` or `pointerdown` at all, so no
     * listener of the scene reads a sprite under the pointer. `InputPlugin.
     * start` turns it back on at the scene's next start.
     */
    private setPointerInput(enabled: boolean): void {
        const input = this.sys ? this.input as Partial<Phaser.Input.InputPlugin> | undefined : undefined;
        if (input && typeof input.enabled === 'boolean') input.enabled = enabled;
    }

    /**
     * Past the front door, its art goes (`front-door-textures.ts`): on
     * ENTRY, once this visit is built, never while the title or menu is
     * still live or drawing it. Logged in dev builds.
     */
    private releaseFrontDoorArt(): void {
        const visit = this.debugLifecycleVisit;
        scheduleFrontDoorRelease(this, () => visit === this.debugLifecycleVisit && sceneIsLive(this), {
            log: isDevMode() ? line => console.info(line) : undefined,
        });
    }

    /**
     * Shutdown this Scene and send a shutdown event to all of its systems.
     * A Scene that has been shutdown will not run its update loop or render, but it does
     * not destroy any of its plugins or references. It is put into hibernation for later use.
     * If you don't ever plan to use this Scene again, then it should be destroyed instead
     * to free-up resources.
     *
     * Depending on the transition, the next scene will init before the current scene is actually shut down. ANNOYING!
     *
     **/
    private handleShutdown(): void {
        this.logger.info('SHUTDOWN');
        this.reportDebugLifecycle('shutdown');
        // A visit stopped during preload will never receive CREATE.
        this.debugVisitReady?.resolve();
        this.debugVisitReady = undefined;
        // The scene's full sprite bill, stated once, where the visit ends.
        // Closing the scope BEFORE onShutdown so the eviction sweep the
        // dungeon and hub run there is not counted as part of the entry.
        const spriteLoad = spriteLoadMeter.closeScope();
        if (spriteLoad) console.info(`[Sprites] ${formatSpriteLoadReport(spriteLoad)}`);
        // The scene's OWN teardown first, while the objects it is tearing
        // down still exist; `cleanupScene()` after it, as the sweep-up.
        // The other way round, every onShutdown ran against a display list
        // Phaser had already destroyed — and `Sprite.preDestroy()` is
        // literally `this.anims.destroy(); this.anims = undefined`, so a
        // teardown that stops an animation threw, and the throw skipped the
        // REST of that teardown. Leaving a decorated house did exactly that
        // (2026-09-20): the ambience's `anims.stop()` threw, four lines of
        // teardown below it never ran, and the orphaned Angular effect
        // outlived the scene to flush against dead physics on the next visit.
        for (const release of this.canvasTouchHolds?.splice(0) ?? []) release();
        this.unwatchLoader?.();
        this.unwatchLoader = undefined;
        // Left before arriving (by anything, a bare `scene.start` included):
        // its curtain must not outlive it. A restart under `restartVisit`
        // has already put down the curtain the next visit will lift.
        if (this.awaitingArrival && !this.restartingVisit && this.arrivalVisit !== undefined) {
            this.sceneLoading?.abandonVisit(this.arrivalVisit);
        }
        this.restartingVisit = false;
        this.awaitingArrival = false;
        // This visit's frame listeners go before anything else of the
        // teardown can throw. A scene is created ONCE and every later visit
        // re-runs `onCreate` on the same emitter (transitions keep it with
        // `remove: false`, and Phaser's own shutdown takes off only its
        // transition events), so a listener left here ran once per visit
        // ever made, every frame (audit PMD-03).
        for (const { event, fn } of this.frameListeners?.splice(0) ?? []) this.events.off(event, fn);
        this.onShutdown();
        this.cleanupScene();
        // Hand-maintained cleanup lists drift as listeners get added (the
        // dungeon once leaked an ENTITY_DAMAGED listener per visit —
        // stacking damage numbers). onBus subscriptions clean themselves.
        // Remove ONLY this scene's handlers: during a transition the incoming
        // scene inits before this shutdown runs, so a global
        // removeAllListeners(event) would strip its listeners too.
        for (const { event, fn } of this.busSubscriptions) EventBus.off(event, fn);
        this.busSubscriptions = [];
        this.events.off(Phaser.Scenes.Events.SHUTDOWN, this.handleShutdown, this);
        this.events.off(Phaser.Scenes.Events.DESTROY, this.handleDestroy, this);
        this.releaseHandoffStill?.();
    }

    /**
     * Destroy this Scene and send a destroy event all of its systems.
     * A destroyed Scene cannot be restarted.
     * You should not call this directly, instead use `SceneManager.remove`.
     *
     **/
    private handleDestroy(): void {
        this.logger.info('DESTROY');
        this.reportDebugLifecycle('destroy');
        this.debugVisitReady?.resolve();
        this.debugVisitReady = undefined;
        // Same order as handleShutdown, for the same reason: the scene's own
        // teardown while its objects are alive, the sweep-up last.
        this.destroy$.next();
        this.onDestroy();
        this.cleanupScene();
        this.destroy$.complete();
        this.frameListeners = undefined;
        this.events.removeAllListeners();
    }

    /** EventBus.on with automatic shutdown cleanup — ALWAYS use this
     *  instead of EventBus.on inside a scene. */
    protected onBus<K extends keyof EventMap>(event: K, fn: (args: EventMap[K]) => void): void {
        this.busSubscriptions.push({ event, fn: fn as (args: EventMap[keyof EventMap]) => void });
        EventBus.on(event, fn);
    }

    /**
     * `this.events.on('update' | 'postupdate' | 'preupdate', fn)` for THIS
     * visit: removed at shutdown, so a scene entered again does not run it
     * twice. ALWAYS use this instead of a raw frame listener inside a scene
     * (`pmd/no-raw-frame-listener`). The returned function takes it off
     * early, for a poll that ends before the visit does; calling it after
     * shutdown, or twice, does nothing.
     */
    protected onFrame(event: SceneFrameEvent, fn: SceneFrameListener): () => void {
        const entry = { event, fn };
        (this.frameListeners ??= []).push(entry);
        this.events.on(event, fn);
        return () => {
            const index = this.frameListeners?.indexOf(entry) ?? -1;
            if (index < 0) return;
            this.frameListeners!.splice(index, 1);
            this.events.off(event, fn);
        };
    }

    /**
     * The one scene-handoff idiom: ensure the target scene exists, then
     * transition with the app's standard config (instant, keep this scene
     * registered so it can be returned to). `data` reaches the target's
     * onInit/onCreate (Phaser transition data) — e.g. `{ from: 'plot' }`
     * so the hub can pick the matching spawn point.
     *
     * The target is named by KEY and its class comes from the scene catalog
     * (`SceneCatalog`, filled by the app shell), so a scene never imports
     * the scene it leaves for.
     */
    transitionTo(key: Scenes, data?: object): Promise<void> {
        const visit = new SceneLoadVisit(this);
        const release = this.holdHandOff();
        const transition = async () => {
            try {
                visit.check();
                const resolved = this.sceneCatalog.resolve(key);
                const SceneClass = resolved instanceof Promise ? await visit.wait(resolved) : resolved;
                visit.check();
                await this.handOff(visit, key, SceneClass, data);
            } catch (error) {
                if (!(error instanceof SceneLoadCancelled)) throw error;
            } finally { visit.close(); release(); }
        };
        return this.trackDebugLifecycle(transition(), false, 'transition');
    }

    /** Handoffs this scene has started and not yet handed to Phaser (`handingOff`). */
    private pendingHandOffs = 0;

    /**
     * Count one handoff in flight until the returned release is called (once).
     *
     * Pointer input stops with the first hold (R73). From here the next
     * scene may already be building, and its entry sweeps every sprite sheet
     * but its own (`PokemonLoaderService.unloadAllExcept`): a leaving scene
     * that still read its sprites under the pointer threw on a swept frame
     * ("Cannot read properties of null (reading 'sourceSize')" in
     * `getBounds`, from the square's click cursor). A handoff that never
     * reached Phaser (cancelled, refused, a chunk that failed) gives the
     * scene its pointer back on release; one that did is Phaser's to finish.
     */
    private holdHandOff(): () => void {
        this.pendingHandOffs = (this.pendingHandOffs ?? 0) + 1;
        this.setPointerInput(false);
        let held = true;
        return () => {
            if (!held) return;
            held = false;
            this.pendingHandOffs--;
            if (!this.handingOff && !this.inputHeld && this.sys?.isActive?.()) this.setPointerInput(true);
        };
    }

    /**
     * Is this scene on its way out? From the moment `transitionTo` (or
     * `transitionToLazy`) is called, through the chunk and registration
     * waits, until Phaser's transition has stopped it.
     *
     * A restart in that window is never wanted, and Phaser does not survive
     * one: restarting the OUTGOING scene runs `ScenePlugin.pluginStart`,
     * which drops the pending transition (`_target = null`) without
     * finishing it, and the target's `settings.isTransition` is then never
     * cleared. The outgoing scene comes back up as the current one, and
     * every later transition into the target is refused in silence. Nightly
     * run 44364007468 (attempt 3): the map browser's beach preview began,
     * which dropped the camp preview's ground, and the plot's yard watcher
     * restarted the plot under the handoff; `currentScene()` read PlotScene
     * for the next 60 s.
     */
    protected get handingOff(): boolean {
        if ((this.pendingHandOffs ?? 0) > 0) return true;
        // Handed to Phaser: this scene stops at the top of the next step.
        if (this.leavingFor !== undefined) return true;
        const sys = this.sys as Partial<Phaser.Scenes.Systems> | undefined;
        // Transitioning, and not because something is transitioning INTO this
        // scene: Phaser's own transition OUT is pending.
        return !!sys?.isTransitioning?.() && !sys.settings?.isTransition;
    }

    /**
     * Make sure the scene for `key` is registered with Phaser, loading its
     * class from the catalog if this is its first use. Resolves to the key,
     * for a caller that has its own checks to run before `transitionToKey`.
     */
    protected async ensureScene(key: Scenes): Promise<string> {
        return this.addInjectableSceneIfNotExists(key, await this.sceneCatalog.resolve(key));
    }

    /**
     * `ensureScene(Scenes.Plot)` for a route straight into the camp, with the
     * square registered first. The camp's road home and a party follow lead
     * to the square, and a save that skipped the tutorial reaches its camp
     * from the beach or the floor without ever passing through it: its first
     * walk out faded to black and stayed there (owner prod 2026-11-28).
     * Every road now constructs its target (`DistrictScene.departTo`), and
     * this keeps the square there for whatever reads it by key
     * (`returnToDebugHub`, a refused handoff's diagnosis).
     */
    protected async ensureCampScene(): Promise<string> {
        await this.ensureScene(Scenes.HubWorld);
        return this.ensureScene(Scenes.Plot);
    }

    /** Register `SceneClass` under `key` if it is new, then transition to it. */
    private async handOff(visit: SceneLoadVisit, key: Scenes, SceneClass: SceneClass, data?: object): Promise<void> {
        const target = await visit.wait(this.addInjectableSceneIfNotExists(key, SceneClass));
        visit.check();
        this.transitionToKey(target, data);
    }

    /**
     * `transitionTo` for a scene whose code is a lazy chunk: the curtain goes
     * down BEFORE the chunk is fetched, since on a slow connection that fetch
     * is the wait (doc 66 §1). A chunk that fails to arrive offers Retry at
     * once: this scene is still the live one, because the handoff never
     * happened. Retry reloads the page when the chunk did not download (the
     * browser answers a second import of it from memory, with no request,
     * however good the connection is by then), and starts the handoff again
     * from here for anything else.
     *
     * A chunk still on its way when the card goes (its time limit, or another
     * handoff) ends this one there: the scene has its input back with the
     * card gone, not whenever the browser gives the request up.
     *
     * `retry`: what the card's Try again does, for a caller with work of its
     * own around the handoff (`HubWorldScene.changeScene`).
     */
    transitionToLazy(
        key: Scenes,
        data?: object,
        retry: () => Promise<void> = () => this.transitionToLazy(key, data),
    ): Promise<void> {
        const title = loadingTitleFor(key, data);
        const loading = this.sceneLoading;
        const curtain = loading?.begin(key, {
            title,
            holdMs: title ? BALANCE.sceneLoading.placeTitleHoldMs : 0,
            // A door: the room fades out under the curtain (concept A).
            cover: true,
            retry: () => void retry().catch(this.crashReports.reportRejection('scene/lazy-retry')),
            exit: () => this.leaveFromCurtain(),
        });
        const visit = new SceneLoadVisit(this);
        const release = this.holdHandOff();
        const cardGone = (): boolean => !!loading && loading.curtain()?.visit !== curtain;
        const transition = async () => {
            try {
                // The chunk downloads while the curtain fades on.
                const ready = Promise.all([
                    visit.wait(Promise.resolve().then(() => this.sceneCatalog.resolve(key))).catch((error: unknown) => {
                        // A late answer never stalls a later handoff's card.
                        if (!(error instanceof SceneLoadCancelled) && !cardGone()) loading?.fail(key, isCodeDownloadFailure(error));
                        throw error;
                    }),
                    visit.wait(loading?.covered() ?? Promise.resolve()),
                ]);
                const loaded = await (loading
                    ? Promise.race([ready, loading.whenClear(key).then(() => null)])
                    : ready);
                visit.check();
                // Main menu from the stalled card, the time limit or another
                // handoff took the curtain while the chunk was on its way:
                // this one is off.
                if (!loaded || cardGone()) return;
                await this.handOff(visit, key, loaded[0], data);
            } catch (error) {
                if (!(error instanceof SceneLoadCancelled)) throw error;
            } finally { visit.close(); release(); }
        };
        return this.trackDebugLifecycle(transition(), false, 'transition');
    }

    /**
     * Back to the square from wherever this scene is (`__pmdTestApi.resetGame`).
     *
     * The e2e suite shares ONE page across the tests a worker runs
     * (`e2e/helpers/fixtures.ts`), so the reset between two tests has to
     * undo the last one's travel as well as its save. A dungeon has its own
     * way out (`DungeonScene.leaveDebugRun`, which also stops the run); for
     * a plot, a district or a house interior there is nothing to stop, and
     * the honest reset is the transition the road home would have made.
     *
     * No `from`, deliberately: an arrival spawn is a claim about where the
     * player walked in, and a probe that did not walk anywhere should stand
     * on the map's default spawn rather than at a road mouth. That takes an
     * EMPTY object rather than no data at all, because Phaser's
     * `Systems.start(data)` only replaces `settings.data` when it is given
     * some — with none, the square re-ran `create` on the `{ from }` it was
     * last entered with, and the next test's walker stood at the mouth of
     * whichever road an earlier test walked home by (CI 2026-09-22:
     * `kecleon-brothers` starting at the north road's (506,96)).
     *
     * Already in the square is the same claim: a test that walked to a
     * counter hands the next one a walker at that counter, so it goes back
     * to the spawn a fresh boot stands on (`standOnDebugSpawn`).
     *
     * False when the square is not registered — that is the MAIN MENU, and
     * getting to the hub from there is Play, not a transition.
     */
    returnToDebugHub(): boolean {
        if (this.scene.key === Scenes.HubWorld) {
            this.standOnDebugSpawn();
            return true;
        }
        if (!this.scene.get(Scenes.HubWorld)) return false;
        this.transitionToKey(Scenes.HubWorld, {});
        return true;
    }

    /**
     * Put this scene's walker where a first arrival stands — the in-place
     * half of `returnToDebugHub`. Nothing to do on a scene without one.
     */
    protected standOnDebugSpawn(): void {}

    /**
     * Rebuild this scene from the save (`__pmdTestApi.resetGame`).
     *
     * A scene reads the save ONCE, in `onCreate`: the square builds its
     * walker from the leader and never looks again. So an e2e that shares a
     * page (`e2e/helpers/fixtures.ts`) and changes the leader between tests
     * gets a square drawing the PREVIOUS leader — which is invisible when
     * both are 32px Charmanders and very visible when one of them is
     * Articuno, whose whole point is that its frame is 64 (`large-sprite-
     * reach.spec.ts` failed on exactly that: "the leader never loaded a real
     * frame — expected >= 64, received 32").
     *
     * `restart()` rather than a transition, because the target is this scene:
     * Phaser fires SHUTDOWN (so `handleShutdown` runs the normal teardown)
     * and then `init`/`preload`/`create` again.
     *
     * Resolves after CREATE and the async onCreate work, and the caller must await it. `currentScene()`
     * does NOT change across a restart, so a caller that polled the scene key
     * would be told the square was ready while it was being torn down — which
     * is how a rebuild produced a blank page and `enterDungeon` launching a
     * run into a scene that no longer had a `launchRun` to call. `create()`
     * returning is not the end of the story either (`onCreate` is async and
     * the leader's sheet is a CDN fetch), so the caller still waits for the
     * walker afterwards; this is the part only Phaser can report.
     *
     * Restarted with EMPTY data, for the reason `returnToDebugHub` gives: a
     * bare `restart()` re-runs `create` on the transition data the scene was
     * last entered with, so a square last entered from the south road
     * rebuilt Articuno at (524,656) instead of on the spawn.
     */
    async rebuildDebugScene(): Promise<void> {
        // A story still playing on this visit goes with it: its run ends now
        // (`cutscene-run.ts`), as the restart below would end it, or the
        // settle waits on a line nobody is going to read. The story browser's
        // Restore over the square's Charter waited out its bound, and the
        // scene played on over the save it had just put back.
        cutsceneRunFor(this).cancel();
        await this.settleDebugLifecycle();
        await new Promise<void>(resolve => {
            this.events.once(Phaser.Scenes.Events.CREATE, () => resolve());
            this.scene.restart({});
        });
        await this.debugCreation;
    }

    /**
     * Transition to an already-registered scene key, under the loading
     * curtain: it goes down here, titled from the scene registry, and the
     * target lifts it once its `onCreate` has settled (`liftCurtain`).
     *
     * True when the handoff was queued, false when it was refused
     * (`startAfterStopping`): the player is still in this scene. A refusal
     * is reported, except a second handoff while this scene is already
     * leaving, which is a harmless double press.
     */
    protected transitionToKey(target: string, data?: object): boolean {
        // Never no data. Phaser's `Systems.start(data)` replaces
        // `settings.data` only when it is given some, so a scene entered with
        // none ran its `init` on whatever it was LAST entered with. The square
        // sends an owed save to the beach with no data, and after the map
        // browser had previewed the beach on that page the plea opened as a
        // preview: stage only, no cast, no first line (tutorial-rescue, the
        // operator's --repeat-each=5 run of 2026-11-18). Retry restarts with
        // the same object, for the same reason.
        const handoff = data ?? {};
        this.beginCurtain(target, handoff);
        const manager = this.scene.manager as Phaser.Scenes.SceneManager | undefined;
        clearStaleIncomingTransition(manager?.getScene(target));
        // This scene is stopped FIRST, and only then is the target started
        // (owner 2026-12-06, dec7: "every scene change unloads the previous
        // scene first"). `ScenePlugin.start` queues exactly that pair, and
        // Phaser runs it at the top of its next step, before any scene
        // updates or draws. Phaser's 0 ms `transition`, used until then,
        // started the target first and stopped this scene a step later, so
        // for a frame both were live: the target's entry swept sprite sheets
        // and town art this scene still stepped and drew, and this scene's
        // shutdown freed what the target had already taken (Sentry
        // PMD-ONLINE-J, -M, -N, -31; "frozen in town"). The scene object is
        // kept (a stop is a shutdown, never a destroy) so it can be returned
        // to, as before.
        const started = this.startAfterStopping(target, handoff);
        // Refused: a target already running or mid-way in, or this scene
        // already leaving (the checks Phaser's transition made). A target
        // still building will lift the curtain itself; anything else never
        // would, so the curtain comes back up rather than waiting out its
        // clock.
        if (!started) {
            const live = manager?.getScene(target);
            // Said out loud: a refused handoff leaves the player where they
            // were with nothing on screen to say why, and an e2e that waits
            // on `currentScene()` sees only a timeout.
            const refusal = describeRefusedTransition(this, target, live);
            this.logger.warn('TRANSITION REFUSED', refusal);
            // Only an earlier handoff leaves `leavingFor` set here. Read
            // defensively: a spec's scene may never have run its field
            // initializers.
            if (this.leavingFor === undefined) {
                (this.crashReports as CrashReportService | undefined)?.captureDegradation(
                    TRANSITION_REFUSED_REPORT.where,
                    TRANSITION_REFUSED_REPORT.message,
                    Object.fromEntries(Object.entries(refusal).map(([tag, value]) => [tag, String(value)])),
                );
            }
            if (!(live instanceof BaseScene && live.awaitingArrival)) this.sceneLoading?.abandon(target);
        }
        return started;
    }

    /**
     * Restart THIS scene under the curtain (a room rebuilt for a new layout,
     * a plot re-entered for a moved house): the in-place counterpart of
     * `transitionToKey`. Use it instead of a bare `scene.restart`.
     *
     * Refused (false) while the scene is handing off (`handingOff`): it is
     * leaving, and a restart then would break Phaser's transition.
     */
    protected restartVisit(data?: object): boolean {
        if (this.handingOff) {
            this.logger.warn('RESTART DROPPED: the scene is handing off', this.scene?.key);
            return false;
        }
        // A plain curtain: the room is the one the player is already in.
        this.beginCurtain(this.scene.key, data, null);
        this.restartingVisit = true;
        this.scene.restart(data);
        return true;
    }


    /**
     * Put the curtain down for `target` (not for a scene that makes its own
     * entrance, `OWN_ENTRANCE`).
     */
    private beginCurtain(target: string, data?: object, title = loadingTitleFor(target, data)): void {
        if (OWN_ENTRANCE.has(target)) return;
        const manager = this.game?.scene;
        this.sceneLoading?.begin(target, {
            title,
            holdMs: title ? BALANCE.sceneLoading.placeTitleHoldMs : 0,
            // Retry starts the scene that was asked for again, with the same
            // data, the way a fresh walk through the door would. Not the
            // dungeon: its create starts a run, and a second start is not a
            // retry. Its way out is the main menu, where Play resumes the run.
            // `null`, not just none: its door is lazy (`transitionToLazy`),
            // and the Retry that door's curtain offered while the chunk was
            // on its way (fetch it again) is taken back here, at the handoff.
            retry: target === Scenes.Dungeon
                ? null
                : manager ? () => manager.getScene(target)?.scene.restart(data) : undefined,
            exit: target !== Scenes.MainMenu ? () => this.leaveFromCurtain() : undefined,
        });
    }

    /**
     * The curtain's way out: whichever scene is live (the stuck target once
     * it has begun, or this one if it never did) goes to the main menu, the
     * same recovery the tutorial-skip failure uses.
     */
    private leaveFromCurtain(): void {
        const live = this.sceneService.getCurrentScene();
        const owner = live instanceof BaseScene ? live : this;
        if (owner.scene.manager.getScene(Scenes.MainMenu)) owner.transitionToKey(Scenes.MainMenu);
    }

    /** This scene is ready: lift the curtain (a no-op when none is down for it). */
    protected liftCurtain(show?: () => void): Promise<boolean> {
        // A scene that lifts its curtain before its `onCreate` settles (the
        // Colosseum, ready to play while a resumed bout runs on) is ready
        // for the player here.
        this.releaseInputHold();
        return this.sceneLoading?.arrive(this.scene.key, show) ?? Promise.resolve(false);
    }

    /**
     * The scene this one has been handed to (`transitionToKey`), from the
     * handoff until Phaser stops this scene at its next step. Cleared by
     * the next visit's `init`.
     */
    private leavingFor?: string;

    /**
     * Hand this scene over to `target`: this one is stopped (shut down,
     * kept) and then `target` started with `data`, both at the top of
     * Phaser's next step, and `target` is drawn above it. False, with
     * nothing queued, when the handoff is not one to make: no such target,
     * the target running or already on its way in, the target being this
     * scene, or this scene already leaving. The checks Phaser's own
     * `transition` made, plus a handoff of ours already queued, which a
     * queued stop does not show Phaser.
     */
    private startAfterStopping(target: string, data: object): boolean {
        const manager = this.scene.manager as Phaser.Scenes.SceneManager | undefined;
        const live = manager?.getScene(target);
        const sys = live?.sys as Partial<Phaser.Scenes.Systems> | undefined;
        if (!live || !sys || live === this || this.leavingFor !== undefined) return false;
        if (sys.isActive?.() || sys.isTransitioning?.() || this.sys?.isTransitioning?.()) return false;
        this.leavingFor = target;
        // Said to this scene's own listeners the moment it starts leaving,
        // as Phaser's transition did: its objects stop stepping and its
        // pointer goes (`stillObjectsForHandoff`), and a scene with leaving
        // work of its own (the Colosseum's arena) does it.
        this.events.emit(Phaser.Scenes.Events.TRANSITION_OUT, live, 0);
        manager?.moveAbove(this.scene.key, target);
        this.scene.start(target, data);
        return true;
    }

    /** From `init` until this visit is ready (`releaseInputHold`): see `acceptsInput`. */
    private inputHeld?: boolean;

    /**
     * Does this scene take the player's input right now? False from its
     * `init` until it is ready (its `onCreate` settled, or it lifted its
     * own curtain), and from the moment it starts handing off (owner
     * 2026-12-06, dec7: "ignore input until the new one is ready").
     *
     * The pointer is switched off for that span here. What reads held key
     * or stick STATE asks this (`sceneAcceptsInput`; the outdoor walker,
     * its walk-up prompt), because a keyboard plugin switched off keeps a
     * key that was let go meanwhile down for good. A walk started under the
     * loading curtain had the walker moving through a map still staging its
     * colliders, exits and keepers, which is how the town froze for players
     * who moved before it finished loading.
     */
    get acceptsInput(): boolean {
        return !this.inputHeld && !this.handingOff;
    }

    private holdInputUntilReady(): void {
        this.inputHeld = true;
        this.setPointerInput(false);
    }

    private releaseInputHold(): void {
        if (!this.inputHeld) return;
        this.inputHeld = false;
        if (!this.handingOff) this.setPointerInput(true);
    }

    private unwatchLoader?: () => void;
    /** Between `init` and the end of this visit's `onCreate` (or, for a scene that lifts its own curtain, its shutdown). */
    private awaitingArrival = false;
    /** The curtain visit this scene was started under, if any. */
    private arrivalVisit?: number;
    /** `restartVisit` is restarting this scene: its shutdown keeps the new curtain. */
    private restartingVisit = false;

    /**
     * Feed this visit's loader traffic to the curtain's progress line. Every
     * batch a visit starts counts (a map, then its sprites), so the line
     * moves forward across them instead of restarting at each `load.start`.
     * The event names are Phaser's public `Loader.Events` values, written out
     * because a spec's Phaser stub does not carry them.
     */
    private watchLoaderForCurtain(): void {
        const load = this.load as Phaser.Loader.LoaderPlugin | undefined;
        const loading = this.sceneLoading;
        if (!load?.on || !loading) return;
        const key = this.scene.key;
        const queued = () => loading.reportFiles(key, { queued: 1 });
        const loaded = () => loading.reportFiles(key, { loaded: 1 });
        load.on('addfile', queued);
        load.on('load', loaded);
        load.on('loaderror', loaded);
        this.unwatchLoader = () => {
            load.off('addfile', queued);
            load.off('load', loaded);
            load.off('loaderror', loaded);
        };
    }

    private addInjectableSceneIfNotExists<T extends Phaser.Scene>(
        key: Scenes,
        SceneClass: new (...args: any[]) => T,
        ...args: any[]
    ): Promise<string> {
        let targetScene = this.scene.get(key);
        if (!targetScene) {
            // Create the scene instance.
            targetScene = this.injectableService.createInjectableClass(SceneClass, args);
            this.scene.add(key, targetScene);

            // Return a promise that resolves on the next update tick
            return this.waitForSceneRegistration(key);
        } else {
            // Scene already exists. If needed, you could check if it's already created.
            // For simplicity, assume it's ready:
            return Promise.resolve(key);
        }
    }

    private async waitForSceneRegistration(key: string): Promise<string> {
        const visit = new SceneLoadVisit(this);
        let timer: Phaser.Time.TimerEvent | undefined;
        try {
            visit.check();
            await visit.wait(new Promise<void>(resolve => {
                timer = this.time.delayedCall(0, resolve);
            }));
            visit.check();
            return key;
        } finally {
            timer?.remove(false);
            visit.close();
        }
    }

    /** Lazy: some specs build scenes without running field initialisers. */
    private canvasTouchHolds?: (() => void)[];

    /**
     * This scene takes its own taps on the canvas (tap to start, a cell
     * editor, a swipe), so the touch deck's floating stick must not claim
     * them; held while `owns()` says so and the scene runs, released at
     * shutdown. See `claimCanvasTouches` in virtual-pad.ts.
     */
    protected holdCanvasTouches(owns: () => boolean = () => true): void {
        (this.canvasTouchHolds ??= []).push(claimCanvasTouches(() => !!this.sys?.isActive() && owns()));
    }

    // Protected methods for child scenes - updated to match parent signatures
    protected onInit(_data?: object): void {}
    protected onPreload(): void {}
    protected onCreate(_data?: object): void | Promise<void> {}
    protected onUpdate(_time: number, _delta: number): void {}
    protected onShutdown(): void {}
    protected onDestroy(): void {}
}

/**
 * Clear a target's incoming-transition flag that nothing will ever clear.
 *
 * Phaser sets `settings.isTransition` on the target when a transition
 * starts, and only the OUTGOING scene's `transitionComplete` clears it. If
 * the outgoing scene was restarted first, its pending transition was
 * dropped (`ScenePlugin.pluginStart`), and the flag stays true for good:
 * `checkValidTransition` then refuses every transition into the target,
 * and `SceneManager.stop` will not stop it. A flag is stale when the scene
 * it names as `transitionFrom` is no longer transitioning (or is gone).
 */
export function clearStaleIncomingTransition(target: Phaser.Scene | null | undefined): boolean {
    const settings = target?.sys?.settings;
    if (!settings?.isTransition) return false;
    const from = settings.transitionFrom as Phaser.Scene | null | undefined;
    if (from?.sys?.isTransitioning?.()) return false;
    settings.isTransition = false;
    settings.transitionFrom = null;
    return true;
}

/** The report a refused handoff sends. The message is fixed so refusals group; the scenes are tags. */
const TRANSITION_REFUSED_REPORT = { where: 'scene/transition-refused', message: 'Scene transition refused' } as const;

/** What a refused handoff was refused on, for the log and the report's tags. */
function describeRefusedTransition(from: Phaser.Scene, key: string, target: Phaser.Scene | null | undefined) {
    const sys = target?.sys;
    return {
        from: from.scene?.key,
        to: key,
        targetExists: !!target,
        targetStatus: sys?.settings?.status,
        targetActive: sys?.isActive?.(),
        targetIncoming: sys?.settings?.isTransition,
        sourceTransitioning: from.sys?.isTransitioning?.(),
    };
}
