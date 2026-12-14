/**
 * The guild entrance's three concept blockouts (doc 87 §3.5, ticket G-2):
 * the stairwell, its rim, its lights and the Lampkeepers' mark, as untextured
 * 3D blocks under the camp's light rig. A browser module: the page
 * `capture-guild-entrance.cjs` builds imports it beside `three` and the
 * camp's look (`look.js`, bundled from the app's own source).
 *
 * Every length is authored in the square's painting pixels and the whole
 * blockout is scaled by 1/32 into world units, so a 16 px cell is half a
 * world unit and the leader (Pikachu, 30 px) is 1 L, doc 80's ruler. The
 * ground's x and z are the painting's x and y: z grows south, toward the
 * player's side of the screen. Heights are y.
 *
 * Where it stands: the red dome west of Ampharos's desk (`dome-body`,
 * x 597, foot 472 on the v5 contract), whose dark arch is the hole (§3.5.1).
 * Its front wall is the line z = 472. Xatu's counter, fences and carpet in
 * front of it (`dome-counter`, `dome-fence-l`, `dome-fence-r`) are what every
 * concept replaces; Xatu's new spot is G-3's, not drawn here.
 */
import * as THREE from 'three';

/** World units per painting pixel (doc 80: 1/32). */
export const PX = 1 / 32;

/** The dome's front wall line, and its arch (the painted dark door, `dome-body-door`). */
export const SITE = {
    wallZ: 472,
    archX0: 632,
    archX1: 667,
    archTop: 28,
    domeX0: 597,
    domeX1: 690,
    /** Xatu's enclosure the concepts pave over: the counter, the brick columns, the carpet. */
    enclosure: { x0: 600, x1: 698, z0: 472, z1: 530 },
};

const LAMP_COLOUR = 0xffc070;

function mat(color, extra = {}) {
    // The models' material rule (doc 79 §8): no metal, fully rough.
    return new THREE.MeshStandardMaterial({ color, roughness: 1, metalness: 0, ...extra });
}

/** The holdout: writes depth and no colour, so the painting shows where the model is hidden. */
function holdoutMat() {
    return new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true });
}

/** Darker the deeper it goes: the stairwell reads as going down into the dark by day. */
function depthShade(color, depthPx, floor = 0.3, full = 56) {
    const c = new THREE.Color(color);
    const f = 1 - (1 - floor) * Math.min(1, Math.max(0, depthPx / full));
    return c.multiplyScalar(f);
}

class Kit {
    constructor() {
        this.root = new THREE.Group();
        this.model = new THREE.Group();
        this.model.scale.setScalar(PX);
        this.root.add(this.model);
        /** Night lights, world units: { x, y, z, color, radius (px on the ground), strength }. */
        this.lights = [];
        /** Things the AO pass must not see (glows). */
        this.glows = [];
        this.mats = new Map();
    }

    m(color, extra) {
        const key = `${color}:${JSON.stringify(extra ?? {})}`;
        if (!this.mats.has(key)) this.mats.set(key, mat(color, extra));
        return this.mats.get(key);
    }

