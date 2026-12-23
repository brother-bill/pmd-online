import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { home3dWalkFollowX } from '../config/home-3d-walk.config';
import type { RoomLayout } from '../../../shared/lib/home-layout/placement';
import { HOME_3D_DEVICE, type Home3dDeviceBlock } from './home-3d-capability';
import { Home3dOverlayService } from './home-3d-overlay.service';
import { Home3dWalkService } from './home-3d-walk.service';
import { HomeEditorStore } from './home-editor.store';
import { HOME_RENDERER_STORAGE_KEY, HomeRendererPreferenceService } from './home-renderer-preference.service';
import { View3dHandoverService } from './view-3d-handover.service';

function setup(block: Home3dDeviceBlock | null = null) {
    const editorOpen = signal(false);
    const room = signal<RoomLayout | undefined>({ id: 'main', w: 8, h: 6, placed: [] });
    // The room the scene draws (`PlotScene.viewRoom()`): at home, the editor's.
    const sceneRoom = signal<RoomLayout | undefined>(room());
    const device = vi.fn(() => block);
    TestBed.configureTestingModule({ providers: [
        { provide: HomeEditorStore, useValue: { open: editorOpen, room } },
        { provide: HOME_3D_DEVICE, useValue: device },
    ] });
    const walk = TestBed.inject(Home3dWalkService);
    const overlay = TestBed.inject(Home3dOverlayService);
    overlay.setForced(true);
    const detachScene = overlay.attachScene({ room: sceneRoom, facts: () => ({ style: 'house', residents: [] }), frame: () => null });
    const preference = TestBed.inject(HomeRendererPreferenceService);
    const flush = () => TestBed.tick();
    return { walk, overlay, preference, editorOpen, room, sceneRoom, detachScene, device, flush };
}

