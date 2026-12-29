import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { OUTLINE_NORMAL } from '../../../../shared/lib/three/object-outline';
import type { PackRoomPart } from './pack-room';
import type { DecorPiece, DecorState } from './pack-room-decor';
import { PackRoomEditor } from './pack-room-editor';
import { PackPieces } from './pack-room-pieces';
import { PackSet } from './pack-room-set';
import { CRAFTING_TABLE_PIECE } from '../../../../shared/config/crafting-table-piece';

const PART: PackRoomPart = { file: 1, col: 0, row: 0 };

function block(name: string, size: readonly [number, number, number], at: readonly [number, number, number], material: THREE.Material): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
    mesh.name = name;
    mesh.position.set(at[0], at[1] + size[1] / 2, at[2]);
    return mesh;
}

/** A bare room to the pack's plot: two walls, a table with a cup on it, a cabinet with a drawer, a picture and a box. */
function room(): THREE.Object3D {
    const paint = new THREE.MeshStandardMaterial({ name: 'paint' });
    const top = new THREE.Group();
    const cabinet = block('R1_Cabinet_1', [0.8, 0.6, 0.4], [1.5, 0, -3.5], paint);
    const drawer = block('R1_Cabinet_1_Drawer_1', [0.6, 0.2, 0.36], [0, -0.1, 0.05], paint);
    cabinet.add(drawer);
    top.add(
        block('R1_Floor_1', [4.8, 0.2, 8.8], [-0.1, -0.2, 0], paint),
        block('R1_Wall_1', [4.8, 3.5, 0.3], [-0.1, 0, -4.25], paint),
        block('R1_Wall_2', [0.3, 3.5, 8.8], [-2.35, 0, 0], paint),
        block('R1_Table_1', [1, 0.7, 0.8], [0, 0, 0], paint),
        block('R1_Cup_1', [0.12, 0.15, 0.12], [0.2, 0.7, 0], paint),
        block('R1_Painting_1', [0.05, 0.6, 0.8], [-2.17, 1.6, 1], paint),
        block('R1_Box_1', [0.5, 0.5, 0.5], [0, 0, 2.5], paint),
        cabinet,
    );
    const root = new THREE.Group();
    root.add(top);
    return root;
}

function start(root: THREE.Object3D = room()) {
    const pack = new PackPieces([{ part: PART, root }]);
    let set = new PackSet(pack.build(pack.first));
    const kept: (readonly DecorPiece[] | null)[] = [];
    let state!: DecorState;
    let pieces: readonly DecorPiece[] = pack.first;
    const editor = new PackRoomEditor({
        set: () => set,
        pieces: () => pack,
        rebuild: next => {
            pieces = next;
            const built = new PackSet(pack.build(next), set);
            built.keep(set);
            set = built;
        },
        azimuth: () => 0,
        onState: next => { state = next; },
        onKeep: next => kept.push(next),
    });
    editor.open(pack.first);
    const id = (name: string): string => pack.first.find(piece => piece.name === name)!.id;
    /** From up and in front, at a point of the room. */
    const ray = (x: number, y: number, z: number): THREE.Raycaster => {
        const from = new THREE.Vector3(x + 1, y + 4, z + 3);
        return new THREE.Raycaster(from, new THREE.Vector3(x, y, z).sub(from).normalize());
    };
    const at = (name: string): DecorPiece => pieces.find(piece => piece.name === name)!;
    const settle = (): void => editor.step(1);
    return { pack, editor, ray, id, at, settle, kept, set: () => set, state: () => state };
}

