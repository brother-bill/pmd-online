import type { GroundSurfaceTile } from '../../../shared/lib/home-draw/yard-ground';
import { Injectable, computed, inject, signal, untracked } from '@angular/core';

import { BALANCE } from '../../../shared/config/balance.config';
import type { HomeStyleId } from '../../../shared/config/home/home-style.config';
import type { HouseDef, HouseId } from '../../../shared/config/home/house-registry';
import type { ResolvedHouseVisual } from '../lib/house-visual';
import type { Cell, RoomLayout } from '../../../shared/lib/home-layout/placement';
import type { YardGroundCut } from '../../../shared/lib/home-draw/yard-ground';
import { FullViewHost } from '../../../core/services/full-view/full-view-host';
import { HomeRendererPreferenceService } from './home-renderer-preference.service';
import type {
    WalkActorFrame,
    WalkChatLine,
    WalkDigFrame,
    WalkEffectFrame,
    WalkEmoteFrame,
    WalkKeyedActorFrame,
    WalkLeaderFrame,
    WalkPromptFrame,
    WalkShadeFrame,
} from './walk-frame';

export type { WalkActorFrame, WalkChatLine, WalkKeyedActorFrame, WalkLeaderFrame, WalkPromptFrame } from './walk-frame';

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
 *    own px. Null: no art yet, and no structure drawn. `visual` is its
 *    authored sheet pair as the plot resolved it (`house-visual.ts`), when it
 *    has one.
 *
 * A LOCAL rendering contract: none of this is saved or sent. And it is
 * static — the view serialises the yard into its `surfaceKey`, so a ticking
 * door pose or flicker phase here would rebuild the shell every frame.
 */
export interface Home3dYardFacts {
    readonly supports?: readonly GroundSurfaceTile[];
    readonly ground: { readonly image: string; readonly cut: YardGroundCut } | null;
    readonly house: Home3dYardHouse | null;
}

export interface Home3dYardHouse {
    /** Which structure this is (`HouseDef.id`): the camp's 3D view keys its model slot on it. */
    readonly structure: HouseId;
    /**
     * The structure the plot stands for this owner, when the CDN lacks its
     * sheets and `structure` is the stand-in drawn instead (a hero house
     * drawn as the plain house, a starter tent as the plain tent). The
     * camp asks its model first: a model needs no sheet (`camp3dHouseModelIds`).
     */
    readonly intended?: HouseId;
    readonly sheet: string;
    readonly w: number;
    readonly h: number;
    readonly door: { readonly x: number; readonly y: number };
    /**
     * The picture's column over the door, px from its left edge
     * (`houseDoorX`). Absent, the middle: every structure but the dome and
     * the hut draws its doorway there.
     */
    readonly doorX?: number;
    readonly visual?: ResolvedHouseVisual;
}

/**
 * The yard's structure for the 3D view: sheet, display size, door, and the
 * resolved authored sheets — copied, with no clock and no pose in them.
 * `intended` is the structure before the CDN's stand-in (`drawableHouse`),
 * carried only when it differs from `house`.
 */
export function home3dYardHouse(
    house: HouseDef, door: { readonly x: number; readonly y: number }, visual: ResolvedHouseVisual | null, intended?: HouseDef,
): Home3dYardHouse {
    return {
        structure: house.id,
        ...(intended && intended.id !== house.id ? { intended: intended.id } : {}),
        sheet: house.sheet,
        w: house.art.w,
        h: house.art.h,
        door: { x: door.x, y: door.y },
        ...(house.doorX !== undefined ? { doorX: house.doorX } : {}),
        ...(visual && visual.day === house.sheet ? { visual: {
            day: visual.day,
            night: visual.night,
            doorRows: [...visual.doorRows],
            flickerColumns: visual.flickerColumns,
            frame: { w: visual.frame.w, h: visual.frame.h },
        } } : {}),
    };
}

/**
 * What only the room SCENE knows about the room on screen: the structure's
 * interior style (the skin a room without swatches draws), what the yard
 * stands on, and where the residents are standing right now. The room itself
 * is `Home3dSceneSource.room()`.
 */