describe('Home3dWalkService', () => {
    beforeEach(() => TestBed.resetTestingModule());

    it('opens only on entering a room, with the default 3D preference', async () => {
        const { walk, preference, flush, device } = setup();
        flush();
        expect(walk.isOpen()).toBe(false);
        walk.enterRoom();
        flush();
        expect(walk.isOpen()).toBe(true);
        expect(device).toHaveBeenCalledTimes(1);
        expect(preference.choice()).toBeNull();
        expect(localStorage.getItem(HOME_RENDERER_STORAGE_KEY)).toBeNull();
        await walk.leaveRoom();
        flush();
        expect(walk.isOpen()).toBe(false);
    });

    it('stays in 2D on a device without WebGL2, and offers no way to a view it cannot draw', () => {
        const { walk, flush } = setup('no-webgl');
        walk.enterRoom();
        flush();
        expect(walk.offered()).toBe(false);
        walk.to3d();
        flush();
        expect(walk.isOpen()).toBe(false);
    });

    it("walks in 3D for a player whose device stored 2D before the choice was gone", () => {
        localStorage.setItem(HOME_RENDERER_STORAGE_KEY, '2d');
        const { walk, preference, flush } = setup();
        walk.enterRoom();
        flush();
        expect(walk.isOpen()).toBe(true);
        expect(preference.choice()).toBeNull();
        expect(localStorage.getItem(HOME_RENDERER_STORAGE_KEY)).toBeNull();
    });

    it("stays in a test's pinned 2D on room entry", () => {
        const { walk, preference, flush } = setup();
        preference.setRenderer('2d');
        walk.enterRoom();
        flush();
        expect(walk.isOpen()).toBe(false);
    });

    it('carries the camp\'s 3D through the door over a pinned 2D room, for that visit only', async () => {
        const { walk, preference, flush } = setup();
        preference.setRenderer('2d');
        walk.carryThroughDoor('3d');
        walk.enterRoom();
        flush();
        expect(walk.isOpen()).toBe(true);
        expect(walk.renderer()).toBe('3d');
        // The pin is untouched by the walk in.
        expect(preference.choice()).toBe('2d');
        await walk.leaveRoom(true);
        flush();
        walk.enterRoom();
        flush();
        expect(walk.isOpen()).toBe(false);
        expect(walk.renderer()).toBe('2d');
    });

    it("drops the door's 2D carry when the player asks for 3D", () => {
        const { walk, flush } = setup();
        walk.carryThroughDoor('2d');
        walk.enterRoom();
        flush();
        expect(walk.isOpen()).toBe(false);
        walk.to3d();
        flush();
        expect(walk.renderer()).toBe('3d');
        expect(walk.isOpen()).toBe(true);
    });

    it('never mounts the yard pane', () => {
        const { walk, room, sceneRoom, flush } = setup();
        room.set({ id: 'yard', w: 8, h: 6, placed: [] });
        sceneRoom.set(room());
        walk.enterRoom();
        flush();
        expect(walk.isOpen()).toBe(false);
    });

    it("mounts a friend-plot slot's view, the one yard-shaped room it walks, and closes when the slot goes", () => {
        const { walk, overlay, detachScene, flush } = setup();
        detachScene();
        const lotRoom = signal<RoomLayout | undefined>({ id: 'yard', w: 9, h: 9, placed: [] });
        const lot = signal<{ slot: number; sold: boolean; holder: string | null } | null>({ slot: 0, sold: false, holder: null });
        overlay.attachScene({ room: lotRoom, facts: () => ({ style: 'house', residents: [] }), frame: () => null, lot });
        walk.enterRoom();
        flush();
        expect(walk.isOpen()).toBe(true);
        expect(overlay.sceneLot()).toEqual({ slot: 0, sold: false, holder: null });
        // The same yard-shaped room with no slot behind it is the yard: closed.
        lot.set(null);
        flush();
        expect(walk.isOpen()).toBe(false);
    });

    it('a visitor walks the HOST\'s indoor room, never the yard, whatever their own editor holds', () => {
        const { walk, overlay, room, sceneRoom, flush } = setup();
        // Our own active room is our yard; the scene draws the host's study.
        room.set({ id: 'yard', w: 8, h: 6, placed: [] });
        const study: RoomLayout = { id: 'study', w: 5, h: 4, placed: [] };
        sceneRoom.set(study);
        walk.enterRoom();
        flush();
        expect(walk.isOpen()).toBe(true);
        expect(overlay.sceneRoom()).toBe(study);
        // The host's yard: closed, though our own editor holds an indoor room.
        room.set({ id: 'main', w: 8, h: 6, placed: [] });
        sceneRoom.set({ id: 'yard', w: 8, h: 6, placed: [] });
        flush();
        expect(walk.isOpen()).toBe(false);
        sceneRoom.set(study);
        flush();
        expect(walk.isOpen()).toBe(true);
    });

    it('stays closed with no room scene attached, whatever the editor holds', () => {
        const { walk, detachScene, flush } = setup();
        detachScene();
        walk.enterRoom();
        flush();
        expect(walk.isOpen()).toBe(false);
    });

    it('offers 3D only to a walker standing in a room whose 3D failed, and to3d opens it', () => {
        const { walk, editorOpen, preference, flush } = setup();
        // Outdoors: no room to show.
        expect(walk.offered()).toBe(false);
        walk.enterRoom();
        flush();
        // Up already: nothing to offer.
        expect(walk.offered()).toBe(false);
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        walk.fail('chunk');
        flush();
        expect(walk.isOpen()).toBe(false);
        expect(walk.held()).toBe(true);
        expect(walk.offered()).toBe(true);
        // The editor has a "3D view" of its own.
        editorOpen.set(true);
        flush();
        expect(walk.offered()).toBe(false);
        walk.to3d();
        expect(walk.held(), 'nothing to press for with the editor up').toBe(true);
        editorOpen.set(false);
        flush();
        expect(walk.offered()).toBe(true);
        walk.to3d();
        flush();
        expect(walk.isOpen()).toBe(true);
        expect(walk.held()).toBe(false);
        expect(walk.interrupted()).toBe(false);
        expect(walk.offered()).toBe(false);
        expect(preference.renderer()).toBe('3d');
        expect(localStorage.getItem(HOME_RENDERER_STORAGE_KEY)).toBeNull();
    });

    it('hands off to the full-view editor and remounts when it closes', async () => {
        const { walk, editorOpen, overlay, flush } = setup();
        walk.enterRoom();
        flush();
        editorOpen.set(true);
        void overlay.show3d();
        flush();
        expect(walk.isOpen()).toBe(false);
        editorOpen.set(false);
        flush();
        expect(walk.isOpen()).toBe(false);
        await overlay.close();
        flush();
        expect(walk.isOpen()).toBe(true);
    });

    it('Decorate pressed in walk mode holds its picture for the editor\'s 3D view, never the 2D room (owner playtest 2026-11-29)', () => {
        const { walk, editorOpen, flush } = setup();
        const begin = vi.spyOn(TestBed.inject(View3dHandoverService), 'begin').mockImplementation(() => undefined);
        walk.enterRoom();
        flush();
        expect(walk.isOpen()).toBe(true);
        editorOpen.set(true);
        flush();
        expect(walk.isOpen()).toBe(false);
        expect(begin).toHaveBeenCalledOnce();
    });

    it('a walk closed for any other reason (J, leaving the room) holds nothing: the player chose 2D', async () => {
        const { walk, preference, flush } = setup();
        const begin = vi.spyOn(TestBed.inject(View3dHandoverService), 'begin').mockImplementation(() => undefined);
        walk.enterRoom();
        flush();
        preference.setRenderer('2d');
        flush();
        expect(walk.isOpen()).toBe(false);
        expect(begin).not.toHaveBeenCalled();
    });

    it('the yard\'s Decorate keeps walk mode down until the editor has had its turn (holdForEditor)', async () => {
        const { walk, flush } = setup();
        const release = walk.holdForEditor();
        walk.enterRoom();
        flush();
        expect(walk.isOpen(), 'no walk view built behind the curtain only to be taken down').toBe(false);
        release();
        flush();
        expect(walk.isOpen()).toBe(true);
        // Leaving the room ends any such hold, so the next visit walks in 3D.
        await walk.leaveRoom();
        walk.holdForEditor();
        await walk.leaveRoom();
        walk.enterRoom();
        flush();
        expect(walk.isOpen()).toBe(true);
    });

    it('closing a 2D editor after its 3D button lands in walk mode', async () => {
        const { walk, preference, editorOpen, overlay, flush } = setup();
        preference.setRenderer('2d');
        walk.enterRoom();
        editorOpen.set(true);
        flush();
        void overlay.show3d();
        flush();
        editorOpen.set(false);
        await overlay.close();
        flush();
        expect(walk.isOpen()).toBe(true);
    });

    it('waits for the mounted renderer to dispose before leaving the room', async () => {
        const { walk, flush } = setup();
        walk.enterRoom();
        flush();
        const detach = walk.attach();
        const settled = vi.fn();
        const leaving = walk.leaveRoom().then(settled);
        flush();
        await Promise.resolve();
        expect(walk.isOpen()).toBe(false);
        expect(settled).not.toHaveBeenCalled();
        detach();
        await leaving;
        expect(settled).toHaveBeenCalledOnce();
    });

    it('a lost context closes walk with one notice, and stores nothing', () => {
        const { walk, preference, flush } = setup();
        walk.enterRoom();
        flush();
        walk.contextLost();
        flush();
        expect(walk.isOpen()).toBe(false);
        expect(walk.interrupted()).toBe(true);
        expect(preference.choice()).toBeNull();
        expect(preference.renderer()).toBe('3d');
        expect(localStorage.getItem(HOME_RENDERER_STORAGE_KEY)).toBeNull();
        // The notice goes; the room stays 2D, still unstored.
        walk.dismissInterruption();
        flush();
        expect(walk.interrupted()).toBe(false);
        expect(walk.isOpen()).toBe(false);
        expect(preference.choice()).toBeNull();
    });

    it('the visit after a lost context stays 2D this session (owner 2026-11-19)', async () => {
        const { walk, flush } = setup();
        walk.enterRoom();
        flush();
        walk.contextLost();
        flush();
        expect(walk.isOpen()).toBe(false);
        await walk.leaveRoom();
        // The notice goes with the room; the hold does not.
        expect(walk.interrupted()).toBe(false);
        walk.enterRoom();
        flush();
        expect(walk.isOpen()).toBe(false);
        expect(walk.held()).toBe(true);
        expect(walk.offered()).toBe(true);
    });

    it('after a lost context "3D view" brings 3D back', () => {
        const { walk, preference, flush } = setup();
        walk.enterRoom();
        flush();
        walk.contextLost();
        flush();
        walk.to3d();
        flush();
        expect(preference.choice()).toBe('3d');
        expect(walk.interrupted()).toBe(false);
        expect(walk.isOpen()).toBe(true);
    });
});


describe('walk camera follow', () => {
    it('centres a room that fits, clamps the side edges, and damps movement', () => {
        expect(home3dWalkFollowX(0, 2, 3, 4, 1, false)).toBe(0);
        expect(home3dWalkFollowX(0, 20, 3, 1, 1, true)).toBe(2);
        expect(home3dWalkFollowX(0, -20, 3, 1, 1, true)).toBe(-2);
        const moving = home3dWalkFollowX(0, 2, 3, 1, 0.1, false);
        expect(moving).toBeGreaterThan(0);
        expect(moving).toBeLessThan(2);
        expect(home3dWalkFollowX(moving, 2, 3, 1, 0.1, false)).toBeGreaterThan(moving);
    });
});
