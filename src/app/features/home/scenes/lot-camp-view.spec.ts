import { describe, expect, it } from 'vitest';
import type { PlotFrame } from '../services/camp-3d-walk.service';
import type { Home3dYardHouse } from '../services/home-3d-overlay.service';
import { CELL_PX } from '../../../shared/lib/home-draw/furniture-draw';
import { type RoomLayout, yardDoorCell } from '../../../shared/lib/home-layout/placement';
import { lotCampFacts, lotCampFrame, lotCampOrigin, lotSignPoint, type LotCamp } from './lot-camp-view';
import { ROOM_ORIGIN } from './room-map';

const camp: LotCamp = {
    terrainId: 'cliff' as LotCamp['terrainId'],
    painting: { key: 'below-cliff', image: 'maps/cliff.png', w: 1600, h: 1200 },
    door: { x: 808, y: 600 },
};
const room: RoomLayout = { id: 'exterior', w: 9, h: 9, placed: [] };
const house = { structure: 'show-cabin', sheet: 'show-cabin', w: 96, h: 96, door: { x: 0, y: 0 } } as unknown as Home3dYardHouse;

function frame(): PlotFrame {
    const at = { x: ROOM_ORIGIN.x + 40, y: ROOM_ORIGIN.y + 72 };
    return {
        terrainId: 'forest' as PlotFrame['terrainId'],
        leader: { species: 'eevee', variant: '', x: at.x, y: at.y, dir: 'down', moving: false, running: false, sitting: false },
        ghosts: [{ id: 'g', species: 'pikachu', variant: '', x: at.x + 16, y: at.y, dir: 'up', moving: true }],
        residents: [],
        prompt: { text: 'Leave', x: at.x, y: at.y - 24 },
        chat: [{ speaker: 'me', text: 'hi' }],
        pickups: [],
        stageActors: [],
        camera: { x: at.x, y: at.y, following: true },
    } as unknown as PlotFrame;
}

describe('lot-camp-view', () => {
    it('stands the lot centred on the base door, as the base yard stands', () => {
        const origin = lotCampOrigin(camp, room);
        const centre = yardDoorCell(room);
        expect(origin.x + (centre.x + 0.5) * CELL_PX).toBe(camp.door.x);
        expect(origin.y + (centre.y + 0.5) * CELL_PX).toBe(camp.door.y);
    });

    it('gives the camp its own ground, the lot as the yard and the show home on the door', () => {
        const facts = lotCampFacts(camp, room, house);
        const origin = lotCampOrigin(camp, room);
        expect(facts.terrainId).toBe(camp.terrainId);
        expect(facts.painting).toEqual(camp.painting);
        expect(facts.yardOrigin).toEqual(origin);
        expect(facts.yard).toBe(room);
        expect(facts.house?.door).toEqual(camp.door);
        expect(facts.house?.structure).toBe('show-cabin');
        expect(facts.dressing).toEqual([]);
        const sign = lotSignPoint(room);
        expect(facts.sign).toEqual({ x: origin.x + sign.x, y: origin.y + sign.y });
    });

    it('draws no house once the slot is sold', () => {
        expect(lotCampFacts(camp, room, null).house).toBeNull();
    });

    it('moves every actor, the prompt and the camera by one offset onto the camp', () => {
        const before = frame();
        const after = lotCampFrame(before, camp, room);
        const origin = lotCampOrigin(camp, room);
        const dx = origin.x - ROOM_ORIGIN.x, dy = origin.y - ROOM_ORIGIN.y;
        expect(after.terrainId).toBe(camp.terrainId);
        expect(after.leader).toMatchObject({ x: before.leader.x + dx, y: before.leader.y + dy, species: 'eevee' });
        expect(after.ghosts[0]).toMatchObject({ x: before.ghosts[0].x + dx, y: before.ghosts[0].y + dy, id: 'g' });
        expect(after.prompt).toMatchObject({ x: before.prompt!.x + dx, y: before.prompt!.y + dy, text: 'Leave' });
        expect(after.camera).toEqual({ x: before.camera.x + dx, y: before.camera.y + dy, following: true });
        expect(after.chat).toEqual(before.chat);
        // The lot's top-left cell lands on the lot's top-left on the camp.
        const corner = lotCampFrame({ ...before, leader: { ...before.leader, ...ROOM_ORIGIN } }, camp, room);
        expect({ x: corner.leader.x, y: corner.leader.y }).toEqual(origin);
    });

    it('moves the one-shot effects and the dig target by the same offset, and adds neither when absent', () => {
        const before = frame();
        const origin = lotCampOrigin(camp, room);
        const dx = origin.x - ROOM_ORIGIN.x, dy = origin.y - ROOM_ORIGIN.y;
        const ring = { id: 9, kind: 'ring' as const, instanceId: 'bell-1', x: before.leader.x, y: before.leader.y, startedMs: 10 };
        const dig = { x: ROOM_ORIGIN.x + 16, y: ROOM_ORIGIN.y + 32, w: 16, h: 16 };
        const after = lotCampFrame({ ...before, effects: [ring], dig }, camp, room);
        expect(after.effects).toEqual([{ ...ring, x: ring.x + dx, y: ring.y + dy }]);
        expect(after.dig).toEqual({ x: dig.x + dx, y: dig.y + dy, w: 16, h: 16 });
        const bare = lotCampFrame(before, camp, room);
        expect('effects' in bare).toBe(false);
        expect('dig' in bare).toBe(false);
    });
});
