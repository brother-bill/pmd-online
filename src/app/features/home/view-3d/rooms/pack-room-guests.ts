import * as THREE from 'three';

import type { Home3dRoomFrame } from '../../services/home-3d-overlay.service';
import type { FloorPoint } from './pack-room';
import type { PackSet, PackUse } from './pack-room-set';
import type { RoomGuest } from './pack-room-together';

/** How fast a guest closes on where it was last heard to be, a second; and from how far it is simply there, meters. */
const EASE = 9;
const JUMP = 3;
/** Still gliding to its place this far off it. */
const GLIDE = 0.04;
/** A name hangs this far over a guest's feet, meters. */
const OVER = 1.8;
const PX = 64;
const LETTERS = 24;
/** Two Pokémon on one sofa sit at least this far apart, meters. */
const BESIDE = 0.7;
/** Over the room, as the price tags are. */
const ORDER = 1001;

interface Body {
    guest: RoomGuest;
    x: number;
    z: number;
    foot: { readonly set: GuestRoom; readonly key: string; readonly y: number; readonly face: FloorPoint | null } | null;
    readonly name: THREE.Sprite;
}

/** What a guest needs of the room it is in. */
export type GuestRoom = Pick<PackSet, 'raised' | 'seated' | 'seatOf' | 'underfoot'>;

/** The other players in a furnished room: each eased along to where it was last heard to be, its name over it. */
export class RoomGuests {
    readonly names = new THREE.Group();
    private readonly bodies = new Map<string, Body>();
    private readonly gone: string[] = [];
    private high = 0.042;

    constructor(private readonly fovDeg: number, private readonly write: (name: string) => THREE.Sprite = writeName) {
        this.names.name = 'pack-room-guests';
    }

    show(guests: readonly RoomGuest[]): void {
        const here = new Set(guests.map(({ id }) => id));
        for (const [id, body] of this.bodies) if (!here.has(id)) this.drop(id, body);
        for (const guest of guests) {
            const known = this.bodies.get(guest.id);
            if (known && known.guest.name === guest.name) known.guest = guest;
            else {
                if (known) this.drop(guest.id, known);
                const name = this.write(guest.name);
                this.fit(name);
                name.renderOrder = ORDER;
                this.names.add(name);
                this.bodies.set(guest.id, { guest, x: guest.x, z: guest.z, foot: null, name });
            }
        }
    }

    /** How much of the view's height a name takes (`tagShare`). */
    size(share: number): void {
        this.high = share;
        for (const { name } of this.bodies.values()) this.fit(name);
    }

    private fit(name: THREE.Sprite): void {
        const high = this.high * 2 * Math.tan(THREE.MathUtils.degToRad(this.fovDeg) / 2);
        name.scale.set(high * (name.userData['wide'] as number ?? 1), high, 1);
    }

    step(dt: number, set: GuestRoom, atOnce: boolean): void {
        for (const id of this.gone.splice(0)) {
            set.raised.delete(id);
            set.seated.delete(id);
        }
        const ease = atOnce ? 1 : 1 - Math.exp(-EASE * dt);
        for (const [id, body] of this.bodies) {
            const { guest } = body;
            const jumps = !!guest.seat || Math.hypot(guest.x - body.x, guest.z - body.z) > JUMP;
            body.x += (guest.x - body.x) * (jumps ? 1 : ease);
            body.z += (guest.z - body.z) * (jumps ? 1 : ease);
            const { y, face } = this.footing(body, set);
            const actor = `peer:${id}`;
            set.raised.set(actor, y);
            if (face) set.seated.set(actor, face);
            else set.seated.delete(actor);
            body.name.position.set(body.x, y + OVER, body.z);
        }
    }

    /** Where everyone is, and the piece they are on. */
    bodiesNow(): readonly (FloorPoint & { readonly seat: string | null })[] {
        return [...this.bodies.values()].map(({ guest: { seat }, x, z }) => ({ x, z, seat }));
    }

    /** Where on a seat there is room beside whoever sits on it, `besides` too: at `at`, or the nearest place along it; null when it is full. */
    roomOn(use: Pick<PackUse, 'act' | 'box'>, at: FloorPoint, besides: readonly FloorPoint[] = []): ReturnType<PackUse['act']> {
        const sitting: readonly FloorPoint[] = [...[...this.bodies.values()].filter(({ guest }) => guest.seat !== null).map(({ guest }) => guest), ...besides];
        const { min, max } = use.box;
        const along = [0.15, 0.32, 0.5, 0.68, 0.85];
        const places = [at, ...along.flatMap(u => along.map(v => ({ x: min.x + (max.x - min.x) * u, z: min.z + (max.z - min.z) * v })))
            .sort((a, b) => Math.hypot(a.x - at.x, a.z - at.z) - Math.hypot(b.x - at.x, b.z - at.z))];
        for (const place of places) {
            const spot = use.act(place);
            if (!spot || sitting.every(({ x, z }) => Math.hypot(x - spot.x, z - spot.z) > BESIDE)) return spot;
        }
        return null;
    }

    frames(place: (point: FloorPoint) => { readonly x: number; readonly y: number }): Home3dRoomFrame['ghosts'] {
        return [...this.bodies].map(([id, { guest, x, z }]) => ({
            id, species: guest.species, variant: guest.variant, ...place({ x, z }), dir: guest.dir,
            moving: !guest.seat && (guest.moving || Math.hypot(guest.x - x, guest.z - z) > GLIDE),
            ...(guest.lying ? { anim: 'Sleep' } : {}),
        }));
    }

    dispose(): void {
        for (const [id, body] of this.bodies) this.drop(id, body);
    }

    private drop(id: string, { name }: Body): void {
        this.bodies.delete(id);
        this.gone.push(`peer:${id}`);
        this.names.remove(name);
        name.material.map?.dispose();
        name.material.dispose();
    }

    /** How high the floor or the seat under a body is, read again only where that may have changed. */
    private footing(body: Body, set: GuestRoom): NonNullable<Body['foot']> {
        const { guest: { seat }, x, z } = body;
        const key = `${seat ?? ''} ${x.toFixed(1)} ${z.toFixed(1)}`;
        if (body.foot?.set === set && body.foot.key === key) return body.foot;
        const spot = seat === null ? null : set.seatOf(seat)?.act({ x, z }) ?? null;
        const face = spot && (spot.faceX || spot.faceZ) ? { x: spot.faceX, z: spot.faceZ } : null;
        return (body.foot = { set, key, y: spot ? spot.y : set.underfoot(x, z), face });
    }
}

function writeName(text: string): THREE.Sprite {
    const canvas = document.createElement('canvas');
    const ink = canvas.getContext('2d')!;
    const font = `${PX * 0.6}px 'Pokemon-MD', 'Pixel Operator', sans-serif`;
    const letters = [...text];
    const shown = letters.length > LETTERS ? `${letters.slice(0, LETTERS - 1).join('')}…` : text;
    ink.font = font;
    canvas.width = Math.ceil(ink.measureText(shown).width + PX * 0.6);
    canvas.height = PX;
    ink.font = font;
    ink.fillStyle = '#081022cc';
    ink.beginPath();
    ink.roundRect(0, 0, canvas.width, PX, PX * 0.22);
    ink.fill();
    ink.fillStyle = '#ffffff';
    ink.textAlign = 'center';
    ink.textBaseline = 'middle';
    ink.fillText(shown, canvas.width / 2, PX / 2 + 1);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, sizeAttenuation: false, depthTest: false, depthWrite: false, toneMapped: false }));
    sprite.userData['wide'] = canvas.width / PX;
    return sprite;
}