export interface Home3dSceneFacts {
    readonly style: HomeStyleId;
    /** Null while visiting (the yard pane is never shown) or without a yard. */
    readonly yard?: Home3dYardFacts | null;
    readonly residents: readonly Home3dResident[];
    /**
     * The garden's day the room scene draws its flowers on (`flowerLook`),
     * as of the view opening: a bed watered on it shows its damp mark (and
     * a watered bloom its glint). Absent before the scene's first roll, and
     * then no bed is damp, as in 2D. The frame carries it live (`gardenDay`).
     */
    readonly gardenDay?: string;
}

/**
 * The frame vocabulary is `walk-frame.ts`, shared with the camp's
 * `PlotFrame` (ticket #3303); these names stay so nothing under
 * `features/home/view-3d/home` has to change.
 *
 * A body in the room this frame (doc 58 §1.2). `x`/`y` are cell-space px:
 * the room scene's world px minus `ROOM_ORIGIN` (`room-map.ts`), the origin
 * `propDrawBox` draws furniture from, so the 3D view maps a body exactly as
 * it maps a piece. The point is the body's feet.
 */
export type Home3dActorFrame = WalkActorFrame;

/** A ghost or a resident: an actor with a stable id to key its billboard on. */
export type Home3dKeyedActorFrame = WalkKeyedActorFrame;

/** One chat line over a speaker in the room (`Home3dRoomFrame.chat`). */
export type Home3dChatLine = WalkChatLine;

/**
 * What the room scene is showing RIGHT NOW (doc 58 §1.2), read by the 3D view
 * once per animation frame. The scene keeps simulating — body, colliders,
 * door, verbs, presence — and this is everything a renderer needs of it.
 *
 *  - `leader`: our walker. `sitting` is the seat verb (the walker stands on
 *    the chair's cell, input locked); `running` is the sprint, only while
 *    moving.
 *  - `ghosts`: the party-mates in THIS room, filtered exactly as the scene's
 *    own ghosts are (`roomPeers`), each in its town coat.
 *  - `residents`: who lives here, where they have wandered to.
 *  - `prompt`: the walk-up prompt's text and the point it anchors to, or
 *    null whenever the 2D prompt is hidden.
 *  - `roomId`: the room as presence names it (`'tent'` for the tent).
 *  - `chat`: the lines floating over the walker and the ghosts.
 *  - `effects`: the one-shot effects playing (a bell's ring, a watering),
 *    each listed for its lifetime under a rising id (`WalkEffectFrame`);
 *    absent while none plays.
 *  - `dig`: the dig-up carry's target outline while 2D shows it, else absent.
 *  - `gardenDay`: the garden's day the flowers are drawn on, once rolled.
 *  - `emotes`: a story's emotion glyphs up over a body, else absent.
 *  - `shade`: the main camera's fade or flash (sleep's fade to black), else
 *    absent.
 *
 * A body's `anim` (`WalkActorFrame`) is what its 2D sprite plays beyond its
 * walk and rest: a resting mood's Sleep on a resident, an emote's Dance.
 */
export interface Home3dRoomFrame {
    readonly roomId: string;
    readonly leader: WalkLeaderFrame;
    readonly ghosts: readonly Home3dKeyedActorFrame[];
    readonly residents: readonly Home3dKeyedActorFrame[];
    readonly prompt: WalkPromptFrame | null;
    /**
     * The chat lines the 2D room is floating right now (doc 23 §2): who says
     * it — 'self' for our walker, else a ghost's id — and what. The 3D view
     * hangs each over that speaker; a speaker it does not draw is skipped.
     */
    readonly chat?: readonly Home3dChatLine[];
    /** The one-shot effects playing this frame, cell space; absent while none plays. */
    readonly effects?: readonly WalkEffectFrame[];
    /** The dig-up carry's target outline, cell space; absent while 2D shows none. */
    readonly dig?: WalkDigFrame;
    /**
     * The garden's day as of this frame (`Home3dSceneFacts.gardenDay`, live):
     * a roll or a watering that moves it redraws the beds' marks at once.
     * Absent before the scene's first roll.
     */
    readonly gardenDay?: string;
    /** A story's emotion glyphs up this frame, cell space; absent while none shows. */
    readonly emotes?: readonly WalkEmoteFrame[];
    /** The main camera's fade or flash; absent while it covers nothing. */
    readonly shade?: WalkShadeFrame;
}

