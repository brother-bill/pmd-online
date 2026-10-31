import { Injectable, InjectionToken, computed, effect, inject, signal, untracked } from '@angular/core';
import type Phaser from 'phaser';
import {
    COLOSSEUM_3D,
    COLOSSEUM_RENDERER_STORAGE_KEY,
    type Colosseum3dRenderer,
} from '../../../shared/config/colosseum-3d.config';
import { threeViewAvailable } from '../../../shared/lib/three/three-view-capability';
import type { ArenaLayout, Stand } from '../../scenes/colosseum/colosseum-layout';
import type { CrowdCheerWave } from '../../scenes/colosseum/colosseum-crowd';
import type { CrowdPlan } from '../../scenes/colosseum/colosseum-crowd-plan';
import { FullViewHost } from '../full-view/full-view-host';

/**
 * What the Colosseum scene hands the 3D view while it is up: the Phaser
 * scene itself (the view MIRRORS its display list every frame: fighters,
 * rings, move VFX, damage numbers, props, hosts) and the arena layout the
 * 3D bowl is built from. The scene keeps running everything; the 3D view
 * only draws, so the bout, its timing and its outcome are the 2D ones.
 */
export interface Colosseum3dSource {
    readonly scene: Phaser.Scene;
    layout(): ArenaLayout | null;
    /**
     * A fighter as the presenter shows it, or null: its shown HP (the
     * annotated turn's, `colosseum-shown.ts`, so a bar drops on the hit that
     * landed) and `bar`, whether the 2D bar is up now (hurt, standing, the
     * bout not over). The 3D bars draw exactly those.
     */
    fighter(id: string): { side: 'red' | 'blue'; hp: number; maxHp: number; alive: boolean; bar: boolean } | null;
    /** The tile the pilot's aim outlines in 2D (arena tiles), or null. */
    aim(): { x: number; y: number } | null;
    /**
     * A stand's cheer now (when it started, from where, how big), or null at
     * rest: each 3D body works out its own hops from it, as the 2D ones do.
     */
    cheer(stand: Stand): CrowdCheerWave | null;
    /**
     * Who sits where in the stands, in which coat, and how each moves (the
     * 2D crowd's plan), for the pit `layout()` holds: null until the stands
     * are seated for it.
     */
    crowd(): CrowdPlan | null;
    /**
     * The bout is paused: the 2D scene's sprites stand on their frames (the
     * mirror reads them as they are), and the view's own clock (the crowd's
     * bob, the torches' flicker, the marks' pulse) stops with them.
     */
    paused?(): boolean;
}

/**
 * The gate as the toggle reads it: the switch, then the device (WebGL2, a
 * real context, not save-data). A factory so a spec can say "this device
 * can" without a WebGL stub in jsdom.
 */
export const COLOSSEUM_3D_AVAILABLE = new InjectionToken<() => boolean>('COLOSSEUM_3D_AVAILABLE', {
    providedIn: 'root',
    factory: () => () => threeViewAvailable(COLOSSEUM_3D.enabled),
});

/**
 * The Colosseum's 2D/3D toggle (prototype, 2026-10-27): which picture of the
 * arena this device shows, and the one way to put the 3D view up or down.
 *
 * - A player who never chose gets 3D (owner 2026-10-29: "Should make 3d
 *   view the default."), where the device can draw it; anywhere else the
 *   arena stays 2D.
 * - The choice is remembered on this device (localStorage), presentation
 *   only: it never enters the save or the receipt. A stored 2D wins over
 *   the default.
 * - The 3D view is in place, under the HUD, while the scene is up, the
 *   device can draw it and the choice is 3D (`phaser-game.component.html`
 *   mounts its host while `isOpen()`).
 * - A lost WebGL context drops back to 2D for the rest of the visit and
 *   stores nothing (a backgrounded tab is not a choice); the toggle brings
 *   it back.
 * - Switching mid-bout changes nothing about the bout: the scene and its
 *   presenter keep playing in Phaser (headless while 3D draws), and the 3D
 *   view reads them.
 */
@Injectable({ providedIn: 'root' })
export class Colosseum3dViewService extends FullViewHost {
    private readonly available = inject(COLOSSEUM_3D_AVAILABLE);
    private readonly _source = signal<Colosseum3dSource | null>(null);
    private readonly _choice = signal<Colosseum3dRenderer>(readChoice());
    private readonly _capable = signal(false);
    private readonly lost = signal(false);

    /** The scene the view mirrors, or null outside the arena. */
    readonly source = this._source.asReadonly();
    /** The stored choice (3D until the player first presses the toggle). */
    readonly choice = this._choice.asReadonly();
    /** Whether this device may show the 3D view at all (asked once per arena visit). */
    readonly capable = this._capable.asReadonly();
    /** What is on screen: 3D only while it is actually up. */
    readonly showing = computed<Colosseum3dRenderer>(() => (this.isOpen() ? '3d' : '2d'));
    /** The lost-context note is up. */
    readonly interrupted = signal(false);

    constructor() {
        super();
        effect(() => {
            const show = this._source() !== null && this._capable() && this._choice() === '3d' && !this.lost();
            untracked(() => {
                if (show && !this.isOpen()) void this.open();
                else if (!show && this.isOpen()) void this.close();
            });
        });
    }

    /** The scene reports itself (after its arena is built); the returned function reports it gone. */
    attachScene(source: Colosseum3dSource): () => void {
        let capable = false;
        try {
            capable = this.available();
        } catch {
            capable = false;
        }
        this._capable.set(capable);
        this.lost.set(false);
        this.interrupted.set(false);
        this._source.set(source);
        return () => {
            if (this._source() !== source) return;
            this._source.set(null);
            void this.close();
        };
    }

    /** The toggle (its button, J, the pad's L3): the other view than the one on screen, stored. */
    toggle(): void {
        if (!this._source() || !this._capable()) return;
        this.setChoice(this.showing() === '3d' ? '2d' : '3d');
    }

    setChoice(renderer: Colosseum3dRenderer): void {
        this.lost.set(false);
        this.interrupted.set(false);
        this._choice.set(renderer);
        try {
            localStorage.setItem(COLOSSEUM_RENDERER_STORAGE_KEY, renderer);
        } catch {
            /* Storage blocked: the choice lasts for this session. */
        }
    }

    /**
     * Forget the choice: the default again, and nothing stored, as on a
     * device that never pressed the toggle. The e2e reset chooses 2D for
     * every test, and a fresh-device test clears it with this.
     */
    clearChoice(): void {
        this.lost.set(false);
        this.interrupted.set(false);
        this._choice.set(DEFAULT_RENDERER);
        try {
            localStorage.removeItem(COLOSSEUM_RENDERER_STORAGE_KEY);
        } catch {
            /* Storage blocked: the default still applies to this session. */
        }
    }

    /** The device lost the context (or the chunk failed): 2D for this visit, nothing stored. */
    contextLost(): void {
        this.lost.set(true);
        this.interrupted.set(true);
        void this.close();
    }

    dismissInterruption(): void {
        this.interrupted.set(false);
    }
}

/** The view a player who never pressed the toggle gets (owner 2026-10-29). */
const DEFAULT_RENDERER: Colosseum3dRenderer = '3d';

function readChoice(): Colosseum3dRenderer {
    try {
        const stored = localStorage.getItem(COLOSSEUM_RENDERER_STORAGE_KEY);
        return stored === '2d' || stored === '3d' ? stored : DEFAULT_RENDERER;
    } catch {
        return DEFAULT_RENDERER;
    }
}
