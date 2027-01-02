import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { PAIR_MS, PartyPair, type PairClient } from '../../../../testing/party-pair.harness';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { floorStateHash, type FloorSimState } from '../lib/floor-state';
import type { GridPos } from '../lib/protocol';

/**
 * Unstuck's last step in a party (owner 2027-01-02): a player with no way to
 * the stairs asks, and the floor host sets them down only while nobody on the
 * floor has one. Two real players (`PartyPair`), so what one knows of the
 * other's bag is what presence says (`cof`), and every screen moves the one
 * body on the one ordered event.
 */
const LOW = 'aaaAAAAAAAAAAAAAAAAA';
const HIGH = 'bbbBBBBBBBBBBBBBBBBB';
const DUNGEON = 'frosty-forest';
const SPAWN: Record<string, GridPos> = { [LOW]: { x: 5, y: 5 }, [HIGH]: { x: 6, y: 5 } };
const SHORE: GridPos = { x: 9, y: 9 };
const WILD = { enemyId: 'enemy-0', pos: { x: 7, y: 6 }, dir: 'down', species: 'Rattata', level: 5, shiny: false };

describe('a party with no way to the stairs', () => {
    let net: PartyPair;
    let desyncs: string[];
    let landed: string[];
    let refused: string[];
    /** Who says they are cut off, as their own engine would. */
    let cutOff: Set<string>;

    beforeEach(() => {
        vi.useFakeTimers({ now: 1_000_000 });
        localStorage.clear();
        TestBed.configureTestingModule({});
        vi.spyOn(TestBed.inject(CrashReportService), 'captureDegradation').mockImplementation(() => undefined);
        vi.spyOn(console, 'debug').mockImplementation(() => undefined);
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        [desyncs, landed, refused, cutOff] = [[], [], [], new Set([LOW, HIGH])];
        net = new PartyPair();
    });

    afterEach(async () => {
        await net.end();
        TestBed.resetTestingModule();
        vi.useRealTimers();
        vi.restoreAllMocks();
        localStorage.clear();
    });

    /** What each scene says of its own player, from the tile it has them on. */
    const speak = (client: PairClient) => client.act(() => {
        const at = client.sync.selfSharedPos() ?? SPAWN[client.id];
        client.session.updateLocalStatus({ x: at.x, y: at.y, cof: cutOff.has(client.id) ? 1 : 0 });
    });

    async function onTheFloor(wilds = [WILD]): Promise<{ host: PairClient; guest: PairClient }> {
        const host = await net.client(LOW);
        const guest = await net.client(HIGH);
        await host.act(() => host.session.joinParty('ABCDEF', 'create'));
        await guest.act(() => guest.session.joinParty('ABCDEF', 'join'));
        await net.pass(2 * PAIR_MS);
        for (const { act, id, session, sync } of [host, guest]) {
            act(() => {
                session.updateLocalStatus({ location: 'dungeon', floor: 1, dungeonId: DUNGEON, hp: 20, maxHp: 20 });
                sync.startFloor(1, undefined, { dungeonId: DUNGEON });
                sync.seedExpectedPeers([LOW, HIGH].map(peerId => ({ peerId, pos: SPAWN[peerId], roomIndex: 0 })));
                sync.seedFloorEnemies(wilds);
                sync.onDesync = reason => void desyncs.push(`${id.slice(0, 3)}: ${reason}`);
                sync.selfCutOff = () => cutOff.has(id);
                sync.onAshore = (peerId, to) => {
                    landed.push(`${id.slice(0, 3)} sees ${peerId.slice(0, 3)} at ${to.x},${to.y}`);
                    if (peerId === id) cutOff.delete(id);
                };
                sync.onAshoreRefused = () => void refused.push(id.slice(0, 3));
            });
        }
        speak(host);
        speak(guest);
        await net.pass(5_000);
        expect(host.sync.isHosting()).toBe(true);
        return { host, guest };
    }

    const ask = (client: PairClient, to = SHORE) => client.act(() => client.sync.comeAshore(to, 0, 1));
    const shared = ({ sync }: PairClient) => (sync as unknown as { state: FloorSimState }).state;

    async function expectAgreed(host: PairClient, guest: PairClient, seats: Record<string, GridPos>): Promise<void> {
        await net.pass(3_000);
        for (const client of [host, guest]) {
            for (const [peerId, at] of Object.entries(seats)) expect(client.sync.peerSharedPos(peerId)).toEqual(at);
        }
        expect(floorStateHash(shared(guest))).toBe(floorStateHash(shared(host)));
        expect(desyncs).toEqual([]);
    }

    it.each([['the host', 0], ['the guest', 1]] as const)('%s asks: both screens move that one player, and it is their turn', async (_, who) => {
        const party = await onTheFloor();
        const pair = [party.host, party.guest];
        const asker = pair[who];
        const round = party.host.sync.round();
        ask(asker);
        expect(asker.sync.myTurn(), 'the turn is spent or on its way').toBe(false);
        await expectAgreed(party.host, party.guest, { ...SPAWN, [asker.id]: SHORE });
        expect(landed.sort()).toEqual(['aaa', 'bbb'].map(seer => `${seer} sees ${asker.id.slice(0, 3)} at 9,9`));
        expect(refused).toEqual([]);
        // The other still owes theirs; with it, the round closes.
        expect(party.host.sync.round()).toBe(round);
        const other = pair[1 - who];
        expect([asker.sync.myTurn(), other.sync.myTurn()]).toEqual([false, true]);
        other.act(() => other.sync.submitIntent({ kind: 'wait' }));
        await net.pass(1_000);
        expect([party.host.sync.round(), party.guest.sync.round()]).toEqual([round + 1, round + 1]);
    });

    it('it is a turn with no foe about, where a step is free', async () => {
        const { host, guest } = await onTheFloor([]);
        const round = host.sync.round();
        ask(guest);
        await net.pass(1_000);
        // Nobody else owes one with no foe near, so the turn closes the round.
        expect(host.sync.round()).toBe(round + 1);
        await expectAgreed(host, guest, { ...SPAWN, [HIGH]: SHORE });
    });

    it('a teammate with something in their bag: nobody is moved, and the turn is still theirs', async () => {
        const { host, guest } = await onTheFloor();
        cutOff.delete(LOW);
        speak(host);
        await net.pass(1_000);
        // What Unstuck reads before it asks at all.
        expect(guest.sync.playerWithWay(HIGH)).toBe(LOW);
        ask(guest);
        await expectAgreed(host, guest, SPAWN);
        expect([landed, refused]).toEqual([[], ['bbb']]);
        expect(guest.sync.myTurn()).toBe(true);
    });

    it('both ask at once: one of them goes, and the other has a way through them', async () => {
        const { host, guest } = await onTheFloor();
        ask(host);
        ask(guest, { x: 9, y: 8 });
        await expectAgreed(host, guest, { ...SPAWN, [LOW]: SHORE });
        expect(refused).toEqual(['bbb']);
        expect(landed).toHaveLength(2);
    });

    it('the first has not said anything from their new tile yet: still only one', async () => {
        const { host, guest } = await onTheFloor();
        ask(guest);
        await net.pass(1_000);
        // The guest's last word was from the island: it says nothing of the shore.
        expect(host.sync.playerWithWay(LOW)).toBe(HIGH);
        ask(host, { x: 9, y: 8 });
        await expectAgreed(host, guest, { ...SPAWN, [HIGH]: SHORE });
        expect(refused).toEqual(['aaa']);
    });

    it('a teammate who waits on the stairs got there', async () => {
        const { host, guest } = await onTheFloor();
        host.act(() => host.sync.reportStairsWait(true));
        await net.pass(1_000);
        expect(guest.sync.playerWithWay(HIGH)).toBe(LOW);
        host.act(() => host.sync.reportStairsWait(false));
        await net.pass(1_000);
        expect(guest.sync.playerWithWay(HIGH)).toBeNull();
    });

    it('a tile somebody holds is refused', async () => {
        const { host, guest } = await onTheFloor();
        ask(guest, WILD.pos);
        await expectAgreed(host, guest, SPAWN);
        expect(refused).toEqual(['bbb']);
    });
});
