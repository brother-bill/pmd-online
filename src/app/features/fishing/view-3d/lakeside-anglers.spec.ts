import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BALANCE } from '../../../shared/config/balance.config';
import { HOME_3D } from '../../../shared/config/home-3d.config';
import { getPMDSpriteInfo } from '../../../shared/lib/pokemon-data';
import type { PmdBillboard } from '../../../shared/lib/three/pmd-billboard';
import type { SheetImage } from '../../../shared/lib/three/pmd-sprite-sheets';
import { FISHING_3D as F } from '../config/fishing-3d.config';
import type { AnglerPhase } from '../lib/pier/lake-phase';
import type { PierAngler, PierCatch, PierPeer } from '../lib/pier/pier-anglers';
import { PIER_PLACES } from '../lib/pier/pier-places';
import { pierBobberRest, pierFeet } from './lake-pier';
import { LakesideAnglers } from './lakeside-anglers';

/**
 * Everyone else on the shared pier, drawn (doc 108 §4, §8): each phase as
 * it looks, whose picture loads when, and what is freed. The CDN here
 * answers only when a test says so.
 */

const SPECIES = ['Pikachu', 'Charmander', 'Squirtle', 'Bulbasaur', 'Eevee', 'Meowth', 'Psyduck', 'Machop', 'Geodude', 'Slowpoke', 'Gastly', 'Cubone'];
const FRAME = 48;
const dex = (species: string): string => getPMDSpriteInfo(species).spriteId;

const VARIANTS: Record<string, string> = { '0000': 'Normal', '0000/0001': 'Shiny', '0001': 'Altcolor', '0001/0001': 'Altcolor_Shiny' };