/**
 * A friend-plot slot's view (doc 22 §6.4, option A), as the 3D view names
 * its sign: which slot, whether it is sold, and the holder's card name once
 * the slot's read has answered — null while unsold, or not read yet. The
 * view is read-only for everyone (doc 58 §1.6): no editor, no residents.
 */
export interface Home3dLotSign {
    readonly slot: number;
    readonly sold: boolean;
    readonly holder: string | null;
}

/**
 * What a room scene registers (`attachScene`): the room it is drawing, the
 * facts read once when the view opens, and the frame read every animation
 * frame. `frame()` is null while the scene has no walker to report.
 *
 * `room()` is the scene's `viewRoom()` (doc 58 §1.6): the host's room from
 * the visit snapshot for a visitor, our own save at home. It must read
 * signals only, so walk mode follows it when it changes (a visitor's door
 * picks another of the host's rooms).
 */
export interface Home3dSceneSource {
    room(): RoomLayout | undefined;
    facts(): Home3dSceneFacts;
    frame(): Home3dRoomFrame | null;
    /**
     * The slot whose view this room scene is showing, or null in a house
     * room. Signals only, like `room()`: the holder's name lands after the
     * view may already be up, and the sign follows it.
     */
    lot?(): Home3dLotSign | null;
    /**
     * A one-finger tap or a click on walk mode's canvas (doc 77 §6, W2),
     * which hides the Phaser canvas and so its pointer: the scene's own
     * pointerdown, run for it, with the room cell under the tap
     * (`Home3dScene.pick`), or null off the room.
     */
    tap?(cell: Cell | null): void;
}

/**
 * The home's 3D view (ticket #1583, step 2): whether it is up, and the one
 * way to put it up or take it down — the same `FullViewHost` as the pond's
 * lake, mounted by `phaser-game.component.html` while
 * `isOpen()`. While it draws, its view steps Phaser headless (every scene
 * updates, nothing renders) behind a hidden canvas, and gives the loop and
 * the canvas back on the way out, so `close()` resolves with the room scene
 * drawing again.
 *
 * It also carries the feature switch: `BALANCE.home3dEnabled`, or a page
 * the e2e suite has turned it on for (`__pmdTestApi.home3dOverlay.enable`).
 * Off, no toggle exists anywhere.
 */
@Injectable({ providedIn: 'root' })
export class Home3dOverlayService extends FullViewHost {
    private readonly preference = inject(HomeRendererPreferenceService);
    private readonly forced = signal(false);
    private readonly source = signal<Home3dSceneSource | null>(null);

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
     * returned function reports it gone. Its facts are read when the view
     * opens, so the picture is the room as it stood when the player
     * switched; its frame is read as often as the view draws.
     */
    attachScene(source: Home3dSceneSource): () => void {
        this.source.set(source);
        return () => {
            if (this.source() === source) this.source.set(null);
        };
    }

    /**
     * The room the scene is drawing — the host's while visiting — or
     * undefined with no room scene up. Walk mode draws this; the editor,
     * owner-only (MP-1), draws `HomeEditorStore.room()`.
     */
    readonly sceneRoom = computed(() => this.source()?.room());

    /** The friend-plot slot the scene is showing, or null in a house room (or with no room scene up). */
    readonly sceneLot = computed(() => this.source()?.lot?.() ?? null);

    /** Walk mode's tap on `cell` (or off the room): the attached room scene's pointerdown. Nothing without one. */
    sceneTap(cell: Cell | null): void {
        untracked(this.source)?.tap?.(cell);
    }

    /** The scene's facts, or null with no room scene up (the view draws the style default, nobody home). */
    sceneFacts(): Home3dSceneFacts | null {
        return this.source()?.facts() ?? null;
    }

    /** The room as it stands this frame, or null with no room scene (or no walker) up. */
    roomFrame(): Home3dRoomFrame | null {
        return this.source()?.frame() ?? null;
    }
}
