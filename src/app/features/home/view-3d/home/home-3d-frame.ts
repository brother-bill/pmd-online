import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { home3dDoorway, type Home3dShell } from './home-3d-layout';

/** What the stage camera frames a room from: its pitches, and the framed area's shape. */
export interface Home3dFrameView {
    /** The pitches the room must fit at (radians from straight down); the farthest fit wins. */
    readonly pitches: readonly number[];
    /** The framed area's width over its height: the canvas less the docked palette. */
    readonly aspect: number;
    /**
     * Fit the room's width too (true), or its depth only (false, walk mode
     * on a portrait screen), where the camera then follows along x.
     */
    readonly fitWidth: boolean;
}

/** One point of the room the frame has to hold. */
interface FramePoint {
    readonly x: number;
    readonly y: number;
    readonly z: number;
}

const SEARCH_STEPS = 40;
const NEAREST = 0.1;
const FARTHEST = 200;

/**
 * The distance at which the stage camera, at yaw 0, holds the whole room in
 * the framed area (doc 56 §4): the floor's four corners and the top of the
 * back wall's face (the yard has no face, so its back corners stand in), and
 * a room's doorway step, out past the open front (`home3dDoorway`), with
 * `HOME_3D.frameMargin` clear at the edges. It is measured through the same
 * projection the scene draws with — a camera on the orbit placement, aimed
 * at the shell's centre — rather than a formula, so the yard and every pitch
 * frame by the same rule. Unclamped; the camera clamps (`fitTo`).
 */
export function home3dFrameDistance(shell: Home3dShell, view: Home3dFrameView): number {
    const points = framePoints(shell);
    let farthest = NEAREST;
    for (const pitch of view.pitches) farthest = Math.max(farthest, fitAt(points, shell, pitch, view));
    return farthest;
}

/**
 * Half the framed width at the pivot's depth, world units: how far either
 * side of the camera's x the view reaches. The follow's clamp and the
 * editor's cursor margin both read it.
 */
export function home3dVisibleHalfWidth(dist: number, aspect: number): number {
    return dist * Math.tan(halfFov()) * aspect;
}

function halfFov(): number {
    return (HOME_3D.cameraFovDeg * Math.PI) / 180 / 2;
}

function framePoints(shell: Home3dShell): FramePoint[] {
    const { floor } = shell;
    const left = floor.x - floor.w / 2;
    const right = floor.x + floor.w / 2;
    const back = floor.z - floor.d / 2;
    const front = floor.z + floor.d / 2;
    const points = [
        { x: left, y: 0, z: front },
        { x: right, y: 0, z: front },
        { x: left, y: 0, z: back },
        { x: right, y: 0, z: back },
        { x: left, y: shell.faceHeight, z: shell.wallZ },
        { x: right, y: shell.faceHeight, z: shell.wallZ },
    ];
    // A room's way out steps past the open front (owner 2026-11-20): the step's outer edge is in the picture too.
    if (!shell.outdoors) {
        const door = home3dDoorway(shell);
        points.push({ x: door.x, y: -HOME_3D.diorama.door.step.drop, z: door.stepFront });
    }
    return points;
}

/** The nearest distance at `pitch` that holds every point: a bisection, since nearer only ever crops more. */
function fitAt(points: readonly FramePoint[], shell: Home3dShell, pitch: number, view: Home3dFrameView): number {
    let near = NEAREST;
    let far = FARTHEST;
    if (!holds(points, shell, pitch, view, far)) return far;
    for (let i = 0; i < SEARCH_STEPS; i++) {
        const mid = (near + far) / 2;
        if (holds(points, shell, pitch, view, mid)) far = mid;
        else near = mid;
    }
    return far;
}

/**
 * Does a camera `dist` from the shell's centre, at `pitch` and yaw 0, see
 * every point inside the margin? The camera basis is `lookAt`'s with +y up:
 * right is +x, and back (towards the lens) is (0, cos, sin) of the pitch.
 */
function holds(points: readonly FramePoint[], shell: Home3dShell, pitch: number, view: Home3dFrameView, dist: number): boolean {
    const sin = Math.sin(pitch);
    const cos = Math.cos(pitch);
    const { centre } = shell;
    const eye = { x: centre.x, y: centre.y + dist * cos, z: centre.z + dist * sin };
    const tan = Math.tan(halfFov());
    const limit = 1 - HOME_3D.frameMargin;
    const aspect = Math.max(view.aspect, Number.EPSILON);
    for (const point of points) {
        const dx = point.x - eye.x;
        const dy = point.y - eye.y;
        const dz = point.z - eye.z;
        // Depth along the view direction (positive in front), and the
        // screen's up: perpendicular to it, towards +y.
        const depth = -(dy * cos + dz * sin);
        if (depth <= 0) return false;
        const up = dy * sin - dz * cos;
        if (Math.abs(up / (depth * tan)) > limit) return false;
        if (view.fitWidth && Math.abs(dx / (depth * tan * aspect)) > limit) return false;
    }
    return true;
}
