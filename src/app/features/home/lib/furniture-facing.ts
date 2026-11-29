import { flatModelSlot } from '../../../shared/config/flat-furniture-3d.config';
import { FURNITURE_REGISTRY, type FurnitureDef } from '../../../shared/config/furniture-registry';
import { MODEL_REGISTRY } from '../../../shared/config/model-registry';
import { turnaroundStripFrames } from '../../../shared/lib/home-draw/furniture-draw';
import { turnClockwise, type Compass } from '../../../shared/lib/home-layout/facing';
import { turnaroundFrame } from '../../../shared/lib/home-layout/furniture-3d-kind';
import type { PlacedItem } from '../../../shared/lib/home-layout/placement';
import { furniture3dFitRow } from '../config/furniture-3d-fit.config';
import { FURNITURE_MODEL_FRONTS, type FurnitureModelFront } from '../config/furniture-model-fronts.config';

/**
 * The facing audit (owner playtest 2026-11-29: "the rocking horse is facing
 * right in 3D, but facing up in 2D"). For every furniture row with a shipped
 * model, at each of its rotations, the way the 2D view draws it facing and
 * the way its 3D model faces, both by the rules the views draw with, so the
 * spec (`furniture-facing.spec.ts`) and the report
 * (`pnpm run audit:furniture-facing`) read one table.
 *
 * Pure and free of three.js and Phaser.
 */

/**
 * What the 2D view draws at one rotation:
 *  - `picture`: the rot-0 picture, facing `FurnitureDef.facing`;
 *  - `strip`: the turnaround frame facing the wanted way;
 *  - `stand-in`: a two-view strip (`Turn2_`) has no view that way and
 *    draws another mirrored: the other side view for this one, or the front
 *    for the back. A mirror is that view only for a piece alike on its left
 *    and right (a hammock, a kotatsu), not for the anvil's horn;
 *  - `box`: the box view, its top turned the quarter-turns (`composeBoxView`);
 *  - `card`: the rot-0 picture again (mirrored on a square footprint), which
 *    shows no way of its own: a card has no turned views to draw.
 */
export type FacingPicture = 'picture' | 'strip' | 'stand-in' | 'box' | 'card';

export type FacingVerdict = 'match' | 'mismatch' | 'stand-in' | 'no-view';

export interface FacingCheck {
    readonly rot: PlacedItem['rot'];
    /** The way the 2D view draws it facing; null for a card turned (`FacingPicture`). */
    readonly drawn: Compass | null;
    readonly picture: FacingPicture;
    /** The way its 3D model faces, or `any` for a model that reads the same from every side. */
    readonly model: Compass | 'any';
    readonly verdict: FacingVerdict;
}

export interface FacingRow {
    readonly furnitureId: string;
    readonly rotations: FurnitureDef['rotations'];
    /** The model file's recorded front (`FURNITURE_MODEL_FRONTS`), or null when none is recorded. */
    readonly front: FurnitureModelFront | null;
    /** Its row's `yaw` in quarter-turns, three.js's sense (positive turns +X toward -Z). */
    readonly yawQuarters: number;
    readonly checks: readonly FacingCheck[];
}

const QUARTER = Math.PI / 2;

/** A yaw in whole quarter-turns, or NaN for one off the quarters (the spec fails it). */
export function yawQuarters(yaw: number): number {
    const quarters = yaw / QUARTER;
    return Math.abs(quarters - Math.round(quarters)) < 1e-9 ? Math.round(quarters) : Number.NaN;
}

/**
 * The way a model faces at `rot`: its file's front turned by its row's yaw
 * (three.js's positive turn is counterclockwise on the plan, so a yaw of
 * -π/2 takes S to W), then clockwise a quarter-turn a rotation, as
 * `headingYaw` turns it.
 */
export function modelFacing(front: FurnitureModelFront, yaw: number, rot: number): Compass | 'any' {
    if (front === 'any') return 'any';
    return turnClockwise(turnClockwise(front, -yawQuarters(yaw)), rot);
}