    /** A box from painting x0..x1, height y0..y1, painting y (z) z0..z1. */
    box(material, x0, x1, y0, y1, z0, z1, opts = {}) {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), material);
        mesh.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
        mesh.castShadow = opts.cast ?? true;
        mesh.receiveShadow = true;
        if (opts.holdout) {
            mesh.renderOrder = -10;
            mesh.castShadow = false;
            mesh.receiveShadow = false;
            mesh.userData.holdout = opts.holdout;
        }
        this.model.add(mesh);
        return mesh;
    }

    cylinder(material, x, z, r, y0, y1, segments = 16) {
        const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, y1 - y0, segments), material);
        mesh.position.set(x, (y0 + y1) / 2, z);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.model.add(mesh);
        return mesh;
    }

    /** An emissive lantern body and its light (night strength 1). */
    lantern(x, y, z, size = 5, radius = 52, strength = 1) {
        const glass = mat(0x3a2a14, { emissive: new THREE.Color(LAMP_COLOUR), emissiveIntensity: 1.5 });
        glass.userData.lamp = true;
        const body = new THREE.Mesh(new THREE.BoxGeometry(size, size * 1.3, size), glass);
        body.position.set(x, y, z);
        this.model.add(body);
        const cap = this.box(this.m(0x4a3220), x - size * 0.7, x + size * 0.7, y + size * 0.65, y + size * 0.95, z - size * 0.7, z + size * 0.7);
        cap.castShadow = false;
        this.lights.push({ x: x * PX, y: y * PX, z: z * PX, color: LAMP_COLOUR, radius, strength, lamp: body });
        return body;
    }

    /** The square's lamp post at doc 80's lampPost class (1.40 L, 42 px), its lantern hung at the top. */
    lampPost(x, z, height = 42) {
        const wood = this.m(0x7a4e2c);
        this.box(this.m(0x8a7a66), x - 4, x + 4, 0, 3, z - 4, z + 4);
        this.box(wood, x - 2, x + 2, 0, height, z - 2, z + 2);
        this.box(wood, x - 3, x + 3, height, height + 3, z - 3, z + 3);
        return this.lantern(x, height - 6, z + 4.5, 6, 58);
    }

    /** A straight stair going down to the north from (zTop, ground) to (zBottom, -depth). */
    stairNorth({ x0, x1, zTop, zBottom, depth, steps, stone = 0xe6d6ac }) {
        const run = (zTop - zBottom) / steps;
        const rise = depth / steps;
        for (let i = 0; i < steps; i++) {
            const top = -(i + 1) * rise;
            const colour = depthShade(stone, -top);
            this.box(this.m(colour.getHex()), x0, x1, -depth - 6, top, zTop - (i + 1) * run, zTop - i * run);
        }
        return { run, rise };
    }

    /** A rim slab, flush just above the painted ground. */
    slab(x0, x1, z0, z1, color = 0xd6c59c, h = 1.5) {
        return this.box(this.m(color), x0, x1, 0, h, z0, z1, { cast: false });
    }

    /** The banner of the Lampkeepers: navy cloth, the lamp mark in gold, facing south. */
    banner(x0, x1, y0, y1, z, texture) {
        const cloth = new THREE.MeshStandardMaterial({ map: texture, roughness: 1, metalness: 0 });
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, y1 - y0), cloth);
        mesh.position.set((x0 + x1) / 2, (y0 + y1) / 2, z);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.model.add(mesh);
        this.box(this.m(0x6b4a2a), x0 - 2, x1 + 2, y1, y1 + 2, z - 1.5, z + 0.5);
        return mesh;
    }

    /**
     * The ground holdout round the site, under the dome too, minus `holes`
     * (painting rects, not overlapping in z): the painting shows through it,
     * and everything under the ground is hidden except where a hole opens.
     */
    groundHoldout(holes = []) {
        const ho = holdoutMat();
        const X0 = 500, X1 = 820, Z0 = 360, Z1 = 720;
        const sorted = [...holes].sort((a, b) => a.z0 - b.z0);
        let z = Z0;
        for (const h of sorted) {
            if (h.z0 > z) this.box(ho, X0, X1, -1, 0, z, h.z0, { holdout: 'ground' });
            this.box(ho, X0, h.x0, -1, 0, h.z0, h.z1, { holdout: 'ground' });
            this.box(ho, h.x1, X1, -1, 0, h.z0, h.z1, { holdout: 'ground' });
            z = h.z1;
        }
        if (z < Z1) this.box(ho, X0, X1, -1, 0, z, Z1, { holdout: 'ground' });
    }

    /**
     * The dome's front wall as a holdout, from the ground up (with an
     * optional door cut), so what stands behind it hides. Under the ground
     * the ground holdout does that job: a wall going down would also hide a
     * tunnel seen through its own mouth.
     */
    wallHoldout(arch = null) {
        const ho = holdoutMat();
        const z0 = SITE.wallZ - 8, z1 = SITE.wallZ;
        if (!arch) {
            this.box(ho, SITE.domeX0 - 10, SITE.domeX1 + 10, 0, 140, z0, z1, { holdout: 'wall' });
            return;
        }
        this.box(ho, SITE.domeX0 - 10, arch.x0, 0, 140, z0, z1, { holdout: 'wall' });
        this.box(ho, arch.x1, SITE.domeX1 + 10, 0, 140, z0, z1, { holdout: 'wall' });
        this.box(ho, arch.x0, arch.x1, arch.top, 140, z0, z1, { holdout: 'wall' });
    }
}

