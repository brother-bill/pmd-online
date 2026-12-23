import { worldToCell } from '../../../shared/lib/home-draw/furniture-draw';
import type { Cell } from '../../../shared/lib/home-layout/placement';

/** Only decoration uses the cursor; room gameplay uses the shared walker. */
export function roomInteractionCell(walker: Cell | undefined, origin: Cell, cursor: Cell): Cell {
    return walker ? worldToCell(origin, walker.x, walker.y) : cursor;
}

/** Door, resident, furniture: empty floor deliberately consumes no action. */
export function interactInRoom(actions: {
    atDoor: boolean;
    leave(): void;
    talk(): boolean;
    useFurniture(): void;
}): void {
    if (actions.atDoor) actions.leave();
    else if (!actions.talk()) actions.useFurniture();
}

/** Preserve the active visit before shutdown fires during the scene handoff. */
export async function handoffRoom(
    fade: () => Promise<void>,
    preserveVisit: () => void,
    transition: () => Promise<void>,
): Promise<void> {
    await fade();
    preserveVisit();
    await transition();
}

/**
 * A step on the way out of the house (or in from the camp) that did not
 * settle in time: a 3D view whose close waits on its overlay unmounting
 * (`FullViewHost.close`), which nothing else bounds. The walk that waited on
 * it gives the walker back rather than holding them for good (#6016).
 */
export class DoorStepTimeout extends Error {
    constructor(readonly step: string, readonly ms: number) {
        super(`${step} did not settle within ${ms}ms`);
        this.name = 'DoorStepTimeout';
    }
}

/**
 * The door's handoff resolved and nothing took the scene (`BaseScene`
 * refuses a handoff to a target already running or mid-way in, and says so
 * only in the log): the walker is still in the room, so the walk gives them
 * back rather than leaving them faded out and locked (#6016).
 */
export class DoorHandoffRefused extends Error {
    constructor(readonly target: string) {
        super(`the handoff to ${target} was refused`);
        this.name = 'DoorHandoffRefused';
    }
}

/** `promise`, or a `DoorStepTimeout` once `ms` has passed without it settling. */
export function boundDoorStep<T>(step: string, promise: Promise<T>, ms: number): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => reject(new DoorStepTimeout(step, ms)), Math.max(0, ms));
        promise.then(
            value => {
                clearTimeout(timer);
                resolve(value);
            },
            (error: unknown) => {
                clearTimeout(timer);
                reject(error instanceof Error ? error : new Error(String(error)));
            },
        );
    });
}

/**
 * Is this key the focused control's own? A text field keeps every key; a
 * button only Enter and Space, which press it. A button clicked with the
 * mouse keeps the focus, so without that E at the door went nowhere after a
 * click on the camera's buttons (owner 2026-12-21).
 */
export function controlOwnsKey(event: KeyboardEvent): boolean {
    if (!(event.target instanceof Element)) return false;
    if (event.target.closest('input, textarea, select, [contenteditable="true"]')) return true;
    return (event.key === 'Enter' || event.key === ' ') && event.target.closest('button, a[href]') !== null;
}

/**
 * What can refuse a press of the interact key on the front door, in the
 * order it is asked: the first that holds is the one recorded.
 */
export const DOOR_PRESS_GUARDS = ['departing', 'dialogBusy', 'visitBusy', 'editorOpen', 'uiCaptured', 'sitting'] as const;
export type DoorPressGuard = typeof DOOR_PRESS_GUARDS[number];

/** The first guard that refuses the press, or null. Each is read only if every one before it let the press through. */
export function doorPressRefusal(guards: Readonly<Partial<Record<DoorPressGuard, () => boolean>>>): DoorPressGuard | null {
    for (const guard of DOOR_PRESS_GUARDS) if (guards[guard]?.()) return guard;
    return null;
}

/**
 * The record of a refused door press, for the next crash report (#6016,
 * "sometimes impossible to leave the house"): which guard, and nothing
 * about the player. A breadcrumb, never an event of its own.
 */
export function doorRefusalBreadcrumb(guard: DoorPressGuard, nowMs: number) {
    return {
        category: 'home.door',
        message: 'front door press refused',
        timestamp: nowMs / 1000,
        data: { guard },
    };
}
