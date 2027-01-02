vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { PAIR_MS, PartyPair, type PairClient } from '../../../../testing/party-pair.harness';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { FLOOR_SWEEP_INTERVAL_MS, SWEEP_STRIKES_HUB } from '../lib/protocol';

/**
 * Two ways an older copy of a floor could still win after the rule that the
 * one that went further stays (doc 10 §2, `party-silent-friend.spec.ts`):
 *
 * - a friend who reaches the floor for the first time, late, with the id that
 *   sorts first. No link was ever lost, so nothing said there were two copies:
 *   the launcher took the fresh one, and what it had done alone was undone.
 * - a party of three or more in which only some links went. Whoever lost none
 *   knew nothing of the second copy: they left the newer floor for the older
 *   one ten seconds after its host was back on ONE link, or kept numbering
 *   their actions for a floor its host had left, and could not act again.
 *
 * Every player is real (`PartyPair`): party session, rejoin and floor sync.
 */

const A = 'aaaAAAAAAAAAAAAAAAAA';
const B = 'bbbBBBBBBBBBBBBBBBBB';
const C = 'cccCCCCCCCCCCCCCCCCC';
const D = 'dddDDDDDDDDDDDDDDDDD';
const DUNGEON = 'frosty-forest';
/** In combat range of every seat: the round waits for everyone on the roster. */
const WILDS = ['enemy-0', 'enemy-1', 'enemy-2'].map((enemyId, i) => (
    { enemyId, pos: { x: 7 + i, y: 6 }, dir: 'down', species: 'Rattata', level: 5, shiny: false }));
/** The launcher waits this long for a friend still in town, and then plays on without them. */
const ALONE_MS = BALANCE.floorArrivalGraceMs + FLOOR_SWEEP_INTERVAL_MS * (SWEEP_STRIKES_HUB + 1);