/** The Lampkeepers' mark, drawn in code (owned): a lamp with its flame, in a ring. */
export function lampMarkTexture(field = '#24365e', ink = '#f2c14e', w = 64, h = 96) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext('2d');
    g.fillStyle = field;
    g.fillRect(0, 0, w, h);
    // A swallowtail hem.
    g.fillStyle = '#00000000';
    g.globalCompositeOperation = 'destination-out';
    g.beginPath();
    g.moveTo(w * 0.5, h * 0.86);
    g.lineTo(0, h);
    g.lineTo(w, h);
    g.closePath();
    g.fill();
    g.globalCompositeOperation = 'source-over';
    g.strokeStyle = ink;
    g.fillStyle = ink;
    g.lineWidth = w * 0.06;
    const cx = w / 2, cy = h * 0.4, r = w * 0.32;
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.stroke();
    // The lamp: a bulb, its cap and a flame drop.
    g.beginPath();
    g.ellipse(cx, cy + r * 0.25, r * 0.42, r * 0.36, 0, 0, Math.PI * 2);
    g.fill();
    g.fillRect(cx - r * 0.3, cy + r * 0.52, r * 0.6, r * 0.2);
    g.beginPath();
    g.moveTo(cx, cy - r * 0.78);
    g.quadraticCurveTo(cx + r * 0.32, cy - r * 0.2, cx, cy - r * 0.02);
    g.quadraticCurveTo(cx - r * 0.32, cy - r * 0.2, cx, cy - r * 0.78);
    g.fill();
    g.fillRect(w * 0.08, h * 0.04, w * 0.84, h * 0.025);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.magFilter = THREE.NearestFilter;
    return texture;
}

/**
 * Concept A, "The lit door": the smallest change. The dome becomes the
 * stairhouse: its door is opened to two cells and a half and two tall,
 * a stair goes down inside it, and its back wall is lit. Xatu's enclosure
 * becomes a stone apron with a lamp post at each front corner, and the
 * Lampkeepers' banner hangs over the door.
 */
function conceptA(kit, mark) {
    const ax0 = 630, ax1 = 667, archTop = 44;
    const { enclosure: e } = SITE;
    kit.groundHoldout([{ x0: ax0, x1: ax1, z0: SITE.wallZ - 48, z1: SITE.wallZ - 12 }]);
    kit.wallHoldout({ x0: ax0, x1: ax1, top: archTop });
    // The apron over Xatu's enclosure, and a threshold step at the door.
    kit.slab(e.x0, e.x1, e.z0, e.z1, 0xd9c89e);
    kit.slab(e.x0 + 4, e.x1 - 4, e.z0 + 4, e.z1 - 4, 0xe4d4aa, 2);
    kit.box(kit.m(0xc8b48a), ax0 - 4, ax1 + 4, 0, 3, SITE.wallZ, SITE.wallZ + 6);
    // Inside the door: a short landing, the stair down, and the lit back wall.
    const inside = kit.m(0x3a2a20);
    kit.box(kit.m(0xd2c098), ax0, ax1, -2, 0.6, SITE.wallZ - 12, SITE.wallZ);
    kit.stairNorth({ x0: ax0, x1: ax1, zTop: SITE.wallZ - 12, zBottom: SITE.wallZ - 46, depth: 40, steps: 8 });
    kit.box(inside, ax0 - 8, ax0, -48, archTop + 10, SITE.wallZ - 60, SITE.wallZ - 8);
    kit.box(inside, ax1, ax1 + 8, -48, archTop + 10, SITE.wallZ - 60, SITE.wallZ - 8);
    // The opened door's stone surround, standing proud of the dome's wall.
    const frame = kit.m(0xe8d8b0);
    kit.box(frame, ax0 - 6, ax0, 0, archTop + 6, SITE.wallZ, SITE.wallZ + 4);
    kit.box(frame, ax1, ax1 + 6, 0, archTop + 6, SITE.wallZ, SITE.wallZ + 4);
    kit.box(frame, ax0 - 8, ax1 + 8, archTop, archTop + 7, SITE.wallZ, SITE.wallZ + 5);
    kit.box(kit.m(0x5a4030), ax0 - 8, ax1 + 8, -48, archTop + 20, SITE.wallZ - 66, SITE.wallZ - 46);
    kit.lantern(ax0 + 5, 14, SITE.wallZ - 44, 5, 30, 0.8);
    kit.lantern(ax1 - 5, 14, SITE.wallZ - 44, 5, 30, 0.8);
    kit.lantern((ax0 + ax1) / 2, -18, SITE.wallZ - 44, 5, 26, 0.6);
    // Sconces either side of the door, on the dome's wall.
    kit.lantern(ax0 - 7, 24, SITE.wallZ + 2, 5, 34);
    kit.lantern(ax1 + 7, 24, SITE.wallZ + 2, 5, 34);
    // The banner over the door, and the two lamp posts at the apron's front.
    kit.banner(637, 660, archTop + 4, archTop + 30, SITE.wallZ + 1.5, mark);
    kit.lampPost(e.x0 + 5, e.z1 - 5);
    kit.lampPost(e.x1 - 5, e.z1 - 5);
    return { stairFoot: { x: (ax0 + ax1) / 2, z: SITE.wallZ - 46, depth: 40, width: ax1 - ax0 } };
}