/** The way the 2D view draws a row facing at `rot`, by the rules `propDrawBox` draws with. */
export function pictureFacing(def: FurnitureDef, rot: PlacedItem['rot']): { drawn: Compass | null; picture: FacingPicture } {
    const facing = def.facing ?? 'S';
    if (rot === 0) return { drawn: facing, picture: 'picture' };
    if (def.turnaround && turnaroundStripFrames(def.turnaround.sheet) !== null) {
        const view = turnaroundFrame(def.turnaround.frames, rot, facing);
        return { drawn: view.shows, picture: view.flipX ? 'stand-in' : 'strip' };
    }
    if (def.boxTop !== undefined && def.layer === 'object') return { drawn: turnClockwise(facing, rot), picture: 'box' };
    return { drawn: null, picture: 'card' };
}

function verdictOf(drawn: Compass | null, picture: FacingPicture, model: Compass | 'any'): FacingVerdict {
    if (model === 'any') return 'match';
    if (picture === 'card') return 'no-view';
    if (picture === 'stand-in') return 'stand-in';
    return drawn === model ? 'match' : 'mismatch';
}

/**
 * The shipped model a row stands as, or null: a flat row's model slot
 * (`flatModelSlot`, which may be another id, the weeds' grass clump), else
 * its own id (the room's slot and the yard's are both the furniture id).
 */
export function shippedModelSlot(def: Pick<FurnitureDef, 'id'>): string | null {
    const flat = flatModelSlot(def);
    if (flat !== null) return flat;
    const row = (MODEL_REGISTRY as Readonly<Record<string, { status: string } | undefined>>)[def.id];
    return row?.status === 'shipped' ? def.id : null;
}

/** Does this row stand as a shipped model in some view? */
export function hasShippedModel(def: Pick<FurnitureDef, 'id'>): boolean {
    return shippedModelSlot(def) !== null;
}

/** One row's checks, every rotation it has. */
export function furnitureFacingRow(def: FurnitureDef): FacingRow {
    const front = FURNITURE_MODEL_FRONTS[def.id] ?? null;
    const yaw = furniture3dFitRow(shippedModelSlot(def) ?? def.id).yaw ?? 0;
    const checks: FacingCheck[] = [];
    for (let rot = 0; rot < def.rotations; rot++) {
        const turn = rot as PlacedItem['rot'];
        const { drawn, picture } = pictureFacing(def, turn);
        const model = front === null ? 'any' : modelFacing(front, yaw, turn);
        checks.push({ rot: turn, drawn, picture, model, verdict: verdictOf(drawn, picture, model) });
    }
    return { furnitureId: def.id, rotations: def.rotations, front, yawQuarters: yawQuarters(yaw), checks };
}

/** Every furniture row with a shipped model, in registry order. */
export function furnitureFacingAudit(defs: readonly FurnitureDef[] = Object.values(FURNITURE_REGISTRY)): FacingRow[] {
    return defs.filter(hasShippedModel).map(furnitureFacingRow);
}

/** The audit as a Markdown table: one line a row, each rotation's 2D way / 3D way. */
export function renderFurnitureFacingTable(rows: readonly FacingRow[]): string {
    const cell = (check: FacingCheck) => `${check.drawn ?? check.picture}/${check.model}${check.verdict === 'match' ? '' : ` ${check.verdict}`}`;
    return [
        '| item | front | yaw | rot 0 | rot 1 | rot 2 | rot 3 |',
        '|---|---|---|---|---|---|---|',
        ...rows.map(row => {
            const cells = [0, 1, 2, 3].map(rot => row.checks[rot] ? cell(row.checks[rot]) : '');
            return `| ${row.furnitureId} | ${row.front ?? 'none'} | ${row.yawQuarters} | ${cells.join(' | ')} |`;
        }),
    ].join('\n');
}
