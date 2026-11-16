/**
 * Walking pairs drawn one behind the other (#4264 item 9).
 *
 * The kitchen machine spawns both members of a group on the door cell and
 * routes them in step, so a pair walks stacked until their routes split. The
 * machine is the multiplayer state and the combat-style goldens read it, so
 * this is fixed in the DRAWING only: a member after the first is drawn back
 * along its OWN route (the positions it has been drawn at, newest first)
 * until it stands `spacing` world px from the member ahead of it. A member
 * already that far away is drawn where the machine has it, and so is one
 * that has stopped or sat, so nothing here ever moves where a customer ends
 * up. Pure: positions in, a position out, no Phaser.
 */

export interface WalkPoint {
    x: number;
    y: number;
}

/**
 * How much route a trail keeps, in spacings. The point drawn sits at most
 * one spacing from the leader, who is under one spacing from the member's
 * own position, so two spacings of route always hold it; the third is slack.
 */
const TRAIL_SPACINGS = 3;
/**
 * A step this long between two frames is a jump (a new tick far away, a body
 * respawned), not a walk, and starts the trail again rather than drawing a
 * line across the room. Several cells: a frame that catches up a few ticks
 * still walks under one.
 */
const JUMP_PX = 48;

const dist = (a: WalkPoint, b: WalkPoint) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Add `at` to the head of `trail` (newest first) and drop what lies more than
 * `keepPx` of route behind it. Mutates and returns `trail`.
 */
export function recordTrail(trail: WalkPoint[], at: WalkPoint, keepPx: number): WalkPoint[] {
    const head = trail[0];
    if (!head || dist(head, at) > JUMP_PX) {
        trail.length = 0;
        trail.push({ x: at.x, y: at.y });
        return trail;
    }
    if (head.x !== at.x || head.y !== at.y) trail.unshift({ x: at.x, y: at.y });
    let length = 0;
    for (let i = 1; i < trail.length; i++) {
        length += dist(trail[i - 1], trail[i]);
        if (length >= keepPx) {
            trail.length = i + 1;
            break;
        }
    }
    return trail;
}

/**
 * The first point back along `trail` (newest first) that is `spacing` from
 * `leader`. The head itself when it already is; the trail's oldest point when
 * no point is (the member has not walked far enough yet, so it waits there:
 * at the door, the second of a pair holds until the first has stepped in).
 */
export function trailingPoint(trail: readonly WalkPoint[], leader: WalkPoint, spacing: number): WalkPoint {
    const head = trail[0];
    if (!head) return { x: leader.x, y: leader.y };
    if (dist(head, leader) >= spacing) return { x: head.x, y: head.y };
    for (let i = 0; i + 1 < trail.length; i++) {
        const p = trail[i];
        const q = trail[i + 1];
        if (dist(q, leader) < spacing) continue;
        // |p + t(q - p) - leader| = spacing for t in (0, 1]: p is inside the
        // circle and q is not, so the larger root is the one on the segment.
        const dx = q.x - p.x;
        const dy = q.y - p.y;
        const fx = p.x - leader.x;
        const fy = p.y - leader.y;
        const a = dx * dx + dy * dy;
        const b = 2 * (fx * dx + fy * dy);
        const c = fx * fx + fy * fy - spacing * spacing;
        const t = Math.min(1, Math.max(0, (-b + Math.sqrt(Math.max(0, b * b - 4 * a * c))) / (2 * a)));
        return { x: p.x + dx * t, y: p.y + dy * t };
    }
    const oldest = trail[trail.length - 1];
    return { x: oldest.x, y: oldest.y };
}

/** One member this frame, in the order the group walks (the leader first). */
export interface SpacedMember {
    key: string;
    /** Where the machine has them this frame (interpolated), world px. */
    at: WalkPoint;
    /** Walking this tick. A member who has stopped or sat is drawn at `at`. */
    walking: boolean;
}

/**
 * Each walking member's trail, kept across frames by a layer. `place` takes a
 * group's members in order and returns where to draw each; `sweep` forgets
 * the members no longer in the room.
 */
export class WalkSpacing {
    private readonly trails = new Map<string, WalkPoint[]>();

    constructor(private readonly spacing: number) {}

    /** Where to draw each of `members` (same order), each trailing the one before it. */
    place(members: readonly SpacedMember[]): WalkPoint[] {
        const drawn: WalkPoint[] = [];
        members.forEach((member, i) => {
            if (!member.walking) {
                // Stopped or seated: exactly where the machine has them, and
                // the next walk starts a fresh trail from here.
                this.trails.set(member.key, [{ x: member.at.x, y: member.at.y }]);
                drawn.push({ x: member.at.x, y: member.at.y });
                return;
            }
            const trail = recordTrail(this.trails.get(member.key) ?? [], member.at, this.spacing * TRAIL_SPACINGS);
            this.trails.set(member.key, trail);
            drawn.push(i === 0 ? { x: member.at.x, y: member.at.y } : trailingPoint(trail, drawn[i - 1], this.spacing));
        });
        return drawn;
    }

    sweep(live: ReadonlySet<string>): void {
        for (const key of this.trails.keys()) if (!live.has(key)) this.trails.delete(key);
    }

    clear(): void {
        this.trails.clear();
    }
}
