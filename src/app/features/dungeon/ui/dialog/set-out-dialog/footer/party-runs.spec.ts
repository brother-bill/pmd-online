import { describe, expect, it } from 'vitest';
import { enInstant } from '../../../../../../../testing/en-pack';
import { DUNGEON_REGISTRY, dungeonNameById } from '../../../../../../shared/config/dungeon-registry';
import { DOJO_ID } from '../../../../../../shared/config/dojo/dojo.config';
import { joinablePartyRuns, type PartyRunPeer } from './party-runs';

/**
 * The gate footer's Join (doc 50 §7a.5, #6463): one entry per party run in
 * progress, read off party presence.
 */

const t = (key: string, params?: Record<string, string | number>) => enInstant(key, params);
const WOODS = DUNGEON_REGISTRY[0];
const CAVE = DUNGEON_REGISTRY[1];
const woodsName = dungeonNameById(t, WOODS.id)!;
const caveName = dungeonNameById(t, CAVE.id)!;

function peer(overrides: Partial<PartyRunPeer> & { peerId: string; name: string }): PartyRunPeer {
    return { location: 'dungeon', dungeonId: WOODS.id, floor: 3, ...overrides };
}

describe('joinablePartyRuns', () => {
    it('offers nothing without a party run: no peers, or every peer in town', () => {
        expect(joinablePartyRuns([], t)).toEqual([]);
        expect(
            joinablePartyRuns(
                [
                    peer({ peerId: 'a', name: 'Ana', location: 'hub', dungeonId: '' }),
                    peer({ peerId: 'b', name: 'Bo', location: 'north', dungeonId: '' }),
                ],
                t,
            ),
        ).toEqual([]);
    });

    it('one run: its place, floor and member, a visible label and a spoken one that starts with it', () => {
        const [run, ...rest] = joinablePartyRuns([peer({ peerId: 'a', name: 'Ana' })], t);
        expect(rest).toEqual([]);
        expect(run.dungeonId).toBe(WOODS.id);
        expect(run.place).toBe(woodsName);
        expect(run.floor).toBe(3);
        expect(run.members).toEqual(['Ana']);
        expect(run.label).toBe(`Join Ana in ${woodsName} B3F`);
        // Label in name (WCAG 2.5.3): the spoken label begins with the visible one.
        expect(run.ariaLabel).toBe(`Join Ana in ${woodsName} B3F, a run in progress with Ana`);
    });

    it('a run with several members names the first, counts the rest, takes the deepest floor and speaks every name', () => {
        const [run] = joinablePartyRuns(
            [peer({ peerId: 'a', name: 'Ana', floor: 2 }), peer({ peerId: 'b', name: 'Bo', floor: 4 })],
            t,
        );
        expect(run.floor).toBe(4);
        expect(run.members).toEqual(['Ana', 'Bo']);
        expect(run.label).toBe(`Join Ana +1 in ${woodsName} B4F`);
        expect(run.ariaLabel).toBe(`Join Ana +1 in ${woodsName} B4F, a run in progress with Ana, Bo`);
    });

    it('a party split across two runs gets one entry per run, in presence order', () => {
        const runs = joinablePartyRuns(
            [
                peer({ peerId: 'a', name: 'Ana', dungeonId: CAVE.id, floor: 5 }),
                peer({ peerId: 'b', name: 'Bo' }),
                peer({ peerId: 'c', name: 'Cy', dungeonId: CAVE.id, floor: 6 }),
            ],
            t,
        );
        expect(runs.map(run => run.dungeonId)).toEqual([CAVE.id, WOODS.id]);
        expect(runs[0].members).toEqual(['Ana', 'Cy']);
        expect(runs[0].label).toBe(`Join Ana +1 in ${caveName} B6F`);
        expect(runs[1].members).toEqual(['Bo']);
    });

    it('an older peer with no dungeonId is one entry of its own, dungeonId null: "Join your party"', () => {
        const runs = joinablePartyRuns(
            [
                peer({ peerId: 'a', name: 'Ana', dungeonId: undefined, floor: 2 }),
                peer({ peerId: 'b', name: 'Bo', dungeonId: '' }),
                peer({ peerId: 'c', name: 'Cy' }),
            ],
            t,
        );
        expect(runs.map(run => run.dungeonId)).toEqual([null, WOODS.id]);
        const [old] = runs;
        expect(old.place).toBeNull();
        expect(old.members).toEqual(['Ana', 'Bo']);
        expect(old.label).toBe('Join your party');
        expect(old.ariaLabel).toBe('Join your party, a run in progress on B3F with Ana, Bo');
    });

    it('a missing location is an older payload and reads as a dungeon', () => {
        const runs = joinablePartyRuns([{ peerId: 'a', name: 'Ana', floor: 1 }], t);
        expect(runs.map(run => run.dungeonId)).toEqual([null]);
    });

    it('leaves out a peer in a dojo bout or watching a cutscene', () => {
        expect(
            joinablePartyRuns(
                [
                    peer({ peerId: 'a', name: 'Ana', dungeonId: DOJO_ID, floor: 1 }),
                    peer({ peerId: 'b', name: 'Bo', inCutscene: 1 }),
                ],
                t,
            ),
        ).toEqual([]);
        const [run] = joinablePartyRuns(
            [peer({ peerId: 'b', name: 'Bo', inCutscene: 1 }), peer({ peerId: 'c', name: 'Cy' })],
            t,
        );
        expect(run.members).toEqual(['Cy']);
    });

    it('an id this build does not know still gets its Join, named by floor alone', () => {
        const [run] = joinablePartyRuns([peer({ peerId: 'a', name: 'Ana', dungeonId: 'from-a-newer-build' })], t);
        expect(run.dungeonId).toBe('from-a-newer-build');
        expect(run.place).toBeNull();
        expect(run.label).toBe('Join Ana in B3F');
    });
});