describe('decorating a room', () => {
    it('keeps the windows\' beams out of the pass that darkens corners', () => {
        expect(start().set().hiddenFromAo().map(({ name }) => name)).toContain('pack-room-sun');
    });

    it('reads how the pack holds each piece up', () => {
        const { pack } = start();
        const of = (name: string) => pack.first.find(piece => piece.name === name)!;
        expect(pack.first).toHaveLength(5);
        expect(of('R1_Cup_1').on).toBe(of('R1_Table_1').id);
        expect(of('R1_Table_1').on).toBeNull();
        expect(pack.ways(of('R1_Painting_1'))).toMatchObject({ mount: 'wall', faces: 90 });
        expect(pack.ways(of('R1_Box_1')).mount).toBe('stand');
    });

    it('only chooses what is clicked, and lets it go at a click on the floor', () => {
        const { editor, ray, at, state, pack, set } = start();
        editor.press(ray(0, 0.7, 0.3));
        expect(state()).toMatchObject({ chosen: 'Table', piece: { file: 1, name: 'R1_Table_1' }, following: false, unsaved: false });
        expect(set().marked).not.toBeNull();
        editor.press(ray(1.2, 0, 1.2));
        expect(state()).toMatchObject({ chosen: null, piece: null });
        expect(at('R1_Table_1')).toEqual(pack.first.find(({ name }) => name === 'R1_Table_1'));
    });

    it('holds a dragged piece by the point it was grabbed at, on the floor and on a wall', () => {
        const { editor, ray, settle, id, set } = start();
        const at = (name: string): DecorPiece => editor.arranged.find(piece => piece.name === name)!;
        const box = at('R1_Box_1');
        const from = ray(0.18, 0.5, 2.68);
        editor.choose(id('R1_Box_1'));
        expect(editor.isOnChosen(from)).toBe(true);
        expect(editor.isOnChosen(ray(1.2, 0, 1.2))).toBe(false);
        editor.grab(from);
        editor.place(from);
        expect(at('R1_Box_1').x).toBeCloseTo(box.x);
        expect(at('R1_Box_1').z).toBeCloseTo(box.z);
        editor.place(ray(0.68, 0.5, 2.98));
        editor.drop();
        settle();
        expect(at('R1_Box_1').x).toBeCloseTo(box.x + 0.5);
        expect(at('R1_Box_1').z).toBeCloseTo(box.z + 0.3);

        // A picture taken near its corner stays under the pointer, and on its wall.
        const look = (y: number, z: number): THREE.Raycaster => new THREE.Raycaster(new THREE.Vector3(1.5, y, z), new THREE.Vector3(-1, 0, 0));
        const before = at('R1_Painting_1');
        editor.choose(id('R1_Painting_1'));
        editor.grab(look(2.1, 1.3));
        editor.place(look(2.1, 1.3));
        expect(at('R1_Painting_1').z).toBeCloseTo(before.z);
        editor.place(look(2.3, 0.3));
        editor.drop();
        settle();
        expect(at('R1_Painting_1').z).toBeCloseTo(before.z - 1);
        expect(at('R1_Painting_1').y).toBeCloseTo(before.y + 0.2);
        expect(at('R1_Painting_1').turn).toBe(before.turn);
        expect(set().boxOf(id('R1_Painting_1')).min.x).toBeGreaterThan(-2.2);
    });

    it('lets a piece lowered from its place go back up to it, however high and tight that was', () => {
        // Hung against the top of the wall, with half of it inside a beam: tighter than any other place may be.
        const root = room();
        const paint = new THREE.MeshStandardMaterial({ name: 'paint' });
        root.children[0].add(block('R1_Painting_2', [0.05, 0.5, 0.8], [-2.17, 3.2, -2], paint), block('R1_Shelf_1', [0.4, 0.3, 1.2], [-2.0, 3.2, -2], paint));
        const { editor, settle, id, state } = start(root);
        const at = (): DecorPiece => editor.arranged.find(piece => piece.name === 'R1_Painting_2')!;
        const home = at();
        const slide = (y: number): void => {
            editor.hold();
            editor.slide({ x: 0, y, z: 0, turn: 0 });
            editor.drop();
            settle();
        };
        editor.choose(id('R1_Painting_2'));
        slide(-0.9);
        expect(at().y).toBeCloseTo(home.y - 0.9);
        slide(0.87);
        expect(at()).toEqual(home);
        expect(state()).toMatchObject({ fits: true, changed: false });
        slide(-0.9);
        for (let i = 0; i < 30; i++) editor.raiseBy(1);
        settle();
        expect(at().y).toBeCloseTo(home.y);
    });

    it('stands nothing on top of a wall', () => {
        const { editor, id } = start();
        const y = (): number => editor.arranged.find(({ name }) => name === 'R1_Box_1')!.y;
        editor.take(id('R1_Box_1'));
        editor.place(new THREE.Raycaster(new THREE.Vector3(0.5, 6, -4.2), new THREE.Vector3(0, -1, 0.01).normalize()));
        expect(y()).toBeLessThan(0.1);
        editor.place(new THREE.Raycaster(new THREE.Vector3(1, 3.4, 0), new THREE.Vector3(-0.2, 0, -1).normalize()));
        expect(y()).toBeLessThan(0.1);
    });

    it('drops a dragged piece at the last place it fitted', () => {
        const { editor, ray, settle, id, state, set } = start();
        const at = (name: string): DecorPiece => editor.arranged.find(piece => piece.name === name)!;
        const from = ray(0, 0.5, 2.5);
        // Ground the house takes.
        vi.spyOn(set(), 'isTaken').mockImplementation((_x, z) => z < 1.8);
        editor.choose(id('R1_Box_1'));
        editor.grab(from);
        editor.place(ray(0.5, 0.5, 2.5));
        const good = at('R1_Box_1');
        expect(state().fits).toBe(true);
        editor.place(ray(0.8, 0.5, 1.4));
        expect(state().fits).toBe(false);
        editor.drop();
        settle();
        expect(at('R1_Box_1')).toMatchObject({ x: good.x, z: good.z });
        expect(state()).toMatchObject({ following: false, fits: true });
    });

    it('keeps nothing until it is saved, and goes back to what was', () => {
        const { editor, at, id, kept, state } = start();
        editor.choose(id('R1_Box_1'));
        editor.nudge(1, 0);
        expect(state().unsaved).toBe(true);
        expect(kept).toEqual([]);
        editor.save();
        expect(kept).toHaveLength(1);
        expect(state()).toMatchObject({ unsaved: false, changed: true });
        const saved = at('R1_Box_1').x;
        editor.nudge(1, 0);
        editor.discard();
        expect(at('R1_Box_1').x).toBeCloseTo(saved);
        expect(state()).toMatchObject({ unsaved: false, canUndo: false, chosen: null });
        expect(kept).toHaveLength(1);
    });

    it('counts the steps from the last save, whichever way they went', () => {
        const { editor, id, state } = start();
        const move = () => {
            editor.choose(id('R1_Box_1'));
            editor.nudge(1, 0);
            editor.choose(null);
        };
        expect(state().edits).toBe(0);
        move();
        move();
        expect(state().edits).toBe(2);
        editor.undo();
        expect(state().edits).toBe(1);
        editor.save();
        expect(state().edits).toBe(0);
        editor.undo();
        expect(state()).toMatchObject({ unsaved: true, edits: 1 });
        editor.discard();
        expect(state()).toMatchObject({ unsaved: false, edits: 0 });
    });

    it('shows another arrangement without changing the room, until it is kept', () => {
        const { editor, at, pack, state } = start();
        const other = pack.first.filter(({ name }) => name === 'R1_Box_1');
        editor.tryOut(other);
        expect(at('R1_Table_1')).toBeUndefined();
        expect(state().trying).toBe(true);
        expect(editor.settled()).toEqual(pack.first);
        editor.reject();
        expect(at('R1_Table_1')).toBeDefined();
        expect(state()).toMatchObject({ trying: false, unsaved: false, canUndo: false });

        // However many were looked at, keeping one is one step to undo.
        editor.tryOut([]);
        editor.tryOut(other);
        editor.accept();
        expect(state()).toMatchObject({ trying: false, unsaved: true, canUndo: true });
        editor.undo();
        expect(at('R1_Table_1')).toBeDefined();
        expect(state()).toMatchObject({ unsaved: false, canUndo: false });
    });

    it('picks a table up with its cup, puts it down elsewhere, and undoes it', () => {
        const { editor, ray, at, settle, kept, state, pack, id } = start();
        editor.take(id('R1_Table_1'));
        expect(state()).toMatchObject({ chosen: 'Table', following: true });
        editor.press(ray(1.2, 0, 1.2));
        expect(state().following).toBe(false);
        settle();
        const table = at('R1_Table_1');
        expect(table.z).toBeGreaterThan(0.8);
        expect(at('R1_Cup_1').x - table.x).toBeCloseTo(0.2);
        expect(at('R1_Cup_1').y).toBeCloseTo(0.7);
        editor.save();
        expect(kept.at(-1)).toHaveLength(5);
        editor.undo();
        expect(at('R1_Table_1')).toEqual(pack.first.find(({ name }) => name === 'R1_Table_1'));
        editor.save();
        expect(kept.at(-1)).toBeNull();
    });

    it('stacks a cup on a box, which carries it from then on', () => {
        const { editor, ray, at, settle, id } = start();
        editor.take(id('R1_Cup_1'));
        editor.press(ray(0.1, 0.5, 2.5));
        settle();
        expect(at('R1_Cup_1')).toMatchObject({ on: id('R1_Box_1') });
        expect(at('R1_Cup_1').y).toBeCloseTo(0.5);
        editor.take(id('R1_Box_1'));
        const before = at('R1_Cup_1').x;
        editor.nudge(1, 0);
        editor.putDown();
        settle();
        expect(at('R1_Cup_1').x).toBeCloseTo(before + 0.1);
    });

    it('lets pieces overlap, and refuses only another one\'s very place', () => {
        const { editor, ray, id, state, settle } = start();
        const at = (name: string): DecorPiece => editor.arranged.find(piece => piece.name === name)!;
        editor.take(id('R1_Box_1'));
        // Half in the table's side.
        editor.place(ray(0.3, 0, 0.45));
        expect(state().fits).toBe(true);
        expect(at('R1_Box_1').y).toBeLessThan(0.1);
        // Over the cup: a box does not balance on it, but stands on the table with it.
        const cup = at('R1_Cup_1');
        editor.place(ray(cup.x - 0.05, 0.85, cup.z + 0.02));
        expect(state().fits).toBe(true);
        expect(at('R1_Box_1')).toMatchObject({ on: id('R1_Table_1') });
        expect(at('R1_Box_1').y).toBeCloseTo(0.7);
        expect(editor.putDown()).toBe(true);
        settle();

        // A second box goes beside the first, or into it, but not where it is.
        const first = at('R1_Box_1');
        editor.add(1, 'R1_Box_1', { x: 1.2, z: 1 });
        const second = (): DecorPiece => editor.arranged.find(({ id: its }) => its === 'R1_Box_1+1')!;
        editor.putDown();
        editor.hold();
        const to = (x: number, z: number): void => editor.slide({ x: x - start0.x, y: first.y - start0.y, z: z - start0.z, turn: 0 });
        const start0 = second();
        to(first.x, first.z);
        expect(second().y).toBeCloseTo(first.y);
        expect(state().fits).toBe(false);
        to(first.x + 0.15, first.z);
        expect(state().fits).toBe(true);
    });

    it('hangs a picture on the other wall, turned to look into the room', () => {
        const { editor, at, settle, id, set } = start();
        editor.take(id('R1_Painting_1'));
        const front = new THREE.Raycaster(new THREE.Vector3(0.5, 2, 0), new THREE.Vector3(0, 0, -1));
        editor.press(front);
        settle();
        expect(at('R1_Painting_1').turn).toBe(270);
        const box = set().boxOf(id('R1_Painting_1'));
        expect(box.max.x - box.min.x).toBeCloseTo(0.8);
        expect(box.min.z).toBeGreaterThanOrEqual(-4.1);
        expect(box.min.z).toBeLessThan(-4.07);
    });

    it('moves a picture along all three axes, off its wall and back', () => {
        const { editor, at, settle, id } = start();
        const home = at('R1_Painting_1');
        editor.choose(id('R1_Painting_1'));
        expect(editor.hold()).toBe(true);
        editor.slide({ x: 1.2, y: -0.4, z: 0.5, turn: 0 });
        expect(editor.fitting).toBe(true);
        editor.drop();
        settle();
        const off = at('R1_Painting_1');
        expect([off.x - home.x, off.y - home.y, off.z - home.z].map(by => by.toFixed(2))).toEqual(['1.20', '-0.40', '0.50']);
        editor.push(-1.2, 0.4, -0.5);
        settle();
        const back = at('R1_Painting_1');
        expect([back.x, back.y, back.z].map(value => value.toFixed(2))).toEqual([home.x, home.y, home.z].map(value => value.toFixed(2)));
    });

    it('builds again after a piece in hand was ringed, which writes into its shape', () => {
        const { editor, at, settle, id, set } = start();
        for (const turn of [1, 2]) {
            editor.take(id('R1_Table_1'));
            (set().marked as THREE.Object3D).traverse(object => {
                const { geometry } = object as THREE.Mesh;
                geometry?.setAttribute(OUTLINE_NORMAL, geometry.getAttribute('normal').clone());
            });
            editor.turn(1);
            editor.putDown();
            settle();
            expect(at('R1_Table_1').turn).toBe(turn * 15);
        }
    });

    it('keeps every piece inside the walls, and nudges finely when asked', () => {
        const { editor, at, settle, id, set } = start();
        editor.take(id('R1_Box_1'));
        for (let i = 0; i < 60; i++) editor.nudge(-1, 0);
        editor.putDown();
        settle();
        expect(set().boxOf(id('R1_Box_1')).min.x).toBeGreaterThanOrEqual(set().inside().minX - 0.05);
        const { x } = at('R1_Box_1');
        editor.fine = true;
        editor.nudge(1, 0);
        settle();
        expect(at('R1_Box_1').x).toBeCloseTo(x + 0.01);
    });

    it('opens a turned cabinet\'s drawer the way the cabinet now looks', () => {
        const { editor, settle, id, set } = start();
        editor.take(id('R1_Cabinet_1'));
        for (let i = 0; i < 6; i++) editor.turn(1);
        editor.putDown();
        settle();
        const reach = (): number => {
            const box = new THREE.Box3();
            set().group.updateMatrixWorld(true);
            set().group.traverse(object => { if (object.name.startsWith('pack-room-R1_Cabinet_1_Drawer')) box.setFromObject(object, true); });
            return box.max.x;
        };
        const shut = reach();
        const box = set().boxOf(id('R1_Cabinet_1'));
        const middle = box.getCenter(new THREE.Vector3());
        // Turned a quarter, its front looks along +x.
        const hit = set().pointedAt(new THREE.Raycaster(new THREE.Vector3(middle.x + 3, 0.3, middle.z), new THREE.Vector3(-1, 0, 0)));
        expect(hit?.use.action()).toBe('open');
        hit!.use.act(hit!.at);
        set().step(1, true);
        expect(reach()).toBeGreaterThan(shut + 0.1);
    });

    it('brings in a copy in hand, and leaves nothing behind when it is not wanted', () => {
        const { editor, settle, kept, state, set } = start();
        editor.add(1, 'R1_Box_1', { x: 1.2, z: 1 });
        expect(state()).toMatchObject({ chosen: 'Box', following: true });
        editor.cancel();
        expect(set().boxOf('R1_Box_1+1').isEmpty()).toBe(true);
        editor.add(1, 'R1_Box_1', { x: 1.2, z: 1 });
        editor.putDown();
        settle();
        editor.save();
        expect(kept.at(-1)).toHaveLength(6);
        editor.startOver();
        editor.save();
        expect(kept.at(-1)).toBeNull();
    });

    it('has a Crafting Table used from in front of it and by a click on it, and nobody else is told', () => {
        const root = room();
        const table = block(CRAFTING_TABLE_PIECE.name, [1.6, 1, 0.8], [0, 0, -2], new THREE.MeshStandardMaterial({ name: 'paint' }));
        table.add(block('Hammer', [0.3, 0.1, 0.1], [0, 0.5, 0], table.material as THREE.Material));
        root.children[0].add(table);
        const { set, id } = start(root);
        const [crafting, switched] = [vi.fn(), vi.fn()];
        Object.assign(set(), { crafting, switched });
        const near = set().inReach({ x: 0, z: -1 }, { x: 0, z: -1 }, 0.95)!;
        expect(near.action()).toBe('craft');
        expect(near.seat).toBeNull();
        expect(near.act({ x: 0, z: -1 })).toBeNull();
        expect(crafting).toHaveBeenCalledOnce();
        expect(set().inReach({ x: 0, z: 1.2 }, { x: 0, z: -1 }, 0.95)?.action()).not.toBe('craft');
        // What lies on it is of it.
        const hit = set().pointedAt(new THREE.Raycaster(new THREE.Vector3(0, 3, -2), new THREE.Vector3(0, -1, 0)));
        expect(hit?.use).toBe(near);
        expect(set().useOf(id(CRAFTING_TABLE_PIECE.name))).toBe(near);
        // Whoever lives there leaves it alone.
        expect(set().things().some(thing => thing.id === id(CRAFTING_TABLE_PIECE.name))).toBe(false);
        expect(switched).not.toHaveBeenCalled();
    });

    it('takes in what someone else turned and opened, as no step of its own', () => {
        const { editor, set, id, settle } = start();
        const heard: [string, boolean][] = [];
        const listen = (): void => { set().switched = (key, on) => heard.push([key, on]); };
        listen();
        const drawer = set().useOf(id('R1_Cabinet_1'))!;
        drawer.act({ x: 0, z: 0 });
        const [[key]] = heard;
        expect(heard).toEqual([[key, true]]);
        set().setSwitches(new Map([[key, false], ['a door of another room', true]]));
        expect(drawer.action()).toBe('open');
        expect(heard).toHaveLength(1);

        const turned = (pieces: readonly DecorPiece[]): readonly DecorPiece[] => pieces.map(piece => (piece.name === 'R1_Box_1' ? { ...piece, turn: 90 } : piece));
        editor.take(id('R1_Box_1'));
        expect(editor.adopt(turned)).toBe(false);
        editor.cancel();
        expect(editor.adopt(turned)).toBe(true);
        settle();
        const box = (): DecorPiece => editor.arranged.find(({ name }) => name === 'R1_Box_1')!;
        expect(box().turn).toBe(90);
        editor.undo();
        expect(box().turn).toBe(90);
    });

    it('lets who lives there look into a drawer, which nobody is told of and nothing keeps', () => {
        const { set, id } = start();
        const switched = vi.fn();
        set().switched = switched;
        const things = set().things();
        // Never a lamp or a tap: only seats, and what opens and shuts.
        expect(things.every(({ seat, ajar }) => (seat === null) === (ajar !== undefined))).toBe(true);
        const drawer = things.find(thing => thing.id === id('R1_Cabinet_1') && thing.ajar)!;
        expect(set().floor.isOpen(drawer.from.x, drawer.from.z)).toBe(true);
        const use = set().useOf(id('R1_Cabinet_1'))!;
        drawer.ajar!(true);
        set().step(1, true);
        expect(use.action()).toBe('close');
        // The player shuts it: as it was, so still nothing to tell.
        use.act({ x: 0, z: 0 });
        expect(use.action()).toBe('open');
        drawer.ajar!(true);
        drawer.ajar!(false);
        expect(use.action()).toBe('open');
        expect(switched).not.toHaveBeenCalled();
        // One the player opened stays as they left it.
        use.act({ x: 0, z: 0 });
        drawer.ajar!(true);
        drawer.ajar!(false);
        expect(use.action()).toBe('close');
        expect(switched).toHaveBeenCalledOnce();
    });
});

