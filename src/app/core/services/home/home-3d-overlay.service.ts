import { Injectable, computed, inject, signal } from '@angular/core';

import { BALANCE } from '../../../shared/config/balance.config';
import type { HomeStyleId } from '../../../shared/config/home-style.config';
import type { YardGroundCut } from '../../../shared/lib/home/yard-ground';
import { FullViewHost } from '../full-view/full-view-host';
import { HomeRendererPreferenceService } from './home-renderer-preference.service';

/** A resident as the 3D view draws one: who, which coat, and the cell they stand on. */
export interface Home3dResident {
    readonly species: string;
    readonly shiny: boolean;
    readonly x: number;
    readonly y: number;
}

/**
 * The yard as the 3D view draws it (owner playtest 2026-10-07): outdoors, on
 * the camp's own ground. CDN-relative paths, so the view needs no Phaser:
 *
 *  - `ground`: the camp painting (`feature/district/<camp>.png`) and the cut
 *    of it under the yard and its margin (`yard-ground.ts`) — the picture
 *    the 2D yard pane draws. Null: generic grass.
 *  - `house`: the structure standing on its door, as the plot stands it — its
 *    `objects/` sheet, display size in px, and the door point in the yard's
 *    own px. Null: no art yet, and no structure drawn.
 */
export interface Home3dYardFacts {
    readonly ground: { readonly image: string; readonly cut: YardGroundCut } | null;
    readonly house: {
        readonly sheet: string;
        readonly w: number;
        readonly h: number;
        readonly door: { readonly x: number; readonly y: number };
    } | null;
}

/**
 * What only the room SCENE knows about the room on screen: the structure's
 * interior style (the skin a room without swatches draws), what the yard
 * stands on, and where the residents are standing right now. The room itself
 * is the editor's (`HomeEditorStore.room()`).
 */
export interface Home3dSceneFacts {
    readonly style: HomeStyleId;
    /** Null while visiting (the yard pane is never shown) or without a yard. */
    readonly yard?: Home3dYardFacts | null;
    readonly residents: readonly Home3dResident[];
}

/**
 * The home's 3D view (ticket #1583, step 2): whether it is up, and the one
 * way to put it up or take it down — the same `FullViewHost` as the pond's
 * lake, mounted by `phaser-game.component.html` while
 * `isOpen()`. Its view parks Phaser's loop while it draws and wakes it on
 * the way out, so `close()` resolves with the room scene running again.
 *
 * It also carries the feature switch: `BALANCE.home3dEnabled`, or a page
 * the e2e suite has turned it on for (`__pmdTestApi.home3dOverlay.enable`).
 * Off, no toggle exists anywhere.
 */
@Injectable({ providedIn: 'root' })
export class Home3dOverlayService extends FullViewHost {
    private readonly preference = inject(HomeRendererPreferenceService);
    private readonly forced = signal(false);
    private source: (() => Home3dSceneFacts) | null = null;

    /** The switch: the balance flag, or a test page that forced it on. */
    readonly enabled = computed(() => BALANCE.home3dEnabled || this.forced());

    /**
     * The toggle, both ways — the editor's "3D view" and the 3D chrome's
     * "2D view" each call one of these, so the remembered choice and the
     * surface on screen cannot disagree. The caller has already checked the
     * switch and the device.
     */
    show3d(): Promise<void> {
        this.preference.setRenderer('3d');
        return this.open();
    }

    /** Back to the 2D room; resolves once the 3D view has gone and Phaser is awake. */
    show2d(): Promise<void> {
        this.preference.setRenderer('2d');
        return this.close();
    }

    /** Test hook only (`__pmdTestApi`). Never set from game code. */
    setForced(on: boolean): void {
        this.forced.set(on);
    }

    /**
     * The room scene reports what it is drawing while a room is open; the
     * returned function reports it gone. Read when the view opens, so the
     * picture is the room as it stood when the player switched.
     */
    attachScene(source: () => Home3dSceneFacts): () => void {
        this.source = source;
        return () => {
            if (this.source === source) this.source = null;
        };
    }

    /** The scene's facts, or null with no room scene up (the view draws the style default, nobody home). */
    sceneFacts(): Home3dSceneFacts | null {
        return this.source?.() ?? null;
    }
}