/**
 * The open stairwell B and C share. The head is a paved apron along the
 * dome's front (the hole's own threshold, reached from either side), and the
 * stair goes down from it to the SOUTH, toward the player's side of the
 * screen, into a tunnel under the near rim. That way round is what the
 * square's projection can show: a stair going down AWAY from the viewer
 * folds onto itself on screen (each step's run and rise cancel, the first
 * blockouts showed a dark box), while one coming toward the viewer spreads
 * its treads out, and its lower steps go under the near rim into the dark.
 */
function openStair(kit, { x0, x1, zSouth, depth, steps, rim = 8 }) {
    const zApron = SITE.wallZ;
    const zHead = SITE.wallZ + 18;
    const run = (zSouth - zHead) / steps;
    const rise = depth / steps;
    kit.groundHoldout([{ x0, x1, z0: zHead, z1: zSouth }]);
    kit.wallHoldout();
    for (let i = 0; i < steps; i++) {
        const top = -(i + 1) * rise;
        const colour = depthShade(0xe6d6ac, -top, 0.28, depth);
        kit.box(kit.m(colour.getHex()), x0, x1, -depth - 8, top, zHead + i * run, zHead + (i + 1) * run);
    }
    // Under the near rim: the tunnel's floor and its dark, going south.
    kit.box(kit.m(0x2a2018), x0, x1, -depth - 8, -depth, zSouth, zSouth + 60);
    const stone = kit.m(0xcdb88e);
    kit.box(stone, x0 - rim, x0, -depth - 8, 1.5, zHead, zSouth + rim);
    kit.box(stone, x1, x1 + rim, -depth - 8, 1.5, zHead, zSouth + rim);
    kit.box(kit.m(0xd8c6a0), x0, x1, -depth + 40, 1.5, zSouth, zSouth + rim);
    // The apron: paving along the dome's front, over Xatu's enclosure, both ends open.
    kit.slab(SITE.domeX0 + 1, SITE.domeX1 + 10, zApron, zHead, 0xe4d4aa, 2);
    // The head's own wall: the first riser, under the apron's edge.
    kit.box(kit.m(0xd2be92), x0, x1, -depth - 8, 2, zHead - 6, zHead);
    const cx = (x0 + x1) / 2;
    kit.lantern(cx, -depth + 14, zSouth - 6, 4, 30, 0.8);
    return { zHead, zSouth, cx, run, rise };
}

/**
 * Concept B, "The grand stair": an open stairwell four cells wide cut into
 * Xatu's enclosure, going down to the south from an apron at the dome's
 * door. A low stone balustrade runs along both sides with a lamp post at
 * each end, and a hanging sign with the Lampkeepers' mark stands at the
 * apron's east end, toward Ampharos's desk.
 */