describe('moving several pieces as one', () => {
    /** The box and the table, with the cup that stands on it. */
    function several(...names: readonly string[]) {
        const room = start();
        for (const name of names) room.editor.toggle(room.id(name));
        const now = (name: string): DecorPiece => room.editor.arranged.find(piece => piece.name === name)!;
        const apart = (a: string, b: string): number[] => [now(a).x - now(b).x, now(a).y - now(b).y, now(a).z - now(b).z];
        return { ...room, now, apart };
    }

    it('takes pieces in and out, rings each, and one left over is a single piece again', () => {
        const { editor, id, state, set, ray } = several('R1_Table_1', 'R1_Box_1');
        expect(state()).toMatchObject({ count: 2, chosen: null, piece: null, turns: true, unsaved: false });
        expect(set().marked).toHaveLength(2);
        editor.toggle(id('R1_Table_1'));
        expect(state()).toMatchObject({ count: 1, chosen: 'Box' });
        editor.addAll([id('R1_Box_1'), id('R1_Cup_1'), 'gone']);
        expect(state().count).toBe(2);
        editor.toggle(null);
        expect(state().count).toBe(2);
        // A plain press on another chooses that one alone; on the floor, none.
        editor.press(ray(0, 0.7, 0.3));
        expect(state()).toMatchObject({ count: 1, chosen: 'Table' });
        editor.addAll([id('R1_Box_1')]);
        editor.press(ray(1.2, 0, 1.2));
        expect(state()).toMatchObject({ count: 0, chosen: null });
    });

    it('goes as one in one step and one save, and what stands on it comes along once', () => {
        const { editor, now, apart, settle, state, kept, pack } = several('R1_Cup_1', 'R1_Table_1', 'R1_Box_1');
        const [cup, box, x] = [apart('R1_Cup_1', 'R1_Table_1'), apart('R1_Box_1', 'R1_Table_1'), now('R1_Table_1').x];
        for (let i = 0; i < 3; i++) editor.nudge(1, 0);
        expect(now('R1_Table_1').x).toBeGreaterThan(x);
        apart('R1_Cup_1', 'R1_Table_1').forEach((value, i) => expect(value).toBeCloseTo(cup[i]));
        apart('R1_Box_1', 'R1_Table_1').forEach((value, i) => expect(value).toBeCloseTo(box[i]));
        settle();
        expect(state()).toMatchObject({ edits: 1, count: 3, fits: true });
        expect(kept).toHaveLength(0);
        editor.save();
        expect(kept).toHaveLength(1);
        editor.undo();
        expect(editor.arranged).toEqual(pack.first);
        expect(state().count).toBe(3);
    });

    it('stops whole at the last good place, and shows which piece cannot go on', () => {
        const { editor, id, now, apart, settle, state } = several('R1_Table_1', 'R1_Box_1');
        const box = apart('R1_Box_1', 'R1_Table_1');
        for (let i = 0; i < 60; i++) editor.nudge(0, -1);
        expect(editor.blocking).toBe(id('R1_Box_1'));
        expect(state().fits).toBe(false);
        apart('R1_Box_1', 'R1_Table_1').forEach((value, i) => expect(value).toBeCloseTo(box[i]));
        // The other way is free, and nothing is in the way any more.
        const z = now('R1_Box_1').z;
        editor.nudge(0, 1);
        expect(now('R1_Box_1').z).toBeLessThan(z);
        expect(editor.blocking).toBeNull();
        settle();
        expect(state().fits).toBe(true);
    });

    it('is no hindrance to itself, and is not put into another piece\'s very place', () => {
        const { editor, id, now } = several('R1_Table_1', 'R1_Box_1');
        const other = now('R1_Box_1');
        editor.tryOut([...editor.arranged, { ...other, id: 'twin', z: other.z - 1 }]);
        editor.accept();
        editor.addAll([id('R1_Table_1'), id('R1_Box_1')]);
        const twin = editor.arranged.find(piece => piece.id === 'twin')!;
        // On past it by steps, and never the two in one place.
        for (let i = 0; i < 15; i++) {
            editor.nudge(0, 1);
            expect(Math.hypot(now('R1_Box_1').x - twin.x, now('R1_Box_1').z - twin.z)).toBeGreaterThan(0.08);
        }
        expect(now('R1_Box_1').z).toBeLessThan(twin.z);
    });

    it('follows the pointer by the piece it was taken by, and comes down where it last fitted', () => {
        const { editor, ray, now, apart, settle, state } = several('R1_Table_1', 'R1_Box_1');
        const box = apart('R1_Box_1', 'R1_Table_1');
        const [x, z] = [now('R1_Box_1').x, now('R1_Box_1').z];
        const from = ray(0.18, 0.5, 2.68);
        expect(editor.isOnChosen(from)).toBe(true);
        editor.grab(from);
        editor.place(from);
        expect(now('R1_Box_1').x).toBeCloseTo(x);
        editor.place(ray(0.68, 0.5, 2.98));
        expect(now('R1_Box_1').x).toBeCloseTo(x + 0.5);
        expect(now('R1_Box_1').z).toBeCloseTo(z + 0.3);
        // Far out through the wall: it stays.
        editor.place(ray(0.68, 0.5, 9));
        editor.drop();
        settle();
        expect(state()).toMatchObject({ following: false, fits: true, edits: 1 });
        apart('R1_Box_1', 'R1_Table_1').forEach((value, i) => expect(value).toBeCloseTo(box[i]));
        editor.take('');
        editor.push(-0.5, 0, 0);
        editor.cancel();
        expect(now('R1_Box_1').x).toBeCloseTo(x + 0.5);
    });

    it('turns about its middle, or not at all', () => {
        const { editor, now, settle, state } = several('R1_Table_1', 'R1_Box_1');
        const far = (): number => Math.hypot(now('R1_Box_1').x - now('R1_Table_1').x, now('R1_Box_1').z - now('R1_Table_1').z);
        const was = far();
        editor.turn(1);
        settle();
        expect(now('R1_Table_1').turn).toBe(now('R1_Box_1').turn);
        expect(now('R1_Table_1').turn).not.toBe(0);
        expect(far()).toBeCloseTo(was);
        expect(state().edits).toBe(1);
        // Hard by the end wall the box would swing through it.
        for (let i = 0; i < 60; i++) editor.nudge(0, -1);
        settle();
        for (let i = 0; i < 60; i++) editor.nudge(1, 0);
        settle();
        const before = editor.arranged;
        for (let i = 0; i < 12 && !editor.blocking; i++) editor.turn(1);
        expect(editor.blocking).not.toBeNull();
        expect(before).toHaveLength(editor.arranged.length);
        expect(far()).toBeCloseTo(was);
    });

    it('goes only along the wall that one of it hangs on, and says so', () => {
        const { editor, now, state, settle } = several('R1_Painting_1', 'R1_Box_1');
        const [x, z, high] = [now('R1_Box_1').x, now('R1_Box_1').z, now('R1_Painting_1').y];
        expect(state().turns).toBe(false);
        editor.nudge(1, 0);
        expect(now('R1_Box_1').x).toBe(x);
        expect(state()).toMatchObject({ bound: true, fits: false });
        editor.turn(1);
        expect(now('R1_Box_1').turn).toBe(0);
        editor.nudge(0, 1);
        expect(now('R1_Box_1').z).toBeLessThan(z);
        expect(now('R1_Painting_1')).toMatchObject({ y: high });
        expect(state()).toMatchObject({ bound: false, fits: true });
        settle();
        expect(state().edits).toBe(1);
    });

    it('is put away whole in one step', () => {
        const { editor, pack, state } = several('R1_Table_1', 'R1_Box_1');
        editor.putAway();
        expect(editor.arranged.map(({ name }) => name).sort()).toEqual(['R1_Cabinet_1', 'R1_Painting_1']);
        expect(state()).toMatchObject({ count: 0, edits: 1 });
        editor.undo();
        expect(editor.arranged).toEqual(pack.first);
    });

    it('goes from piece to piece with the keys while several are chosen, until it is left', () => {
        const { editor, state } = several();
        editor.setSeveral(true);
        editor.next({ x: 0, z: 0 });
        const first = editor.pointedAt!;
        expect(state()).toMatchObject({ several: true, count: 0, cursor: { chosen: false } });
        editor.toggle(first);
        expect(state()).toMatchObject({ count: 1, cursor: { chosen: true } });
        editor.next({ x: 0, z: 0 });
        expect(editor.pointedAt).not.toBe(first);
        editor.next({ x: 0, z: 0 }, -1);
        expect(editor.pointedAt).toBe(first);
        editor.next({ x: 0, z: 0 });
        editor.toggle(editor.pointedAt);
        editor.setSeveral(false);
        expect(state()).toMatchObject({ several: false, count: 2, cursor: null });
        editor.setSeveral(true);
        editor.close();
        expect(state()).toMatchObject({ several: false, count: 0 });
    });
});

describe('a room file and the list of pieces', () => {
    it('call every piece the same, so that whatever was bought can be put down', () => {
        const root = room();
        const top = root.children[0];
        const grey = new THREE.MeshStandardMaterial();
        for (const [i, name] of ['R20_Wall_Decoration_Cassette_2', 'R20_Wall_Decoration_Cassette_3', 'R11_Taco_1_Half_1'].entries()) top.add(block(name, [0.1, 0.1, 0.1], [i * 0.2, 0, 1.5], grey));
        const pack = new PackPieces([{ part: PART, root }]);
        expect(pack.nameIn(PART.file, 'R11_Taco_Half_1')).toBe('R11_Taco_Half_1');
        // The first one of the file is the first one of the list.
        const x = (name: string) => pack.first.find(piece => piece.name === name)!.x;
        expect(x('R20_Wall_Decoration_Cassette_2') - x('R20_Wall_Decoration_Cassette_1')).toBeCloseTo(0.2);
    });
});