function cdn() {
    /** Manifests asked for, by dex number, oldest first; each waits for `answer`. */
    const waiting: { id: string; answer: (ok?: boolean) => void }[] = [];
    const asked: string[] = [];
    const files: string[] = [];
    let auto = false;
    const animation = (name: string, wide: number) => ({
        frame_width: wide,
        frame_height: FRAME,
        frame_count: 2,
        durations: [30, 30],
        files: { Anim: { image: `${name}.png`, json: `${name}.json` } },
    });
    const manifest = (id: string) => ({
        default_variant: '0000',
        variants: Object.fromEntries(
            Object.entries(VARIANTS).map(([path, name]) => [
                path,
                // A very wide Pokémon: three tiles.
                { metadata: { id: path, name, path }, animations: Object.fromEntries(['Idle', 'Throw', 'Hop', 'Dance', 'Nod'].map(n => [n, animation(n, id === dex('Milotic') ? 72 : 32)])) },
            ]),
        ),
    });
    const fetchJson = (url: string): Promise<unknown> => {
        const [, id, ...rest] = url.split('/');
        if (rest.at(-1) !== 'manifest.json') {
            files.push(url);
            const frames = Object.fromEntries(
                [0, 1].flatMap(f => Array.from({ length: 8 }, (_, row) => [`A_00${row}_00${f}.png`, { frame: { x: f * 32, y: row * FRAME, w: 32, h: FRAME } }])),
            );
            return Promise.resolve({ frames });
        }
        asked.push(id);
        if (auto) return Promise.resolve(manifest(id));
        return new Promise((resolve, reject) => {
            waiting.push({ id, answer: (ok = true) => (ok ? resolve(manifest(id)) : reject(new Error('404'))) });
        });
    };
    const loadImage = async (): Promise<SheetImage> => ({ width: 64, height: FRAME * 8 }) as unknown as SheetImage;
    return {
        asked,
        files,
        waiting,
        options: { resolveUrl: (rel: string) => rel, fetchJson, loadImage, readPixels: () => null },
        /** From here on every picture answers at once. */
        answerAll(): void {
            auto = true;
            for (const { answer } of waiting.splice(0)) answer();
        },
        next(ok = true): void {
            waiting.shift()!.answer(ok);
        },
    };
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

function angler(index: number, phase: AnglerPhase = 'rest', extra: Partial<Omit<PierAngler, 'peer'>> & { peer?: Partial<PierPeer> } = {}): PierAngler {
    const { peer, ...rest } = extra;
    return {
        arrival: index,
        party: false,
        phase,
        held: null,
        heldUntil: 0,
        place: PIER_PLACES[index],
        ...rest,
        peer: {
            peerId: `p${index}`, name: `Team ${index}`, species: SPECIES[index % SPECIES.length], badge: '',
            floor: 0, hp: 1, maxHp: 1, x: 0, y: 0, location: 'south', lastSeen: 0, ...peer,
        },
    };
}

/** What the drawn pier holds, read off its scene graph and its own members. */
interface Inside {
    actors: { billboards(): { id: string; billboard: PmdBillboard }[] };
    stands: Map<number, { held: { billboard: PmdBillboard | null } | null }>;
    pool: { size: number };
}

let live: LakesideAnglers[] = [];

function pier(opts: { reduced?: boolean; drawn?: number; open?: boolean } = {}) {
    const net = cdn();
    const anglers = new LakesideAnglers({ ...net.options, reducedMotion: opts.reduced ?? false, drawn: opts.drawn ?? PIER_PLACES.length });
    live.push(anglers);
    if (opts.open ?? true) anglers.open();
    const camera = new THREE.PerspectiveCamera(F.cameraFovDeg, 16 / 9, F.cameraNear, F.cameraFar);
    camera.position.set(0, 6, 14);
    camera.lookAt(0, 0.5, -3);
    const view = { camera, viewportPx: new THREE.Vector2(1280, 720), tint: new THREE.Color(1, 1, 1), worldPerTexel: F.worldPerTexel };
    const inside = anglers as unknown as Inside;
    const draw = (now: number) => anglers.update(now, view, 0);
    /** Everything asked for is in, and drawn once at `now`. */
    const stand = async (now: number) => {
        net.answerAll();
        for (let i = 0; i < 12; i++) {
            draw(now);
            await settle();
        }
        draw(now);
    };
    const mesh = <T extends THREE.Object3D = THREE.InstancedMesh>(name: string): T => anglers.group.getObjectByName(name) as T;
    const point = (name: string, i = 0): THREE.Vector3 => {
        const matrix = new THREE.Matrix4();
        mesh(name).getMatrixAt(i, matrix);
        return new THREE.Vector3().setFromMatrixPosition(matrix);
    };
    const body = (arrival: number): PmdBillboard | undefined => inside.actors.billboards().find(({ id }) => id === String(arrival))?.billboard;
    const held = (arrival: number): PmdBillboard | null => inside.stands.get(arrival)?.held?.billboard ?? null;
    const anchor = (billboard: PmdBillboard): THREE.Vector3 => (billboard.mesh.material as THREE.ShaderMaterial).uniforms['uAnchor'].value;
    return { net, anglers, camera, draw, stand, mesh, point, body, held, anchor, inside };
}

const caught = (species: string, shiny = false): PierCatch => ({ species, tier: 'common', shiny });
const shownMeshes = (root: THREE.Object3D): number => {
    let n = 0;
    root.traverseVisible(object => {
        if ((object as THREE.Mesh).isMesh || (object as THREE.Line).isLine) n++;
    });
    return n;
};

beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(() => {
    for (const anglers of live) anglers.dispose();
    live = [];
    vi.restoreAllMocks();
});

describe('LakesideAnglers — each phase', () => {
    it('stands each at their place, facing the water, their bobber under the rod', async () => {
        const p = pier();
        p.anglers.set([angler(0), angler(1), angler(13)], 0);
        await p.stand(0);
        for (const index of [0, 1, 13]) {
            const feet = pierFeet(PIER_PLACES[index]);
            expect(p.anchor(p.body(index)!).toArray()).toEqual([feet.x, feet.y, feet.z]);
            expect(p.body(index)!.role).toBe('Idle');
            expect(p.body(index)!.facing).toEqual({ x: 0, z: -1 });
        }
        expect(p.mesh('lake-pier-rods').count).toBe(3);
        expect(p.point('lake-pier-bobbers').z).toBeGreaterThan(pierBobberRest(PIER_PLACES[0])[1] + 3);
        expect(p.mesh('lake-pier-marks').visible).toBe(false);
    });

    it('throws the line, then stands while the bobber floats', async () => {
        const p = pier();
        p.anglers.set([angler(0)], 0);
        await p.stand(0);
        p.anglers.set([angler(0, 'line-out')], 1000);
        p.draw(1000 + F.reel.castMs / 2);
        expect(p.body(0)!.role).toBe('Throw');
        const [x, z] = pierBobberRest(PIER_PLACES[0]);
        expect(p.point('lake-pier-bobbers').z).toBeGreaterThan(z + 1);
        expect(p.mesh('lake-pier-splashes').visible).toBe(false);
        p.draw(1000 + F.reel.castMs);
        expect(p.body(0)!.role).toBe('Idle');
        expect(p.point('lake-pier-bobbers').toArray()).toEqual([expect.closeTo(x, 5), expect.closeTo(0, 5), expect.closeTo(z, 5)]);
        // One ring where it came down.
        expect(p.mesh('lake-pier-splashes').count).toBe(1);
        p.draw(1000 + F.reel.castMs + F.reel.ringMs);
        expect(p.mesh('lake-pier-splashes').visible).toBe(false);
    });

    it('shows a "!" overhead and the bobber under for as long as the bite lasts', async () => {
        const p = pier();
        p.anglers.set([angler(0, 'line-out'), angler(1, 'line-out')], 0);
        await p.stand(0);
        p.anglers.set([angler(0, 'line-out'), angler(1, 'bite')], 1000);
        for (const now of [1000, 20_000]) {
            p.draw(now);
            expect(p.mesh('lake-pier-marks').count).toBe(1);
            expect(p.point('lake-pier-marks').x).toBeCloseTo(pierFeet(PIER_PLACES[1]).x, 5);
            expect(p.point('lake-pier-marks').y).toBeGreaterThan(pierFeet(PIER_PLACES[1]).y + 1);
            expect(p.point('lake-pier-bobbers', 1).y).toBeCloseTo(-F.reel.biteDepth, 5);
        }
        p.anglers.set([angler(0, 'line-out'), angler(1, 'reeling')], 21_000);
        p.draw(21_000);
        expect(p.mesh('lake-pier-marks').visible).toBe(false);
    });

    it('holds up what was landed, over their head and facing you, out of the water with a hop', async () => {
        const p = pier();
        p.anglers.set([angler(0, 'reeling')], 0);
        await p.stand(0);
        p.anglers.set([angler(0, 'landed', { held: caught('Magikarp') })], 1000);
        await p.stand(1000);
        const fish = p.held(0)!;
        const feet = pierFeet(PIER_PLACES[0]);
        expect(p.anchor(fish).z).toBeCloseTo(pierBobberRest(PIER_PLACES[0])[1], 5);
        expect(fish.role).toBe('Hop');
        p.draw(1000 + BALANCE.fish3dLeapMs);
        expect(p.anchor(fish).x).toBeCloseTo(feet.x, 5);
        expect(p.anchor(fish).y).toBeGreaterThan(feet.y + 1);
        expect(fish.role).toBe('Idle');
        for (const shown of [fish, p.body(0)!]) {
            expect(shown.facing.z).toBeGreaterThan(0);
            expect(shown.directionName).toMatch(/^down/);
        }
        // Drawn over the one holding it.
        expect(fish.depthNudge).toBeGreaterThan(p.body(0)!.depthNudge);
    });

    it('shows only the splash for an item, and the bobber coming back on a miss', async () => {
        const p = pier();
        p.anglers.set([angler(0, 'reeling'), angler(1, 'reeling')], 0);
        await p.stand(0);
        const asked = p.net.asked.length;
        p.anglers.set([angler(0, 'landed'), angler(1, 'missed')], 1000);
        await p.stand(1000);
        expect(p.held(0)).toBeNull();
        expect(p.net.asked).toHaveLength(asked);
        expect(p.mesh('lake-pier-splashes').count).toBe(1);
        const [, z] = pierBobberRest(PIER_PLACES[1]);
        p.draw(1000 + BALANCE.fish3dReelInMs / 3);
        expect(p.point('lake-pier-bobbers', 1).z).toBeGreaterThan(z + 0.5);
        p.draw(1000 + BALANCE.fish3dReelInMs);
        expect(p.point('lake-pier-bobbers', 1).z).toBeGreaterThan(pierFeet(PIER_PLACES[1]).z - 1.5);
    });

    it('puts another player’s catch away on their next cast, and one still loading never lands', async () => {
        const p = pier();
        p.anglers.set([angler(0, 'reeling'), angler(1, 'reeling')], 0);
        await p.stand(0);
        p.anglers.set([angler(0, 'landed', { held: caught('Magikarp') }), angler(1, 'reeling')], 1000);
        await p.stand(1000);
        const fish = p.held(0)!;
        expect(fish.mesh.parent).toBe(p.anglers.group);
        const pictures = p.inside.pool.size;
        p.anglers.set([angler(0, 'line-out'), angler(1, 'reeling')], 2000);
        expect(fish.mesh.parent).toBeNull();
        expect(p.held(0)).toBeNull();
        // …and its picture with it.
        expect(p.inside.pool.size).toBe(pictures - 1);

        const slow = pier();
        slow.anglers.set([angler(0, 'reeling')], 0);
        slow.draw(0);
        slow.net.next();
        await settle();
        slow.anglers.set([angler(0, 'landed', { held: caught('Magikarp') })], 1000);
        slow.draw(1000);
        expect(slow.net.asked.at(-1)).toBe(dex('Magikarp'));
        slow.anglers.set([angler(0, 'line-out')], 1500);
        await slow.stand(1500);
        expect(slow.anglers.counts()).toMatchObject({ drawn: 1, held: 0, loading: 0 });
        expect(slow.inside.pool.size).toBe(1);
    });

    it('draws a big catch no wider than a place, and nothing for a species with no sprite', async () => {
        const p = pier({ reduced: true });
        const bare = 'Squawkabilly';
        expect(getPMDSpriteInfo(bare).hasSprite).toBe(false);
        p.anglers.set([angler(0, 'reeling'), angler(1, 'reeling')], 0);
        await p.stand(0);
        const asked = p.net.asked.length;
        p.anglers.set([angler(0, 'landed', { held: caught('Milotic') }), angler(1, 'landed', { held: caught(bare) })], 1000);
        await p.stand(1000);
        const { left, right } = p.held(0)!.drawnHalfWidths();
        expect(left + right).toBeCloseTo(F.pier.catchMaxWidth, 5);
        expect(p.held(1)).toBeNull();
        expect(p.net.asked.slice(asked)).toEqual([dex('Milotic')]);
    });

    it('under reduced motion throws nothing, hops nothing and is simply there', async () => {
        const p = pier({ reduced: true });
        p.anglers.set([angler(0)], 0);
        await p.stand(0);
        p.anglers.set([angler(0, 'line-out')], 1000);
        p.draw(1000);
        expect(p.body(0)!.role).toBe('Idle');
        expect(p.point('lake-pier-bobbers').z).toBeCloseTo(pierBobberRest(PIER_PLACES[0])[1], 5);
        p.anglers.set([angler(0, 'reeling')], 2000);
        p.draw(2000);
        const still = p.point('lake-pier-bobbers').toArray();
        p.draw(2033);
        expect(p.point('lake-pier-bobbers').toArray()).toEqual(still);
        p.anglers.set([angler(0, 'landed', { held: caught('Magikarp') })], 3000);
        await p.stand(3000);
        expect(p.held(0)!.role).toBe('Idle');
        expect(p.anchor(p.held(0)!).x).toBeCloseTo(pierFeet(PIER_PLACES[0]).x, 5);
        expect(p.point('lake-pier-bobbers').z).toBeGreaterThan(-5);
    });

    it('neither animates nor draws a sprite that is off screen, and carries on when it is back', async () => {
        const p = pier();
        p.anglers.set([angler(0), angler(48)], 0);
        await p.stand(0);
        const far = p.body(48)!;
        expect(far.mesh.visible).toBe(false);
        expect(p.body(0)!.mesh.visible).toBe(true);
        const update = vi.spyOn(far, 'update');
        p.draw(1000);
        expect(update).not.toHaveBeenCalled();
        const feet = pierFeet(PIER_PLACES[48]);
        p.camera.position.set(feet.x, 4, feet.z + 8);
        p.camera.lookAt(feet.x, feet.y, feet.z);
        p.draw(1033);
        expect(update).toHaveBeenCalledOnce();
        expect(far.mesh.visible).toBe(true);
    });
});

describe('LakesideAnglers — loading', () => {
    it('waits for the lake, then loads the nearest first and four at a time', async () => {
        const p = pier({ open: false });
        // Handed over farthest first.
        const twelve = Array.from({ length: 12 }, (_, i) => angler(11 - i));
        p.anglers.set(twelve, 0);
        p.draw(0);
        expect(p.net.asked).toEqual([]);
        p.anglers.open();
        p.draw(16);
        const nearest = SPECIES.map(dex);
        expect(p.net.asked).toEqual(nearest.slice(0, 4));
        for (let done = 1; done <= 8; done++) {
            p.net.next();
            await settle();
            p.draw(16 + done);
            expect(p.net.asked).toEqual(nearest.slice(0, 4 + done));
            expect(p.anglers.counts()).toMatchObject({ loading: 4, drawn: done });
        }
        await p.stand(100);
        expect(p.anglers.counts()).toEqual({ listed: 12, drawn: 12, held: 0, loading: 0 });
    });

    it('counts a catch among the four, and lets it ahead of the anglers still waiting', async () => {
        const p = pier();
        const list = (held: PierCatch | null) => Array.from({ length: 7 }, (_, i) => (i === 0 && held ? angler(0, 'landed', { held }) : angler(i, 'reeling')));
        p.anglers.set(list(null), 0);
        p.draw(0);
        p.net.next();
        await settle();
        p.anglers.set(list(caught('Magikarp')), 10);
        p.draw(10);
        expect(p.net.asked.slice(4)).toEqual([dex('Magikarp')]);
        expect(p.anglers.counts().loading).toBe(4);
    });

    it('loads only the standing and throwing sheets, in their own coat, form and look, and again when one changes', async () => {
        const p = pier();
        p.net.answerAll();
        p.anglers.set([angler(0, 'rest', { peer: { species: 'Charizard', shiny: 1 } })], 0);
        await p.stand(0);
        const dirs = (from: number) => [...new Set(p.net.files.slice(from).map(url => url.slice(0, url.lastIndexOf('/'))))];
        const names = p.net.files.map(url => url.slice(url.lastIndexOf('/') + 1)).sort();
        expect(names).toEqual(['Idle.json', 'Throw.json']);
        expect(dirs(0)).toEqual(['sprites/0006/0000/0001']);
        const first = p.body(0)!;
        const free = vi.spyOn(first, 'dispose');
        const seen = p.net.files.length;
        // Their look changed at Chansey: the same species, drawn again.
        p.anglers.set([angler(0, 'rest', { peer: { species: 'Bulbasaur', lk: 1 } })], 100);
        await p.stand(100);
        expect(free).toHaveBeenCalled();
        expect(dirs(seen)).toEqual(['sprites/0001/0001']);
        const usual = p.net.files.length;
        const before = p.body(0)!;
        p.anglers.set([angler(0, 'rest', { peer: { species: 'Bulbasaur', lk: 0 } })], 200);
        await p.stand(200);
        expect(p.body(0)).not.toBe(before);
        expect(dirs(usual)).toEqual(['sprites/0001/0000']);
        // The old coat's sheets went with it.
        expect(p.inside.pool.size).toBe(1);
    });

    it('an angler who leaves while loading is never drawn, and holds their turn until the picture answers', async () => {
        const p = pier();
        const five = Array.from({ length: 5 }, (_, i) => angler(i));
        p.anglers.set(five, 0);
        p.draw(0);
        p.anglers.set(five.slice(1), 10);
        p.draw(10);
        expect(p.net.asked).toHaveLength(4);
        p.net.next();
        await settle();
        p.draw(20);
        expect(p.net.asked).toHaveLength(5);
        await p.stand(30);
        expect(p.body(0)).toBeUndefined();
        expect(p.anglers.counts()).toEqual({ listed: 4, drawn: 4, held: 0, loading: 0 });
        expect(p.inside.pool.size).toBe(4);
    });

    it('asks again for a picture that failed, after the wait, and lets the next one through meanwhile', async () => {
        const p = pier();
        p.anglers.set(Array.from({ length: 5 }, (_, i) => angler(i)), 0);
        p.draw(0);
        p.net.next(false);
        await settle();
        p.draw(10);
        expect(p.net.asked).toEqual(SPECIES.slice(0, 5).map(dex));
        await p.stand(20);
        expect(p.anglers.counts().drawn).toBe(4);
        await p.stand(HOME_3D.actorRetryMs + 20);
        expect(p.anglers.counts().drawn).toBe(5);
    });

    it('draws the count the preset asks for, live: fewer frees the far ones, more loads them', async () => {
        const p = pier({ drawn: 24 });
        p.anglers.set(Array.from({ length: 30 }, (_, i) => angler(i, 'line-out')), 0);
        await p.stand(0);
        expect(p.anglers.counts()).toMatchObject({ listed: 30, drawn: 24 });
        p.anglers.setDrawn(12);
        p.draw(10);
        expect(p.anglers.counts().drawn).toBe(12);
        // The arms' tackle and nobody else's.
        expect(p.mesh('lake-pier-rods').count).toBe(12);
        expect(p.mesh('lake-pier-bobbers').count).toBe(12);
        p.anglers.setDrawn(49);
        await p.stand(20);
        expect(p.anglers.counts().drawn).toBe(30);
        expect(p.mesh('lake-pier-rods').count).toBe(30);
    });
});

describe('LakesideAnglers — cost and disposal', () => {
    it('is about one draw call an angler: twelve, and a handful for all their tackle', async () => {
        const p = pier();
        p.anglers.set(Array.from({ length: 12 }, (_, i) => angler(i, 'line-out')), 0);
        await p.stand(0);
        // The sprites, the rods, the bobbers and the lines.
        expect(shownMeshes(p.anglers.group)).toBe(12 + 3);
        p.anglers.set(Array.from({ length: 12 }, (_, i) => angler(i, i % 2 ? 'bite' : 'line-out')), 1000);
        p.draw(1000);
        // …and the marks and the rings while there are any.
        expect(shownMeshes(p.anglers.group)).toBe(12 + 5);
    });

    it('draws nothing at all with nobody there', () => {
        const p = pier();
        p.draw(0);
        expect(shownMeshes(p.anglers.group)).toBe(0);
    });

    it('says when the ground under somebody changed, and where they stand', async () => {
        const p = pier();
        const before = p.anglers.version;
        p.anglers.set([angler(0), angler(14)], 0);
        await p.stand(0);
        expect(p.anglers.version).not.toBe(before);
        const stood = p.anglers.version;
        p.draw(16);
        expect(p.anglers.version).toBe(stood);
        const [arm, shore] = p.anglers.footprints();
        expect(arm).toMatchObject({ ...pierFeet(PIER_PLACES[0]), onDeck: true, actor: true });
        expect(shore).toMatchObject({ onDeck: false });
        expect(arm.w).toBeGreaterThan(0);
        p.anglers.set([angler(0)], 100);
        p.draw(100);
        expect(p.anglers.version).not.toBe(stood);
        expect(p.anglers.footprints()).toHaveLength(1);
    });

    it('frees every sprite, sheet and batch, and one that arrives late', async () => {
        const p = pier();
        p.anglers.set([angler(0, 'landed', { held: null }), angler(1, 'reeling')], 0);
        await p.stand(0);
        p.anglers.set([angler(0), angler(1, 'landed', { held: caught('Magikarp') })], 1000);
        await p.stand(1000);
        const freed: ReturnType<typeof vi.spyOn>[] = [];
        p.anglers.group.traverse(object => {
            const mesh = object as THREE.Mesh;
            if (!mesh.geometry) return;
            freed.push(vi.spyOn(mesh.geometry, 'dispose'), vi.spyOn(mesh.material as THREE.Material, 'dispose'));
        });
        const texture = (p.body(0)!.mesh.material as THREE.ShaderMaterial).uniforms['uMap'].value as THREE.Texture;
        freed.push(vi.spyOn(texture, 'dispose'));
        expect(freed.length).toBeGreaterThan(14);
        p.anglers.dispose();
        for (const spy of freed) expect(spy).toHaveBeenCalled();
        expect(p.inside.pool.size).toBe(0);
        p.draw(2000);
        p.anglers.set([angler(2)], 2000);
        expect(p.anglers.counts().listed).toBe(0);

        const late = pier();
        late.anglers.set([angler(0)], 0);
        late.draw(0);
        late.anglers.dispose();
        late.net.answerAll();
        await settle();
        expect(late.anglers.counts()).toEqual({ listed: 0, drawn: 0, held: 0, loading: 0 });
    });
});

describe('LakesideAnglers — emotes and heads (doc 108 §4)', () => {
    async function dancing(hold: number | 'until-moved', role = 'Dance') {
        const p = pier();
        p.anglers.set([angler(0, 'line-out')], 0);
        await p.stand(0);
        const driver = p.anglers.emoteDriver('0')!;
        await driver.preloadAnimations!([role]);
        driver.playEmote!(role, 'down', hold);
        p.draw(1000);
        return { ...p, driver };
    }

    it('has a body to play on only for an angler who is drawn', async () => {
        const p = pier();
        p.anglers.set([angler(0)], 0);
        expect(p.anglers.emoteDriver('0')).toBeNull();
        await p.stand(0);
        expect(p.anglers.emoteDriver('0')).not.toBeNull();
        expect(p.anglers.emoteDriver('1')).toBeNull();
        p.anglers.set([], 1);
        p.draw(1);
        expect(p.anglers.emoteDriver('0')).toBeNull();
    });

    it('plays a gesture once, until it is ended', async () => {
        const p = await dancing(1200, 'Nod');
        expect(p.body(0)!.role).toBe('Nod');
        // Two frames of half a second, then held on the last.
        p.draw(3100);
        expect(p.body(0)!.frameIndex).toBe(1);
        p.driver.endEmote!('down');
        p.draw(3200);
        expect(p.body(0)!.role).toBe('Idle');
    });

    it('repeats one that goes on, until their line does something', async () => {
        const p = await dancing('until-moved');
        p.draw(2100);
        expect([p.body(0)!.role, p.body(0)!.frameIndex]).toEqual(['Dance', 0]);
        p.draw(2600);
        expect(p.body(0)!.frameIndex).toBe(1);
        p.anglers.set([angler(0, 'bite')], 3000);
        p.draw(3000);
        expect(p.body(0)!.role).toBe('Idle');
    });

    it('starts again when the same emote is sent again', async () => {
        const p = await dancing(1200, 'Nod');
        p.draw(3100);
        expect(p.body(0)!.frameIndex).toBe(1);
        p.driver.playEmote!('Nod', 'down', 1200);
        p.draw(3200);
        expect([p.body(0)!.role, p.body(0)!.frameIndex]).toEqual(['Nod', 0]);
    });

    it('frees an emote’s sheet with its angler', async () => {
        const p = await dancing(1200);
        expect(p.inside.pool.size).toBe(2);
        p.anglers.set([], 2000);
        p.draw(2000);
        expect(p.inside.pool.size).toBe(0);
    });

    it('gives the top of each head in the picture, over the "!" and over a held catch', async () => {
        const p = pier();
        p.anglers.set([angler(0, 'line-out'), angler(1, 'line-out')], 0);
        await p.stand(0);
        const tops = () => {
            const out = new Map<string, number>();
            p.anglers.eachHead(p.camera, (id, top) => out.set(id, top.y));
            return out;
        };
        const standing = tops();
        expect([...standing.keys()].sort()).toEqual(['0', '1']);
        expect(standing.get('0')).toBeGreaterThan(pierFeet(PIER_PLACES[0]).y);
        p.anglers.set([angler(0, 'bite'), angler(1, 'landed', { held: caught('Magikarp') })], 1000);
        await p.stand(1000);
        p.draw(5000);
        expect(tops().get('0')).toBeGreaterThan(standing.get('0')!);
        expect(tops().get('1')).toBeGreaterThan(tops().get('0')!);
        p.camera.lookAt(0, 0.5, 60);
        p.draw(5100);
        expect(tops().size).toBe(0);
    });
});