function conceptB(kit, mark) {
    const x0 = 616, x1 = 680, zSouth = 552, depth = 48;
    const { zHead, cx } = openStair(kit, { x0, x1, zSouth, depth, steps: 8 });
    const rail = kit.m(0xe0cfa6);
    // Balustrade: low walls on the rim, doc 80's fence class (0.45 L, 13 px).
    kit.box(rail, x0 - 8, x0 - 1, 0, 13, zHead, zSouth + 8);
    kit.box(rail, x1 + 1, x1 + 8, 0, 13, zHead, zSouth + 8);
    kit.box(rail, x0 - 8, x1 + 8, 0, 13, zSouth + 1, zSouth + 8);
    kit.box(kit.m(0xeee0bc), x0 - 9, x0, 13, 15, zHead, zSouth + 9);
    kit.box(kit.m(0xeee0bc), x1, x1 + 9, 13, 15, zHead, zSouth + 9);
    kit.box(kit.m(0xeee0bc), x0 - 9, x1 + 9, 13, 15, zSouth, zSouth + 9);
    // Four lamp posts on the balustrade's corners.
    for (const [x, z] of [[x0 - 4, zHead + 3], [x1 + 4, zHead + 3], [x0 - 4, zSouth + 4], [x1 + 4, zSouth + 4]]) {
        const wood = kit.m(0x7a4e2c);
        kit.box(wood, x - 2.5, x + 2.5, 15, 44, z - 2.5, z + 2.5);
        kit.box(wood, x - 3.5, x + 3.5, 44, 47, z - 3.5, z + 3.5);
        kit.lantern(x, 38, z + 5, 6, 60);
    }
    // The sign at the apron's east end: a post, an arm reaching west, the board with the mark.
    const sx = x1 + 22;
    kit.box(kit.m(0x6b4426), sx - 2, sx + 2, 0, 52, zHead - 6, zHead - 2);
    kit.box(kit.m(0x6b4426), sx - 20, sx + 2, 48, 51, zHead - 6, zHead - 2);
    kit.banner(sx - 18, sx - 4, 24, 46, zHead - 1, mark);
    return { stairFoot: { x: cx, z: zSouth, depth, width: x1 - x0 } };
}

/**
 * Concept C, "The lamp arch": the same stairwell, a cell wider, framed by a
 * stone arch standing on the apron over the stair head with the guild's
 * lamp on top (Ampharos's tail light, the Lampkeepers' whole idea), the mark
 * on a banner down each pillar, and a footlight at every step going down.
 */
function conceptC(kit, mark) {
    const x0 = 612, x1 = 684, zSouth = 556, depth = 52;
    const { zHead, cx, run, rise } = openStair(kit, { x0, x1, zSouth, depth, steps: 8, rim: 6 });
    // A plain curb rim, no rail: the arch is the mark.
    kit.box(kit.m(0xe4d4aa), x0 - 6, x0, 0, 4, zHead, zSouth + 6);
    kit.box(kit.m(0xe4d4aa), x1, x1 + 6, 0, 4, zHead, zSouth + 6);
    kit.box(kit.m(0xeadab2), x0 - 6, x1 + 6, 0, 4, zSouth, zSouth + 6);
    // The arch: two pillars on the apron either side of the stair head and a lintel, doc 80's landform (2.2 L to its top).
    const stone = kit.m(0xeedfba);
    const pz0 = zHead - 8, pz1 = zHead + 2;
    kit.box(stone, x0 - 12, x0 + 2, 0, 58, pz0, pz1);
    kit.box(stone, x1 - 2, x1 + 12, 0, 58, pz0, pz1);
    kit.box(kit.m(0xdac9a0), x0 - 14, x0 + 4, 0, 5, pz0 - 2, pz1 + 2);
    kit.box(kit.m(0xdac9a0), x1 - 4, x1 + 14, 0, 5, pz0 - 2, pz1 + 2);
    kit.box(stone, x0 - 14, x1 + 14, 58, 66, pz0 - 1, pz1 + 1);
    kit.box(kit.m(0xd0bd94), x0 - 6, x1 + 6, 66, 70, pz0, pz1);
    // The lamp on top: a brass cradle and a glowing orb.
    const zNorth = (pz0 + pz1) / 2;
    kit.box(kit.m(0x9a7a3a), cx - 6, cx + 6, 70, 74, zNorth - 4, zNorth + 4);
    const orbMat = mat(0x803010, { emissive: new THREE.Color(0xff8a40), emissiveIntensity: 2.6 });
    const orb = new THREE.Mesh(new THREE.SphereGeometry(7, 20, 14), orbMat);
    orb.position.set(cx, 81, zNorth);
    kit.model.add(orb);
    kit.lights.push({ x: cx * PX, y: 81 * PX, z: zNorth * PX, color: 0xffa060, radius: 110, strength: 1.3, lamp: orb });
    // Banners down each pillar's face.
    kit.banner(x0 - 11, x0 + 1, 24, 54, pz1 + 0.6, mark);
    kit.banner(x1 - 1, x1 + 11, 24, 54, pz1 + 0.6, mark);
    // Footlights: a small lamp set in each side wall at every step going down.
    for (let i = 0; i < 8; i++) {
        const z = zHead + (i + 0.5) * run, y = -(i + 1) * rise + 3;
        kit.lantern(x0 + 2, y, z, 3, 20, 0.55);
        kit.lantern(x1 - 2, y, z, 3, 20, 0.55);
    }
    return { stairFoot: { x: cx, z: zSouth, depth, width: x1 - x0 } };
}

