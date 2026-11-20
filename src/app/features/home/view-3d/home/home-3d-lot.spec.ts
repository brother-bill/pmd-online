import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import * as THREE from 'three';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AssetService } from '../../../../core/services/asset.service';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import {
    Home3dOverlayService,
    home3dYardHouse,
    type Home3dLotSign,
    type Home3dSceneFacts,
} from '../../services/home-3d-overlay.service';
import { HomeEditorStore } from '../../services/home-editor.store';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { TownLightingService } from '../../../../core/services/scene-lighting/town-lighting.service';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { FRIEND_PLOT_LOT, PLOT_SIGN_ART, friendLotRoom, showHouseFor } from '../../config/friend-plots';
import { getFurnitureDef } from '../../../../shared/config/furniture-registry';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { SheetLoaderService } from '../../../../core/services/sheet-loader/sheet-loader.service';
import { CELL_PX } from '../../../../shared/lib/home-draw/furniture-draw';
import { EXTERIOR_ID, yardDoorCell, type RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { getHouse } from '../../../../shared/config/home/house-registry';
import { PmdModelLibrary } from '../../../../shared/lib/three/pmd-model-library';
import { fakeDialogService } from '../../../../../testing/fakes/dialog';
import { enTranslation } from '../../../../../testing/fakes/translation';
import { home3dLotSignArt } from './home-3d-art';
import { HOME_3D_WORLD_PER_PX, home3dLotSignPoint, home3dPieces, home3dShell, home3dYardShell } from './home-3d-layout';
import { Home3dRoom, type Home3dTextureSource } from './home-3d-room';
import { Home3dScene } from './home-3d-scene';
import { Home3dViewComponent } from './home-3d-view.component';
import { signLabelFade } from '../../ui/view-3d-hint/view-3d-label-placement';

/**
 * A friend-plot slot in 3D (doc 22 §6.4, doc 58 §1.6): walk mode draws the
 * slot's own view read-only, as the 2D room scene does —
 *
 *  - **unsold**: the show home's yard (model home `n`'s pieces and house)
 *    and a "For sale" sign;
 *  - **sold**: the holder's lot, their pieces, no house, and their name on
 *    the sign once the slot has been read ("Sold" until then).
 *
 * The sign is a card in the lot's front margin. Its words are named by the
 * canvas (its accessible name) and shown by an aria-hidden chip over it.
 * The deed holder's editor draws the same lot, sign and name (doc 77 §4,
 * C1); the editor at home never shows a slot. Angular and the scene are
 * real; only the GPU boundary and the animation loop are replaced, as in
 * the view spec.
 */

const holderCard = { teamName: 'Team Five', alias: 'Calm Eevee #5' };

describe('Home3dViewComponent — a friend-plot slot, read-only (doc 22 §6.4)', () => {
    const lot = signal<Home3dLotSign | null>(null);
    const room = signal<RoomLayout | undefined>(undefined);
    /** The editor's own room and plot mode: a deed holder decorating their slot (doc 77 §4). */
    const editorRoom = signal<RoomLayout | undefined>(undefined);
    const plotMode = signal(false);
    let facts: Home3dSceneFacts = { style: 'house', residents: [] };

    beforeEach(async () => {
        vi.spyOn(Home3dScene.prototype as unknown as { createRenderer(): THREE.WebGLRenderer }, 'createRenderer')
            .mockImplementation(() => ({
                dispose: () => undefined,
                forceContextLoss: () => undefined,
                renderLists: { dispose: () => undefined },
            }) as unknown as THREE.WebGLRenderer);
        vi.spyOn(Home3dScene.prototype, 'start').mockImplementation(() => undefined);
        vi.spyOn(Home3dScene.prototype, 'resize').mockImplementation(() => undefined);
        vi.stubGlobal('ResizeObserver', class { observe = vi.fn(); disconnect = vi.fn(); });
        lot.set(null);
        room.set(undefined);
        editorRoom.set(undefined);
        plotMode.set(false);
        facts = { style: 'house', residents: [] };
        await TestBed.configureTestingModule({
            imports: [Home3dViewComponent],
            providers: [
                { provide: AssetService, useValue: { getAssetUrl: (path: string) => path, getBaseOverride: () => null } },
                { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
                { provide: DialogService, useValue: fakeDialogService({ drivesInput: vi.fn(() => true) }) },
                // The editor's room is its own: a deed holder's working copy of the lot in plot mode.
                { provide: HomeEditorStore, useValue: {
                    room: editorRoom, plotMode, cursor: signal({ x: 0, y: 0 }), heldDef: signal(null),
                    itemUnderCursor: signal(undefined), rot: signal(0), validity: signal(null),
                } },
                { provide: SceneService, useValue: { getCurrentScene: () => null } },
                // Every sheet is known, one frame its art's size: the show home is drawn.
                { provide: SheetLoaderService, useValue: { get: (_kind: string, key: string) => ({
                    image: `${key}.png`, frame_width: 112, frame_height: 112, rows: 1,
                }) } },
                { provide: TranslationService, useValue: enTranslation() },
                { provide: UiSettingsService, useValue: { reduceMotion: signal(false), scale: signal(1) } },
                // Outdoors at noon, always: the slot's view is lit like the yard.
                { provide: TownLightingService, useValue: { now: () => new Date('2026-10-16T16:00:00Z'), profile: () => ({ alwaysDaytime: true }) } },
            ],
        }).compileComponents();
        // The room scene's source, as `PlotScene.mountRoom` attaches it for a slot.
        TestBed.inject(Home3dOverlayService).attachScene({
            room: () => room(),
            facts: () => facts,
            frame: () => null,
            lot: () => lot(),
        });
    });

    afterEach(() => {
        TestBed.resetTestingModule();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    /** The show home's yard facts, as `PlotScene.home3dLotFacts` hands them over while unsold. */
    function showHomeFacts(slot: number, layout: RoomLayout): Home3dSceneFacts {
        const door = yardDoorCell(layout);
        return {
            style: 'house',
            residents: [],
            yard: {
                ground: null,
                supports: [],
                house: home3dYardHouse(showHouseFor(slot), { x: (door.x + 0.5) * CELL_PX, y: (door.y + 0.5) * CELL_PX }, null),
            },
        };
    }

    async function mount(walk = true) {
        const fixture = TestBed.createComponent(Home3dViewComponent);
        fixture.componentRef.setInput('walk', walk);
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        const el = fixture.nativeElement as HTMLElement;
        const canvas = el.querySelector('canvas')!;
        const view = fixture.componentInstance as unknown as {
            scene: Home3dScene | null;
            updateSignChip(): void;
            leaderSpot: { worldX: number; worldZ: number; head: { x: number; y: number }; prompt: string | null } | null;
        };
        // The scene's own three.js scene: what it would hand the renderer.
        const drawn = (name: string) =>
            (view.scene as unknown as { stage: { scene: THREE.Scene } } | null)?.stage.scene.getObjectByName(name) ?? null;
        return { fixture, el, canvas, view, drawn };
    }

    it('an unsold slot: the show home, its pieces, and a For sale sign the canvas names', async () => {
        const layout = friendLotRoom(0, null);
        room.set(layout);
        facts = showHomeFacts(0, layout);
        lot.set({ slot: 0, sold: false, holder: null });
        const { canvas, view, drawn } = await mount();
        // The model home's own pieces, and its house standing on the door.
        expect(layout.placed.length).toBeGreaterThan(0);
        expect(view.scene!.drawn().instanceIds).toEqual(layout.placed.map(item => item.instanceId));
        // Held while its model is asked (doc 77 §3.2, B1); here the file misses, so the show home's facade stands.
        await vi.waitFor(() => expect(drawn('home-3d-yard-house')).not.toBeNull());
        // The sign, feet in the front margin.
        const sign = drawn('home-3d-lot-sign') as THREE.Mesh;
        expect(sign).not.toBeNull();
        const shell = home3dShell(layout);
        const point = home3dLotSignPoint(layout);
        expect(sign.position.z).toBeCloseTo(shell.floor.z + shell.floor.d / 2 + HOME_3D.lotSign.rowsBelow * HOME_3D.cellWorld, 9);
        expect(sign.position.x).toBeCloseTo(point.x * HOME_3D_WORLD_PER_PX - shell.floor.w / 2, 9);
        sign.geometry.computeBoundingBox();
        expect(sign.geometry.boundingBox!.min.y).toBeCloseTo(0, 9);
        expect(sign.geometry.boundingBox!.max.y).toBeCloseTo(PLOT_SIGN_ART.feetRow * HOME_3D_WORLD_PER_PX, 9);
        // Its accessible name: the sign's words, then the road's line about the show home.
        const name = canvas.getAttribute('aria-label')!;
        expect(name).toContain('Plot 1 in three dimensions');
        expect(name).toContain('Its sign reads “For sale: plot 1”.');
        expect(name).toContain('A show home stands here until somebody buys the plot.');
        for (const item of layout.placed) expect(name).toContain(enTranslation().instant(getFurnitureDef(item.furnitureId)!.nameKey));
    });

    it("a sold slot: the holder's pieces, no house, and their name on the sign once it is read", async () => {
        const placed = [{ instanceId: 'holder-pot', furnitureId: 'pot', x: 2, y: 3, rot: 0 as const, layer: 'object' as const }];
        const layout = friendLotRoom(1, { owner: holderCard as never, placed });
        room.set(layout);
        facts = { style: 'house', residents: [], yard: { ground: null, supports: [], house: null } };
        lot.set({ slot: 1, sold: true, holder: null });
        const { fixture, canvas, view, drawn } = await mount();
        expect({ w: layout.w, h: layout.h }).toEqual(FRIEND_PLOT_LOT);
        expect(view.scene!.drawn().instanceIds).toEqual(['holder-pot']);
        expect(drawn('home-3d-yard-house')).toBeNull();
        expect(drawn('home-3d-lot-sign')).not.toBeNull();
        // Before the slot's read answers, the sign says only that it is sold.
        expect(canvas.getAttribute('aria-label')).toContain('Its sign reads “Sold”.');
        expect(canvas.getAttribute('aria-label')).not.toContain('show home');
        // The holder's name lands: the name follows it, the room is not rebuilt.
        const before = drawn('home-3d-lot-sign');
        lot.set({ slot: 1, sold: true, holder: 'Team Five' });
        fixture.detectChanges();
        const name = canvas.getAttribute('aria-label')!;
        expect(name).toContain('Plot 2 in three dimensions, 9 by 9 squares.');
        expect(name).toContain("Its sign reads “Team Five's plot”.");
        expect(name).toContain(enTranslation().instant(getFurnitureDef('pot')!.nameKey));
        expect(drawn('home-3d-lot-sign')).toBe(before);
    });

    it("the sign's words are a visual twin over it: aria-hidden, and nothing new is announced", async () => {
        const layout = friendLotRoom(2, null);
        room.set(layout);
        facts = showHomeFacts(2, layout);
        lot.set({ slot: 2, sold: false, holder: null });
        const { fixture, el, view } = await mount();
        const speaking = () => Array.from(el.querySelectorAll('[aria-live], [role="status"], [role="log"], [role="alert"]'));
        const before = speaking();
        // A camera boundary, without WebGL in jsdom: the sign's top lands at (300, 120).
        const scene = view.scene!;
        vi.spyOn(scene, 'lotSignTop').mockReturnValue({ x: 0, y: 1, z: 0 });
        vi.spyOn(scene, 'toCanvas').mockReturnValue({ x: 300.4, y: 119.6 });
        view.updateSignChip();
        fixture.detectChanges();
        const chip = el.querySelector<HTMLElement>('.sign-chip')!;
        expect(chip.textContent?.trim()).toBe('For sale: plot 3');
        expect(chip.getAttribute('aria-hidden')).toBe('true');
        expect(chip.hasAttribute('role')).toBe(false);
        expect([chip.style.left, chip.style.top]).toEqual(['300px', '120px']);
        expect(speaking()).toEqual(before);
        // Off screen (or before its picture is in), no chip.
        vi.spyOn(scene, 'lotSignTop').mockReturnValue(null);
        view.updateSignChip();
        fixture.detectChanges();
        expect(el.querySelector('.sign-chip')).toBeNull();
    });

    it('walking the lot, the words show near the sign, fade with distance, keep off the walker and step aside for its prompt', async () => {
        const layout = friendLotRoom(2, null);
        room.set(layout);
        facts = showHomeFacts(2, layout);
        lot.set({ slot: 2, sold: false, holder: null });
        const { fixture, el, view } = await mount();
        const scene = view.scene!;
        vi.spyOn(scene, 'lotSignTop').mockReturnValue({ x: 0, y: 1, z: 0 });
        vi.spyOn(scene, 'toCanvas').mockReturnValue({ x: 300, y: 120 });
        const cell = HOME_3D.cellWorld;
        const chip = () => {
            view.updateSignChip();
            fixture.detectChanges();
            return el.querySelector<HTMLElement>('.sign-chip');
        };
        // Far off (eight cells), no words over the lot.
        view.leaderSpot = { worldX: 0, worldZ: 8 * cell, head: { x: 300, y: 400 }, prompt: null };
        expect(chip()).toBeNull();
        // On the ramp, faded.
        view.leaderSpot = { worldX: 0, worldZ: 5 * cell, head: { x: 300, y: 300 }, prompt: null };
        expect(chip()?.style.opacity).toBe(String(signLabelFade(5)));
        // Near, whole; and over its top, clear above the walker's head.
        view.leaderSpot = { worldX: 0, worldZ: 2 * cell, head: { x: 300, y: 200 }, prompt: null };
        expect(chip()?.style.opacity).toBe('');
        expect(chip()?.style.top).toBe('120px');
        // The walker behind the sign, its head over the sign's top: the words go over the head.
        view.leaderSpot = { worldX: 0, worldZ: -2 * cell, head: { x: 310, y: 100 }, prompt: null };
        expect(chip()?.style.top).toBe('96px');
        // The prompt names the sign: its words are the prompt's now.
        view.leaderSpot = { worldX: 0, worldZ: 2 * cell, head: { x: 300, y: 200 }, prompt: '[E] For sale: plot 3' };
        expect(chip()).toBeNull();
    });

    it('the sign is the road\'s own picture, cut at its feet row', () => {
        expect(home3dLotSignArt()).toEqual({
            kind: 'image', image: 'objects/Sign.None.png', region: { x: 0, y: 0, w: 40, h: PLOT_SIGN_ART.feetRow },
        });
    });

    it("the deed holder's editor draws their lot: its pieces, its sign, and the canvas names the slot (doc 77 §4)", async () => {
        const placed = [{ instanceId: 'holder-pot', furnitureId: 'pot', x: 2, y: 3, rot: 0 as const, layer: 'object' as const }];
        const layout = friendLotRoom(1, { owner: holderCard as never, placed });
        // The scene stands in the slot's view; the editor holds the working copy.
        room.set(layout);
        facts = { style: 'house', residents: [], yard: { ground: null, supports: [], house: null } };
        lot.set({ slot: 1, sold: true, holder: 'Team Five' });
        const working = { ...layout, placed: [...layout.placed, { ...placed[0], instanceId: 'new-pot', x: 4, y: 4 }] };
        editorRoom.set(working);
        plotMode.set(true);
        const { fixture, el, canvas, view, drawn } = await mount(false);
        // The editor's room, not the scene's: what the store holds is what is drawn.
        expect(view.scene!.drawn().instanceIds).toEqual(['holder-pot', 'new-pot']);
        expect(drawn('home-3d-yard-house')).toBeNull();
        expect(drawn('home-3d-lot-sign')).not.toBeNull();
        const name = canvas.getAttribute('aria-label')!;
        expect(name).toContain('Plot 2 in three dimensions, 9 by 9 squares.');
        expect(name).toContain("Its sign reads “Team Five's plot”.");
        expect(name).toContain(enTranslation().instant(getFurnitureDef('pot')!.nameKey));
        // Its words stand over it in the editor too, as a visual twin.
        const scene = view.scene!;
        vi.spyOn(scene, 'lotSignTop').mockReturnValue({ x: 0, y: 1, z: 0 });
        vi.spyOn(scene, 'toCanvas').mockReturnValue({ x: 200, y: 80 });
        view.updateSignChip();
        fixture.detectChanges();
        const chip = el.querySelector<HTMLElement>('.sign-chip')!;
        expect(chip.textContent?.trim()).toBe("Team Five's plot");
        expect(chip.getAttribute('aria-hidden')).toBe('true');
        // A commit lands in the store and the view follows it.
        editorRoom.set({ ...working, placed: [placed[0]] });
        fixture.detectChanges();
        expect(view.scene!.drawn().instanceIds).toEqual(['holder-pot']);
    });

    /** The library's answers by model id, the rest a miss: every ask recorded in order (doc 77 §3.2, B1). */
    function stubModels(shipped: readonly string[]): string[] {
        const asked: string[] = [];
        vi.spyOn(PmdModelLibrary.prototype, 'load').mockImplementation((id, placeholder) => {
            if (id.startsWith('house_')) asked.push(id);
            if (!shipped.includes(id)) return Promise.resolve(placeholder);
            const model = new THREE.Group();
            model.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()));
            return Promise.resolve(model);
        });
        return asked;
    }

    it("an unsold slot's show home stands the camp's house model on its door point, and no facade (doc 77 §3.2, B1)", async () => {
        const layout = friendLotRoom(0, null);
        room.set(layout);
        facts = showHomeFacts(0, layout);
        lot.set({ slot: 0, sold: false, holder: null });
        const house = facts.yard!.house!;
        const id = `house_${house.structure}`;
        const asked = stubModels([id]);
        const { drawn } = await mount();
        await vi.waitFor(() => expect(drawn(`home-3d-yard-house:${id}`)).not.toBeNull());
        expect(asked).toEqual([id]);
        const door = home3dYardShell(layout, null, house).house!;
        expect(drawn(`home-3d-yard-house:${id}`)!.position.toArray()).toEqual([door.x, 0, door.z]);
        expect(drawn('home-3d-yard-house')).toBeNull();
    });

    it("an unsold slot's show home with no model stands its facade", async () => {
        const layout = friendLotRoom(0, null);
        room.set(layout);
        facts = showHomeFacts(0, layout);
        lot.set({ slot: 0, sold: false, holder: null });
        const asked = stubModels([]);
        const { drawn } = await mount();
        await vi.waitFor(() => expect(drawn('home-3d-yard-house')).not.toBeNull());
        expect(asked).toEqual([`house_${facts.yard!.house!.structure}`]);
    });

    it("the editor's yard asks a themed house's own model first, then the one it is drawn as", async () => {
        const layout: RoomLayout = { id: EXTERIOR_ID, w: 5, h: 5, placed: [] };
        room.set(layout);
        editorRoom.set(layout);
        const drawnAs = getHouse('house')!;
        const themed = getHouse('h1s04')!;
        facts = {
            style: 'house',
            residents: [],
            yard: { ground: null, supports: [], house: home3dYardHouse(drawnAs, { x: 40, y: 40 }, null, themed) },
        };
        const asked = stubModels(['house_house']);
        const { drawn } = await mount(false);
        await vi.waitFor(() => expect(drawn('home-3d-yard-house:house_house')).not.toBeNull());
        expect(asked).toEqual(['house_h1s04', 'house_house']);
        expect(drawn('home-3d-yard-house')).toBeNull();
    });

    it('the editor at home never shows a slot: no sign, and the room is named as a room', async () => {
        const layout = friendLotRoom(0, null);
        room.set(layout);
        facts = showHomeFacts(0, layout);
        lot.set({ slot: 0, sold: false, holder: null });
        editorRoom.set(layout);
        const { el, canvas, drawn } = await mount(false);
        expect(drawn('home-3d-lot-sign')).toBeNull();
        expect(canvas.getAttribute('aria-label')).not.toContain('Its sign reads');
        expect(el.querySelector('.sign-chip')).toBeNull();
    });
});

describe('Home3dRoom — a friend-plot slot\'s sign (doc 22 §6.4)', () => {
    const LOT: RoomLayout = { id: 'yard', w: 9, h: 9, placed: [] };
    const settle = () => new Promise(resolve => setTimeout(resolve, 0));

    function build(fail = false, withSign = true) {
        const loads: unknown[] = [];
        const source: Home3dTextureSource = {
            load: art => {
                loads.push(art);
                return fail ? Promise.reject(new Error('404')) : Promise.resolve(new THREE.DataTexture(new Uint8Array(4).fill(255), 1, 1));
            },
        };
        const standing = { w: PLOT_SIGN_ART.w, h: PLOT_SIGN_ART.feetRow, at: home3dLotSignPoint(LOT) };
        const room = new Home3dRoom(home3dShell(LOT), home3dPieces(LOT), {
            floor: { art: null, repeatY: 1 },
            wall: { art: null, repeatY: 1 },
            trim: 0,
            furniture: () => null,
            yard: {
                shell: home3dYardShell(LOT, null, null, withSign ? standing : null),
                ground: null,
                house: null,
                sign: withSign ? home3dLotSignArt() : null,
            },
        }, source);
        const sign = room.group.getObjectByName('home-3d-lot-sign') as THREE.Mesh | undefined;
        return { room, sign, loads };
    }

    it('is one card, hidden until its picture is in, then turned to the view plane with the pieces', async () => {
        const { room, sign, loads } = build();
        expect(sign).toBeDefined();
        expect(loads).toEqual([home3dLotSignArt()]);
        expect(sign!.visible).toBe(false);
        expect(room.lotSignTop()).toBeNull();
        await settle();
        expect(sign!.visible).toBe(true);
        expect(room.lotSignTop()).toEqual({
            x: sign!.position.x, y: PLOT_SIGN_ART.feetRow * HOME_3D_WORLD_PER_PX, z: sign!.position.z,
        });
        room.faceView(0.3);
        expect(sign!.rotation.y).toBe(0.3);
        // Not a piece: never counted, picked or listed as one.
        expect(room.counts().furniture).toBe(0);
        expect(room.instanceIds()).toEqual([]);
        expect(room.standingPieces().size).toBe(0);
    });

    it("takes the town's light like the pieces, and stands in its wood where the picture never comes", async () => {
        const lit = build();
        await settle();
        const material = (mesh: THREE.Mesh) => mesh.material as THREE.MeshBasicMaterial;
        lit.room.setLightTint(0x6070a0);
        expect(material(lit.sign!).color.getHex()).toBe(0x6070a0);
        lit.room.setLightTint(0xffffff);
        expect(material(lit.sign!).color.getHex()).toBe(0xffffff);
        const failed = build(true);
        await settle();
        expect(failed.sign!.visible).toBe(true);
        expect(material(failed.sign!).map).toBeNull();
        expect(material(failed.sign!).color.getHex()).not.toBe(0xffffff);
    });

    it('stands nowhere but a slot: no sign without one, and none after disposal', async () => {
        expect(build(false, false).sign).toBeUndefined();
        const { room } = build();
        await settle();
        room.dispose();
        expect(room.lotSignTop()).toBeNull();
    });
});