describe('an older copy of the floor', () => {
    let net: PartyPair;
    let ids: string[];
    let desyncs: string[];

    beforeEach(() => {
        vi.useFakeTimers({ now: 1_000_000 });
        localStorage.clear();
        TestBed.configureTestingModule({});
        vi.spyOn(TestBed.inject(CrashReportService), 'captureDegradation').mockImplementation(() => undefined);
        vi.spyOn(console, 'debug').mockImplementation(() => undefined);
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        desyncs = [];
        net = new PartyPair();
    });

    afterEach(async () => {
        await net.end();
        TestBed.resetTestingModule();
        vi.useRealTimers();
        vi.restoreAllMocks();
        localStorage.clear();
    });

    /** Linked, in town; the first of them made the party. */
    async function party(...members: string[]): Promise<PairClient[]> {
        ids = [...members].sort();
        const clients: PairClient[] = [];
        for (const id of members) clients.push(await net.client(id));
        for (const [i, { act, session }] of clients.entries()) await act(() => session.joinParty('ABCDEF', i === 0 ? 'create' : 'join'));
        await net.pass(2 * PAIR_MS);
        for (const { session } of clients) expect(session.peers()).toHaveLength(members.length - 1);
        return clients;
    }

    const onFloor = ({ act, session }: PairClient) => act(() =>
        session.updateLocalStatus({ location: 'dungeon', floor: 1, dungeonId: DUNGEON, hp: 20, maxHp: 20 }));

    /** Onto floor 1, as the scene builds it from the run's seed: everyone in the party has a seat. */
    function enter(...players: PairClient[]): void {
        for (const player of players) {
            const { act, id, sync } = player;
            onFloor(player);
            act(() => {
                sync.startFloor(1, undefined, { dungeonId: DUNGEON });
                sync.seedExpectedPeers(ids.map((peerId, i) => ({ peerId, pos: { x: 5 + i, y: 5 }, roomIndex: 0 })));
                sync.seedFloorEnemies(WILDS);
                sync.onDesync = reason => void desyncs.push(`${id.slice(0, 3)}: ${reason}`);
            });
        }
    }

    /** `ms` in which `players` act whenever they may; how often each did. */
    async function play(ms: number, ...players: PairClient[]): Promise<number[]> {
        const acted = players.map(() => 0);
        await net.pass(ms, () => players.forEach(({ act, sync }, i) => {
            if (!sync.myTurn() || sync.dropsActions()) return;
            act(() => sync.submitIntent({ kind: 'wait' }));
            acted[i] += 1;
        }));
        return acted;
    }

    const beat = (client: PairClient, enemyId: string) => client.act(() => client.sync.reportEnemyDefeated(enemyId));
    const beaten = ({ sync }: PairClient) => WILDS.map(wild => wild.enemyId).filter(id => sync.isEnemyDefeatedShared(id));
    /** A host's floor goes `events` further without a round going by: a wild is hit again and again. */
    const goFurther = ({ act, sync }: PairClient, events: number) => act(() => {
        for (let i = 0; i < events; i++) sync.hostSetEnemyHp('enemy-2', 15 - (i % 9));
    });
    /** A build from before the floor that went further stayed. */
    const olderBuild = ({ sync }: PairClient) => {
        sync['noteParted'] = () => undefined;
        sync['hearPartedFloor'] = () => undefined;
    };

    /** One floor, these wilds beaten on it, and every press of everybody a turn. */
    async function expectOneFloor(wilds: string[], ...players: PairClient[]): Promise<void> {
        const acted = await play(20_000, ...players);
        for (const [i, times] of acted.entries()) expect(times, `turns of ${players[i].id.slice(0, 3)}`).toBeGreaterThanOrEqual(18);
        for (const { id, sync } of players) {
            expect(sync.hostId(), id).toBe(ids[0]);
            expect(beaten({ sync } as PairClient), id).toEqual(wilds);
            expect(sync.roundPeers(), id).toHaveLength(players.length);
            expect(sync.round(), id).toBe(players[0].sync.round());
        }
        expect(desyncs).toEqual([]);
    }

    describe('a friend who reaches the floor late, for the first time', () => {
        /** The launcher is alone on floor 1, has beaten a wild and played on. */
        async function launcherAhead(launcherId: string, friendId: string) {
            const [launcher, friend] = await party(launcherId, friendId);
            enter(launcher);
            await play(ALONE_MS, launcher);
            expect(launcher.sync.isHosting()).toBe(true);
            beat(launcher, 'enemy-0');
            await play(5_000, launcher);
            return { launcher, friend, round: launcher.sync.round() };
        }

        for (const [launcherId, friendId, whose] of [[A, B, 'the launcher’s id sorts first'], [B, A, 'the friend’s id sorts first']] as const) {
            it(`${whose}: what the launcher did alone stays`, async () => {
                const { launcher, friend, round } = await launcherAhead(launcherId, friendId);
                enter(friend);
                await play(5_000, launcher, friend);
                expect(launcher.sync.round()).toBeGreaterThanOrEqual(round);
                await expectOneFloor(['enemy-0'], launcher, friend);
                expect(launcher.sync.round()).toBeGreaterThanOrEqual(round + 18);
            });
        }

        it.each([7, 20])('their presence is on the floor for %i s before they have built it', async seconds => {
            const { launcher, friend, round } = await launcherAhead(B, A);
            onFloor(friend);
            await play(seconds * 1_000, launcher);
            enter(friend);
            await play(5_000, launcher, friend);
            expect(launcher.sync.round()).toBeGreaterThanOrEqual(round);
            await expectOneFloor(['enemy-0'], launcher, friend);
        });

        it('in a party of three: whoever follows the launcher stays with it', async () => {
            const [launcher, follower, friend] = await party(B, C, A);
            enter(launcher, follower);
            await play(ALONE_MS, launcher, follower);
            beat(follower, 'enemy-1');
            await play(5_000, launcher, follower);
            const round = launcher.sync.round();
            enter(friend);
            await play(5_000, launcher, follower, friend);
            for (const { sync } of [launcher, follower, friend]) expect(sync.round()).toBeGreaterThanOrEqual(round);
            await expectOneFloor(['enemy-1'], launcher, follower, friend);
        });

        it('on a build from before this: still one floor in the end, the lower id’s as it was there', async () => {
            const { launcher, friend } = await launcherAhead(B, A);
            olderBuild(friend);
            enter(friend);
            await play(2 * BALANCE.floorSnapshotRequestHoldMs, launcher, friend);
            await expectOneFloor([], launcher, friend);
        });

        it('the launcher stood still and the friend has already done more: one floor within two seconds', async () => {
            const [launcher, friend] = await party(B, A);
            enter(launcher);
            await net.pass(ALONE_MS);
            expect(launcher.sync.isHosting()).toBe(true);
            enter(friend);
            goFurther(friend, 20);
            await net.pass(2_000);
            expect([launcher, friend].map(({ sync }) => sync.isHosting())).toEqual([false, true]);
            await expectOneFloor([], launcher, friend);
        });

        it('…and the steps a third player took on the launcher’s floor are not taken again on the friend’s', async () => {
            const [launcher, third, friend] = await party(B, C, A);
            enter(launcher, third);
            await net.pass(ALONE_MS);
            for (const y of [6, 7, 8]) {
                third.act(() => third.sync.reportMove({ x: 7, y }, 0));
                await play(1_000, launcher);
            }
            enter(friend);
            goFurther(friend, 200);
            // The friend hears this one as well, as what follows three still to come.
            third.act(() => third.sync.reportMove({ x: 7, y: 9 }, 0));
            await net.pass(3_000);
            expect([launcher, third, friend].map(({ sync }) => sync.hostId())).toEqual([A, A, A]);

            const own = { x: 6, y: 3 };
            third.act(() => third.sync.reportMove(own, 0));
            for (let i = 0; i < 12; i++) {
                await play(1_000, launcher, third, friend);
                for (const { id, sync } of [launcher, third, friend]) expect(sync.peerSharedPos(C), `${id} ${i} s`).toEqual(own);
            }
        });

        it('both reach it together: nobody waits for a copy there is not', async () => {
            const [launcher, friend] = await party(B, A);
            enter(launcher, friend);
            const acted = await play(5_000, launcher, friend);
            for (const times of acted) expect(times).toBeGreaterThanOrEqual(4);
            await expectOneFloor([], launcher, friend);
        });
    });

    describe('a host who loses only some of the party', () => {
        it('back with one of them first: that one stays on the floor that went further', async () => {
            const [host, second, third] = await party(A, B, C);
            enter(host, second, third);
            await play(4_000, host, second, third);
            const meetSecond = net.keepApart(host, second);
            const meetThird = net.keepApart(host, third);
            await play(8_000, host, second, third);
            beat(second, 'enemy-1');
            await play(8_000, second, third);
            expect(second.sync.appliedSeq()).toBeGreaterThan(host.sync.appliedSeq());

            meetThird();
            for (let i = 0; i < 20; i++) {
                const round = third.sync.round();
                await play(1_000, second, third);
                expect(beaten(third), `${i} s`).toEqual(['enemy-1']);
                expect(third.sync.hostId(), `${i} s`).toBe(B);
                expect(third.sync.round(), `${i} s`).toBeGreaterThanOrEqual(round);
            }

            meetSecond();
            await play(PAIR_MS + 5_000, host, second, third);
            await expectOneFloor(['enemy-1'], host, second, third);
        });

        /** The host and `cutOff` lose each other (and so do `others`); `cutOff`'s floor goes further. */
        async function cutOffGoesFurther(...members: string[]) {
            const clients = await party(...members);
            const host = clients[0];
            const cutOff = clients[members.length === 3 ? 1 : 2];
            enter(...clients);
            await play(4_000, ...clients);
            const meet = clients.slice(0, members.length === 3 ? 1 : 2).map(other => net.keepApart(other, cutOff));
            await net.pass(8_000);
            expect([host, cutOff].map(({ sync }) => sync.isHosting())).toEqual([true, true]);
            beat(cutOff, 'enemy-1');
            // Further than the others get while the link is being found again.
            goFurther(cutOff, 200);
            return { clients, host, cutOff, last: clients[members.length - 1], heal: () => meet.forEach(again => again()) };
        }

        for (const members of [[A, B, C], [A, B, C, D]]) {
            it(`${members.length} players, and the one cut off went further: everybody goes there, and can act`, async () => {
                const { clients, heal } = await cutOffGoesFurther(...members);
                await play(4_000, clients[0], clients.at(-1)!);
                heal();
                await play(PAIR_MS + 4_000, ...clients);
                await expectOneFloor(['enemy-1'], ...clients);
            });
        }

        // At each second of the returning host's sweep, which is when it asks for the newer floor.
        it.each([20, 21, 22])('back with one of them for %i s, and the host of the newer floor leaves: that floor still stays', async seconds => {
            const [host, second, third] = await party(A, B, C);
            enter(host, second, third);
            await play(4_000, host, second, third);
            net.keepApart(host, second);
            const meetThird = net.keepApart(host, third);
            await play(8_000, host, second, third);
            beat(second, 'enemy-1');
            await play(8_000, second, third);
            meetThird();
            await play(seconds * 1_000, second, third);
            const round = third.sync.round();
            // The host reads a prompt meanwhile, and cannot stand aside before it is closed.
            let close!: () => void;
            host.sync['waitForEffect'](new Promise<void>(resolve => { close = resolve; }));
            net.keepApart(second, third);
            await play(4_000, third);
            close();
            await play(10_000, host, third);
            for (const { id, sync } of [host, third]) expect(sync.round(), id).toBeGreaterThanOrEqual(round);
            await expectOneFloor(['enemy-1'], host, third);
        });

        it('the third player never hears the cut-off one: they go where their host goes, and can act', async () => {
            const [host, second, third] = await party(A, B, C);
            enter(host, second, third);
            await play(4_000, host, second, third);
            const meetHost = net.keepApart(host, second);
            net.keepApart(second, third);
            await play(8_000, host, second, third);
            beat(second, 'enemy-1');
            goFurther(second, 200);
            await play(4_000, host, third);
            meetHost();
            await play(PAIR_MS + 6_000, host, second, third);
            await expectOneFloor(['enemy-1'], host, second, third);
        });

        it('the cut-off player’s floor is the older one: nothing changes for the others', async () => {
            const [host, second, third] = await party(A, B, C);
            enter(host, second, third);
            await play(4_000, host, second, third);
            const meet = net.keepApart(host, second);
            await play(8_000, host, second, third);
            beat(host, 'enemy-0');
            await play(8_000, host, second, third);
            const round = host.sync.round();
            meet();
            await play(PAIR_MS + 4_000, host, second, third);
            expect(third.sync.round()).toBeGreaterThan(round);
            await expectOneFloor(['enemy-0'], host, second, third);
        });

        for (const [who, at] of [['host', 0], ['cut-off player', 1], ['third player', 2]] as const) {
            it(`the ${who} is on a build from before this: one floor in the end, and everybody can act`, async () => {
                const { clients, heal } = await cutOffGoesFurther(A, B, C);
                olderBuild(clients[at]);
                heal();
                await play(PAIR_MS + 3 * BALANCE.floorSnapshotRequestHoldMs, ...clients);
                const wilds = beaten(clients[0]);
                await expectOneFloor(wilds, ...clients);
            });
        }
    });
});