/**
 * The stairs' foot in the guild hall (doc 87 §3.2: whether the painted
 * ladder alcove is the foot is the design's call; every concept says yes).
 * The hall's painting (`GUILD_HALL_IMAGE`) is 1:1 in its own pixels, so the
 * flight is authored there: it rises to the north out of the ladder's
 * alcove (x 306–360 on the painting, its floor at y ~178), where the tunnel
 * from the square comes in. Each concept dresses the foot its own way.
 */
function hallFlight(kit, id, mark) {
    const x0 = 314, x1 = 348, zFoot = 182, zTop = 112, rise = 58, steps = 10;
    const run = (zFoot - zTop) / steps;
    for (let i = 0; i < steps; i++) {
        const top = (i + 1) * (rise / steps);
        const colour = depthShade(0xe6d6ac, (i + 1) * (rise / steps) * 0.9, 0.45, rise);
        kit.box(kit.m(colour.getHex()), x0, x1, 0, top, zFoot - (i + 1) * run, zFoot - i * run);
    }
    const brick = kit.m(0xc0703c);
    kit.box(brick, x0 - 8, x0, 0, rise + 34, zTop - 14, zFoot);
    kit.box(brick, x1, x1 + 8, 0, rise + 34, zTop - 14, zFoot);
    kit.box(kit.m(0x2a1d16), x0, x1, rise, rise + 34, zTop - 14, zTop - 6);
    kit.box(kit.m(0xa65a2c), x0 - 10, x1 + 10, rise + 34, rise + 40, zTop - 16, zTop - 2);
    const cx = (x0 + x1) / 2;
    if (id === 'A') {
        kit.lantern(x0 - 4, 30, zFoot + 3, 5, 40);
        kit.lantern(x1 + 4, 30, zFoot + 3, 5, 40);
        kit.lantern(cx, rise + 18, zTop - 4, 5, 30, 0.8);
    } else if (id === 'B') {
        for (const x of [x0 - 12, x1 + 12]) {
            kit.box(kit.m(0x7a4e2c), x - 2.5, x + 2.5, 0, 40, zFoot - 2.5, zFoot + 2.5);
            kit.lantern(x, 34, zFoot + 5, 6, 56);
        }
        kit.lantern(cx, 28, zFoot - 36, 4, 26, 0.7);
        kit.banner(cx - 8, cx + 8, rise + 8, rise + 30, zTop - 5, mark);
    } else {
        for (let i = 1; i < steps; i += 2) {
            const z = zFoot - (i + 0.5) * run, y = (i + 1) * (rise / steps) + 3;
            kit.lantern(x0 + 2, y, z, 3, 20, 0.55);
            kit.lantern(x1 - 2, y, z, 3, 20, 0.55);
        }
        kit.banner(x0 - 9, x0 - 1, 16, 48, zFoot + 0.6, mark);
        kit.banner(x1 + 1, x1 + 9, 16, 48, zFoot + 0.6, mark);
        kit.lights.push({ x: cx * PX, y: (rise + 30) * PX, z: (zTop - 8) * PX, color: 0xffa060, radius: 60, strength: 0.9 });
    }
    return { foot: { x: cx, z: zFoot } };
}

