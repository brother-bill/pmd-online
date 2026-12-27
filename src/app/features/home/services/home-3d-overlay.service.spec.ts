import { signal } from '@angular/core';
import { houseModelSetbackWorld } from '../lib/house-model-footprint';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { usePacks } from '../../../shared/config/pack-switch';
import { drawableHouse, getHouse, heroHouseFor } from '../../../shared/config/home/house-registry';
import type { ResolvedHouseVisual } from '../lib/house-visual';
import { Home3dOverlayService, home3dYardHouse, type Home3dRoomFrame, type Home3dSceneFacts } from './home-3d-overlay.service';
import { HomeEditorStore } from './home-editor.store';
import { HomeRendererPreferenceService } from './home-renderer-preference.service';
import type { PlotFacts, PlotSceneSource } from './camp-3d-walk.service';
import type { RoomLayout } from '../../../shared/lib/home-layout/placement';
import { EXTERIOR_ID } from '../../../shared/lib/home-layout/placement';
import type { WalkChatLine, WalkKeyedActorFrame, WalkLeaderFrame, WalkPromptFrame } from './walk-frame';

/** The editor as `campYard` reads it, closed: the overlay's other specs never open it. */
function closedEditor() {
    return { provide: HomeEditorStore, useValue: { open: signal(false), room: signal<RoomLayout | undefined>(undefined) } };
}

describe('Home3dOverlayService visit-owned yard facts', () => {
    it('preserves exact mounted facts and ignores an old visit detaching after replacement', () => {
        TestBed.configureTestingModule({ providers: [Home3dOverlayService,
            { provide: HomeRendererPreferenceService, useValue: { setRenderer: vi.fn() } },
            closedEditor(),
        ] });
        const overlay = TestBed.inject(Home3dOverlayService);
        const supports = Object.freeze([{ at: { x: 0, y: 0, w: 8, h: 24 }, source: { x: 0, y: 0, w: 8, h: 24 } }]);
        const old: Home3dSceneFacts = { style: 'house', residents: [], yard: { ground: null, house: null, supports } };
        const next: Home3dSceneFacts = { style: 'house', residents: [], yard: { ground: null, house: null, supports: [] } };
        const detach = overlay.attachScene({ room: () => undefined, facts: () => old, frame: () => null });
        expect(overlay.sceneFacts()?.yard?.supports).toBe(supports);
        overlay.attachScene({ room: () => undefined, facts: () => next, frame: () => null });
        detach(); expect(overlay.sceneFacts()).toBe(next);
        expect(overlay.sceneFacts()?.yard?.supports).toEqual([]);
    });

    it("hands walk mode's tap and its face to the attached room scene, and to nothing once it goes (doc 77 §6, W2; owner 2026-11-21)", () => {
        TestBed.configureTestingModule({ providers: [Home3dOverlayService,
            { provide: HomeRendererPreferenceService, useValue: { setRenderer: vi.fn() } },
            closedEditor(),
        ] });
        const overlay = TestBed.inject(Home3dOverlayService);
        const at = { cell: { x: 2, y: 3 }, point: { x: 2.5, y: 3.25 }, piece: null };
        expect(() => overlay.sceneTap(at)).not.toThrow();
        expect(() => overlay.sceneFace({ x: 1, y: 1 })).not.toThrow();
        const tap = vi.fn();
        const face = vi.fn();
        const facts: Home3dSceneFacts = { style: 'house', residents: [] };
        const detach = overlay.attachScene({ room: () => undefined, facts: () => facts, frame: () => null, tap, face });
        overlay.sceneTap(at);
        overlay.sceneTap(null);
        overlay.sceneFace({ x: 4.5, y: 1 });
        expect(tap.mock.calls).toEqual([[at], [null]]);
        expect(face.mock.calls).toEqual([[{ x: 4.5, y: 1 }]]);
        detach();
        overlay.sceneTap(at);
        overlay.sceneFace({ x: 4.5, y: 1 });
        expect(tap).toHaveBeenCalledTimes(2);
        expect(face).toHaveBeenCalledOnce();
    });
});

