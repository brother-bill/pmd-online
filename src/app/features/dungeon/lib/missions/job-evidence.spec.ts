import { describe, expect, it } from 'vitest';
import type { Mission } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../../shared/config/balance.config';
import { JobEvidence, type JobFloor } from './job-evidence';

/**
 * "Your job is done when your game saw it done" (doc 100 §4.8): what counts
 * as seen, job type by job type. The scene and the wire around it are
 * `scenes/party-job-confirm.spec.ts`.
 */

const TARGET = 3;
const CLIENT = { x: 10, y: 10 };
const REACH = BALANCE.partyJobs.clientReachTiles;

const job = (over: Partial<Mission>): Mission => ({
    id: 'job', kind: 'daily', type: 'rescue', dungeonId: 'tiny-woods', targetFloor: TARGET,
    client: 'Pichu', target: 'Pichu', difficulty: 1, reward: { money: 100, rp: 10 }, ...over,
});

function floorOf(over: Partial<{
    floor: number; detour: boolean; client: boolean; members: { x: number; y: number }[];
    fell: string[]; stands: string[]; escort: boolean; holder: string;
}> = {}) {
    const now = { floor: TARGET, detour: false, client: true, members: [] as { x: number; y: number }[],
        fell: [] as string[], stands: [] as string[], escort: false, holder: undefined as string | undefined, ...over };
    const here: JobFloor = {
        floor: () => now.floor,
        inDetour: () => now.detour,
        missionFloor: mission => mission.targetFloor,
        clientTile: () => (now.client ? CLIENT : undefined),
        memberTiles: () => now.members,
        foeFell: id => now.fell.includes(id),
        foeStands: id => now.stands.includes(id),
        escortStands: () => now.escort,
        boxHolder: () => now.holder,
    };
    return { now, seen: new JobEvidence(here) };
}

describe.each(['rescue', 'deliver-item'] as const)('a %s', type => {
    const mission = job({ type });

    it('is done once the shared floor has any member at its client', () => {
        const { now, seen } = floorOf({ members: [{ x: 40, y: 40 }] });
        expect(seen.showsDone(mission)).toBe(false);
        now.members = [{ x: 40, y: 40 }, { x: 11, y: 11 }];
        expect(seen.showsDone(mission)).toBe(true);
    });

    it('allows a lagging member the steps the host may have refused, and no more', () => {
        expect(floorOf({ members: [{ x: 10 + REACH, y: 10 }] }).seen.showsDone(mission)).toBe(true);
        expect(floorOf({ members: [{ x: 11 + REACH, y: 10 }] }).seen.showsDone(mission)).toBe(false);
    });

    it('remembers a member who was there and has walked on', () => {
        const { seen } = floorOf({ members: [{ x: 30, y: 30 }] });
        seen.memberStepped({ x: 11, y: 10 }, ['job']);
        expect(seen.showsDone(mission)).toBe(true);
    });

    it('is done when our own leader satisfied the client, whose tile is clear by then', () => {
        const { seen } = floorOf({ client: false });
        expect(seen.showsDone(mission)).toBe(false);
        seen.clientReached('job');
        expect(seen.showsDone(mission)).toBe(true);
    });

    it('is not done on another floor, or in a detour room that borrows its number', () => {
        const near = { members: [CLIENT] };
        expect(floorOf({ ...near, floor: TARGET - 1 }).seen.showsDone(mission)).toBe(false);
        expect(floorOf({ ...near, floor: TARGET + 1 }).seen.showsDone(mission)).toBe(false);
        expect(floorOf({ ...near, detour: true }).seen.showsDone(mission)).toBe(false);
    });
});

describe('a defeat-outlaw', () => {
    const mission = job({ type: 'defeat-outlaw', target: 'Zubat' });

    it('is done when the shared floor has the outlaw down, whoever felled it', () => {
        expect(floorOf({ members: [CLIENT] }).seen.showsDone(mission)).toBe(false);
        expect(floorOf({ fell: ['outlaw-another'] }).seen.showsDone(mission)).toBe(false);
        expect(floorOf({ fell: ['outlaw-job'] }).seen.showsDone(mission)).toBe(true);
        expect(floorOf({ fell: ['outlaw-job'], floor: 1 }).seen.showsDone(mission)).toBe(false);
    });
});