/** The stairs' foot in the hall, for a concept. */
export function buildHallFlight(id) {
    const kit = new Kit();
    const info = hallFlight(kit, id, lampMarkTexture());
    return { group: kit.root, lights: kit.lights, model: kit.model, ...info };
}

export const CONCEPTS = {
    A: { name: 'The lit door', build: conceptA },
    B: { name: 'The grand stair', build: conceptB },
    C: { name: 'The lamp arch', build: conceptC },
};

/** Build a concept: its group (world units), its night lights and its stair foot. */
export function buildConcept(id) {
    const kit = new Kit();
    const mark = lampMarkTexture();
    const info = CONCEPTS[id].build(kit, mark);
    return { group: kit.root, lights: kit.lights, model: kit.model, ...info };
}

/**
 * The square's own camera: the painting's projection. Ground x and the
 * painting's y map 1:1 to the screen, and a height rises `k` screen px per
 * px (k = 1: a vertical face is drawn at its full height, as the painting
 * draws its houses). Depth is the height: on one screen ray a higher point
 * is always nearer (it is also further south), so a z-buffer on height
 * alone orders the oblique view correctly. Bounds are painting px.
 */
export function squareCamera(x0, x1, sy0, sy1, k = 1) {
    const camera = new THREE.Camera();
    const w = (x1 - x0) * PX, h = (sy1 - sy0) * PX;
    const ax = x0 * PX, ay = sy0 * PX;
    const yMin = -4, yMax = 6;
    // ndc.x = 2(x - ax)/w - 1; ndc.y = 1 - 2((z - k y) - ay)/h; ndc.z = 1 - 2(y - yMin)/(yMax - yMin)
    camera.projectionMatrix.set(
        2 / w, 0, 0, -2 * ax / w - 1,
        0, (2 * k) / h, -2 / h, 1 + (2 * ay) / h,
        0, -2 / (yMax - yMin), 0, 1 + (2 * yMin) / (yMax - yMin),
        0, 0, 0, 1,
    );
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    camera.isOrthographicCamera = true;
    return camera;
}

/**
 * Stand a concept on its own ground rather than over the painting (the 3D
 * views): the ground holdout becomes the square's grass, the dome's wall
 * holdout its plaster, and a shell stands in for the dome's body, open at
 * the front where the wall is. A grey post 1 L tall (Pikachu, 30 px) stands
 * at the stair head as the ruler.
 */
export function addContext(built, rulerAt) {
    const grass = mat(0x7cbf4a);
    const plaster = mat(0xe2c9a0);
    built.model.traverse(o => {
        if (!o.userData?.holdout) return;
        o.material = o.userData.holdout === 'wall' ? plaster : grass;
        o.renderOrder = 0;
        if (o.userData.holdout === 'wall') {
            // The holdout stands as tall as the painted dome; the stand-in wall stops at the shell's eave.
            const h = o.geometry.parameters.height;
            const bottom = o.position.y - h / 2;
            const top = Math.min(o.position.y + h / 2, 62);
            if (top <= bottom) o.visible = false;
            else {
                o.scale.y = (top - bottom) / h;
                o.position.y = (top + bottom) / 2;
            }
            o.castShadow = true;
        }
        o.receiveShadow = true;
    });
    const r = (SITE.domeX1 - SITE.domeX0) / 2;
    const cx = (SITE.domeX0 + SITE.domeX1) / 2;
    const shell = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 62, 32, 1, true, 0.62, Math.PI * 2 - 1.24), plaster);
    shell.material = mat(0xe8c79a, { side: THREE.DoubleSide });
    shell.position.set(cx, 31, SITE.wallZ - r + 8);
    shell.castShadow = true;
    built.model.add(shell);
    const roof = new THREE.Mesh(new THREE.SphereGeometry(r + 4, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), mat(0xd9786a));
    roof.position.set(cx, 62, SITE.wallZ - r + 8);
    roof.castShadow = true;
    built.model.add(roof);
    if (rulerAt) {
        const ruler = new THREE.Mesh(new THREE.CylinderGeometry(7, 8, 30, 12), mat(0x9a9a9a));
        ruler.position.set(rulerAt.x, 15, rulerAt.z);
        ruler.castShadow = true;
        built.model.add(ruler);
    }
}