describe('the yard house as the 3D view reads it', () => {
    const house = getHouse('house')!;
    const visual: ResolvedHouseVisual = {
        day: 'House_Normal_V2.None', night: 'House_Normal_V2.Night', doorRows: ['closed', 'ajar', 'open'],
        flickerColumns: 4, frame: { w: 112, h: 112 },
    };

    it('carries the resolved visual as static, serialisable local facts', () => {
        const yard = home3dYardHouse(house, { x: 40, y: 72 }, visual);
        expect(yard).toEqual({ structure: 'house', sheet: 'House_Normal_V2.None', w: 112, h: 112, door: { x: 40, y: 72 }, visual, modelSetbacks: { house_house: houseModelSetbackWorld('house_house') } });
        // A copy: the view's facts never alias the plot's live state.
        expect(yard.visual).not.toBe(visual);
        expect(yard.visual?.doorRows).not.toBe(visual.doorRows);
        expect(JSON.parse(JSON.stringify(yard))).toEqual(yard);
        // Nothing that ticks: no door pose, phase, column or clock among the keys.
        expect(Object.keys(yard.visual!).sort()).toEqual(['day', 'doorRows', 'flickerColumns', 'frame', 'night']);
    });

    it('serialises identically however long the scene runs, so the surface key is stable', () => {
        TestBed.configureTestingModule({ providers: [Home3dOverlayService,
            { provide: HomeRendererPreferenceService, useValue: { setRenderer: vi.fn() } },
            closedEditor(),
        ] });
        const overlay = TestBed.inject(Home3dOverlayService);
        let now = 0;
        overlay.attachScene({
            room: () => undefined, frame: () => null,
            facts: () => ({ style: 'house', residents: [], yard: { ground: null, house: home3dYardHouse(house, { x: now % 7, y: 72 }, visual) } }),
        });
        const key = () => JSON.stringify(overlay.sceneFacts()?.yard?.house?.visual);
        const first = key();
        for (now = 0; now < 5000; now += 250) expect(key()).toBe(first);
    });

    it('omits the visual for a day-only or legacy house, and for a visual of another sheet', () => {
        const legacy = house.visual!.legacy;
        expect(home3dYardHouse(legacy, { x: 0, y: 0 }, null)).toEqual({ structure: 'house', sheet: 'House_Normal.None', w: 112, h: 112, door: { x: 0, y: 0 }, modelSetbacks: { house_house: houseModelSetbackWorld('house_house') } });
        expect(home3dYardHouse(legacy, { x: 0, y: 0 }, visual).visual).toBeUndefined();
        expect(home3dYardHouse(house, { x: 0, y: 0 }, { ...visual, night: null }).visual?.night).toBeNull();
        expect(home3dYardHouse(getHouse('tent')!, { x: 0, y: 0 }, null)).not.toHaveProperty('visual');
    });

    it('names the packs\' house of the home\'s level, and how far behind the door it stands, with the packs on only', () => {
        const at = (level: number) => home3dYardHouse(house, { x: 0, y: 0 }, null, undefined, 1, level);
        expect(at(3)).not.toHaveProperty('packModel');
        usePacks(true);
        try {
            expect(at(1)).not.toHaveProperty('packModel');
            expect(at(3)).toMatchObject({ packModel: 'house_farm_2', modelSetbacks: { house_farm_2: houseModelSetbackWorld('house_farm_2') } });
        } finally {
            usePacks(false);
        }
    });

    it('carries the structure the plot stands only when the CDN draws a stand-in for it (#2474)', () => {
        const hero = heroHouseFor('mudkip');
        // The hero sheets not up: the plain house is drawn, the hero house is wanted.
        const drawn = drawableHouse(hero, sheet => sheet === house.sheet);
        expect(drawn.id).toBe('house');
        const standIn = home3dYardHouse(drawn, { x: 0, y: 0 }, null, hero);
        expect(standIn).toMatchObject({ structure: 'house', intended: 'h1s10', sheet: house.sheet });
        expect(JSON.parse(JSON.stringify(standIn))).toEqual(standIn);
        // Drawn as itself, nothing extra rides along.
        expect(home3dYardHouse(hero, { x: 0, y: 0 }, null, hero)).not.toHaveProperty('intended');
        expect(home3dYardHouse(house, { x: 0, y: 0 }, null)).not.toHaveProperty('intended');
    });
});