describe('an escort', () => {
    const mission = job({ type: 'escort', target: undefined });

    it('is done when this game brought the client to its floor', () => {
        const { now, seen } = floorOf();
        expect(seen.showsDone(mission)).toBe(false);
        seen.escortArrived('job');
        expect(seen.showsDone(mission)).toBe(true);
        now.floor = TARGET - 1;
        expect(seen.showsDone(mission)).toBe(false);
    });

    it('is not done for a client this run saw fall, unless it stood up again', () => {
        const { seen } = floorOf();
        seen.escortArrived('job');
        seen.escortFell('job');
        expect(seen.showsDone(mission)).toBe(false);
        seen.escortRose('job');
        expect(seen.showsDone(mission)).toBe(true);
    });
});

describe('a bodyguard job', () => {
    const mission = job({ type: 'escort', variant: 'bodyguard', target: 'Zubat' });

    it('is done when the attacker is down and the client did not fall', () => {
        const { now, seen } = floorOf({ stands: ['outlaw-job'], escort: true });
        expect(seen.showsDone(mission)).toBe(false);
        now.stands = [];
        now.fell = ['outlaw-job'];
        now.escort = false; // gone home already
        expect(seen.showsDone(mission)).toBe(true);
        seen.escortFell('job');
        expect(seen.showsDone(mission)).toBe(false);
    });

    it('is done on arrival when nobody could place an attacker', () => {
        expect(floorOf({ escort: true }).seen.showsDone(mission)).toBe(true);
        expect(floorOf().seen.showsDone(mission)).toBe(false);
        expect(floorOf({ escort: true, floor: TARGET + 1 }).seen.showsDone(mission)).toBe(false);
    });
});

describe('a find-item', () => {
    it('is never done by report: the item has to leave the dungeon with its owner', () => {
        const { seen } = floorOf({ holder: 'mate', members: [CLIENT] });
        seen.clientReached('job');
        expect(seen.showsDone(job({ type: 'find-item', target: 'oran_berry' }), 'mate')).toBe(false);
    });

    it("a client's box is done when the teammate the floor gave it to is off its floor", () => {
        const hunt = job({ type: 'find-item', variant: 'treasure-hunt', target: 'deluxe_box' });
        expect(floorOf({ floor: TARGET + 1 }).seen.showsDone(hunt, 'mate')).toBe(false);
        expect(floorOf({ floor: TARGET + 1, holder: 'mate' }).seen.showsDone(hunt, 'mate')).toBe(true);
        expect(floorOf({ detour: true, holder: 'mate' }).seen.showsDone(hunt, 'mate')).toBe(true);
        // Still on its floor: only the one holding it can say it has left.
        expect(floorOf({ holder: 'mate' }).seen.showsDone(hunt, 'mate')).toBe(true);
        expect(floorOf({ holder: 'mate' }).seen.showsDone(hunt, 'another')).toBe(false);
        expect(floorOf({ floor: TARGET - 1, holder: 'mate' }).seen.showsDone(hunt, 'mate')).toBe(false);
    });
});

describe('a reported job that could not be confirmed', () => {
    const mission = job({});

    it('is handed back once, when the floor comes to show it done', () => {
        const { now, seen } = floorOf();
        seen.doubt({ missionId: 'job', byPeerId: 'mate' });
        expect(seen.confirmed(() => mission)).toEqual([]);
        now.members = [CLIENT];
        expect(seen.confirmed(() => mission)).toEqual([{ missionId: 'job', byPeerId: 'mate' }]);
        expect(seen.confirmed(() => mission)).toEqual([]);
    });

    it('is forgotten when the job is no longer open, or the run is another', () => {
        const { now, seen } = floorOf();
        seen.doubt({ missionId: 'job' });
        expect(seen.confirmed(() => undefined)).toEqual([]);
        now.members = [CLIENT];
        expect(seen.confirmed(() => mission)).toEqual([]);
        seen.doubt({ missionId: 'job' });
        seen.resetRun();
        expect(seen.confirmed(() => mission)).toEqual([]);
    });

    it('a new floor forgets who was seen on the last one', () => {
        const { seen } = floorOf({ client: false });
        seen.clientReached('job');
        seen.resetFloor();
        expect(seen.showsDone(mission)).toBe(false);
    });
});
