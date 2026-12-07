import type Phaser from 'phaser';

/**
 * Give Phaser back the touches whose end it never heard.
 *
 * Discord, 2026-12-04 to 12-06 (two iPhone players): "a message pops up on
 * every move other than the basic attack and sometimes stays". The message
 * was the dungeon's zoom refusal, and nobody was pinching.
 *
 * Phaser's `TouchManager` listens for `touchstart` and `touchend` on window
 * as well as on the canvas, so a finger on a DOM control over the game (a
 * move wheel spoke, a HUD button) becomes a Phaser pointer unless that
 * control cancels its `touchstart`. A touch event keeps its ORIGINAL target
 * for the whole touch, and when that target leaves the document mid-touch
 * (the wheel closes on the spoke's `pointerdown`, removing the spoke) the
 * `touchend` is dispatched to a detached node and never reaches window. The
 * pointer stays `isDown` and `active` for the rest of the session: two moves
 * by tap left two, which the scene reads as a pinch every frame (the
 * refusal re-raised every `dungeonZoomRefusalCooldownMs`, so the banner
 * never went), the click walk refused every tap as a second finger, and
 * with `activePointers: 3` the pool ran dry for real fingers.
 *
 * Every touch event carries `touches`, the fingers on the surface right now.
 * A Phaser touch pointer still active whose identifier is in neither that
 * list nor the event's own `changedTouches` has lifted, so it is ended here
 * as a CANCEL through the input manager, which is the path Phaser itself
 * takes for a touch the browser called off (plugins hear it, and a game
 * object under it gets its `pointerupoutside`). Capture phase on window:
 * before Phaser's own listeners, so a new finger finds its slot free.
 */

/** The bits of a Phaser touch pointer this reads. */
export interface TouchPointerLike {
    readonly active: boolean;
    readonly identifier: number;
    readonly wasTouch: boolean;
    /** The last native event the pointer took, a TouchEvent for a touch. */
    readonly event?: unknown;
}

/** The bits of Phaser's InputManager this drives. */
export interface TouchInputManagerLike {
    readonly pointers: readonly TouchPointerLike[];
    onTouchCancel(event: { changedTouches: readonly LostTouch[]; timeStamp: number; type: string }): void;
}

/** The Touch the cancel is built from: where the finger was last seen. */
export interface LostTouch {
    readonly identifier: number;
    readonly target: null;
    readonly pageX: number;
    readonly pageY: number;
}

interface TouchListLike {
    readonly length: number;
    [index: number]: { readonly identifier: number; readonly pageX?: number; readonly pageY?: number } | undefined;
}

function identifiers(list: TouchListLike | null | undefined): Set<number> {
    const ids = new Set<number>();
    for (let i = 0; i < (list?.length ?? 0); i++) {
        const touch = list?.[i];
        if (touch) ids.add(touch.identifier);
    }
    return ids;
}

/** The pointer's last page position, from the last touch event it took. */
function lastSeen(pointer: TouchPointerLike): { pageX: number; pageY: number } {
    const event = pointer.event as { changedTouches?: TouchListLike; touches?: TouchListLike } | null | undefined;
    for (const list of [event?.changedTouches, event?.touches]) {
        for (let i = 0; i < (list?.length ?? 0); i++) {
            const touch = list?.[i];
            if (touch?.identifier === pointer.identifier) {
                return { pageX: touch.pageX ?? 0, pageY: touch.pageY ?? 0 };
            }
        }
    }
    return { pageX: 0, pageY: 0 };
}

/**
 * The active touch pointers whose finger is no longer down, given the touch
 * event that has just arrived. Index 0 is the mouse and is never a touch.
 */
export function lostTouchPointers(
    pointers: readonly TouchPointerLike[],
    event: { touches?: TouchListLike | null; changedTouches?: TouchListLike | null },
): TouchPointerLike[] {
    const down = identifiers(event.touches);
    const changing = identifiers(event.changedTouches);
    return pointers
        .slice(1)
        .filter(p => p.active && p.wasTouch && !down.has(p.identifier) && !changing.has(p.identifier));
}

/**
 * Listen on `target` (window) and cancel lost touch pointers on `manager`.
 * Returns a teardown. Exported apart from the game so a spec can drive it
 * with plain objects.
 */
export function releaseLostTouches(manager: TouchInputManagerLike, target: EventTarget): () => void {
    const onTouch = (event: Event): void => {
        const lost = lostTouchPointers(manager.pointers, event as unknown as {
            touches?: TouchListLike;
            changedTouches?: TouchListLike;
        });
        if (lost.length === 0) return;
        manager.onTouchCancel({
            type: 'touchcancel',
            timeStamp: event.timeStamp,
            changedTouches: lost.map(p => ({ identifier: p.identifier, target: null, ...lastSeen(p) })),
        });
    };
    const types = ['touchstart', 'touchend', 'touchcancel'];
    for (const type of types) target.addEventListener(type, onTouch, { capture: true, passive: true });
    return () => {
        for (const type of types) target.removeEventListener(type, onTouch, { capture: true });
    };
}

/** Install for a freshly constructed game (its InputManager exists at once). */
export function releaseGameLostTouches(game: Phaser.Game): () => void {
    const manager = game.input as unknown as TouchInputManagerLike | null | undefined;
    if (!manager?.pointers || typeof manager.onTouchCancel !== 'function') return () => undefined;
    return releaseLostTouches(manager, window);
}