describe('the room frame is made of the shared walk-frame vocabulary (ticket #3303)', () => {
    it('serves a frame built from walk-frame types unchanged, so features/home/view-3d/home reads what it always did', () => {
        TestBed.configureTestingModule({ providers: [Home3dOverlayService,
            { provide: HomeRendererPreferenceService, useValue: { setRenderer: vi.fn() } },
            closedEditor(),
        ] });
        const overlay = TestBed.inject(Home3dOverlayService);
        const leader: WalkLeaderFrame = { species: 'Pikachu', variant: { shiny: true }, x: 8, y: 16, dir: 'down', moving: true, running: true, sitting: false };
        const ghost: WalkKeyedActorFrame = { id: 'p-bob', species: 'Eevee', variant: {}, x: 24, y: 40, dir: 'left', moving: false };
        const prompt: WalkPromptFrame = { text: '[E] Bed', x: 8, y: 16 };
        const chat: WalkChatLine[] = [{ speaker: 'self', text: 'hi' }];
        const frame: Home3dRoomFrame = { roomId: 'main', leader, ghosts: [ghost], residents: [], prompt, chat };
        overlay.attachScene({ room: () => undefined, facts: () => ({ style: 'house', residents: [] }), frame: () => frame });
        expect(overlay.roomFrame()).toBe(frame);
        expect(overlay.roomFrame()?.leader).toBe(leader);
    });
});

describe("the docked editor's camp source (doc 77 Option A: attachYardCamp, campYard)", () => {
    const yardRoom = { id: EXTERIOR_ID } as RoomLayout;
    const mainRoom = { id: 'main' } as RoomLayout;

    function setUp() {
        const open = signal(false);
        const room = signal<RoomLayout | undefined>(undefined);
        TestBed.configureTestingModule({ providers: [Home3dOverlayService,
            { provide: HomeRendererPreferenceService, useValue: { setRenderer: vi.fn() } },
            { provide: HomeEditorStore, useValue: { open, room } },
        ] });
        const overlay = TestBed.inject(Home3dOverlayService);
        overlay.setForced(true);
        return { overlay, open, room };
    }

    function campSource(): PlotSceneSource {
        return { facts: () => ({}) as PlotFacts, frame: () => null, garden: () => ({ yard: yardRoom, day: null }) };
    }

    it('holds the attached source, and an old source detaching after its replacement detaches nothing', () => {
        const { overlay } = setUp();
        expect(overlay.yardCamp()).toBeNull();
        const old = campSource();
        const next = campSource();
        const detachOld = overlay.attachYardCamp(old);
        expect(overlay.yardCamp()).toBe(old);
        const detachNext = overlay.attachYardCamp(next);
        detachOld();
        expect(overlay.yardCamp()).toBe(next);
        detachNext();
        expect(overlay.yardCamp()).toBeNull();
    });

    // The switch's half is `enabled()` (BALANCE.home3dEnabled, on today, or a
    // forced test page), which `campYard` reads first.
    it('is drawn on the camp only with the switch on, the editor open on an outdoor room and a source attached', () => {
        const { overlay, open, room } = setUp();
        open.set(true);
        room.set(yardRoom);
        expect(overlay.campYard()).toBe(false); // no source yet

        const detach = overlay.attachYardCamp(campSource());
        expect(overlay.campYard()).toBe(true);

        room.set(mainRoom);
        expect(overlay.campYard()).toBe(false); // an interior room
        room.set(undefined);
        expect(overlay.campYard()).toBe(false); // no room
        room.set(yardRoom);
        open.set(false);
        expect(overlay.campYard()).toBe(false); // editor closed
        open.set(true);
        expect(overlay.campYard()).toBe(true);
        detach();
        expect(overlay.campYard()).toBe(false); // the source gone
    });

    // Doc 77 §2.1 (A5, owner 2026-11-20): the flat 3D yard is no editor
    // surface, so an outdoor room with no camp has no docked view at all.
    it('docks the camp on a yard with a camp, the room view indoors, and no view on a yard without one', () => {
        const { overlay, open, room } = setUp();
        expect(overlay.dockedView()).toBe('room'); // editor closed
        open.set(true);
        expect(overlay.dockedView()).toBe('room'); // no room: the room view says so
        room.set(mainRoom);
        expect(overlay.dockedView()).toBe('room');
        room.set(yardRoom);
        expect(overlay.dockedView()).toBe('none');
        const detach = overlay.attachYardCamp(campSource());
        expect(overlay.dockedView()).toBe('camp');
        room.set(mainRoom);
        expect(overlay.dockedView()).toBe('room');
        room.set(yardRoom);
        detach();
        expect(overlay.dockedView()).toBe('none');
    });
});
