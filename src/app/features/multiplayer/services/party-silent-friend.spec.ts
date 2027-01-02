vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { PAIR_MS, PartyPair, type PairClient } from '../../../../testing/party-pair.harness';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { FLOOR_SWEEP_INTERVAL_MS, SWEEP_STRIKES_GONE } from '../lib/protocol';

/**
 * A two-player run stands still on floor 1 when nothing arrives from the
 * friend (in-game report on the build of 2026-12-31: the host sends presence,
 * rounds and pings, and receives nothing of any kind).
 *
 * The friend's link reads connected and is silent: their page froze, or an
 * ICE restart left the link one way. Nothing closed such a link in a party of
 * two, so the friend's last presence kept their seat for good. Measured here
 * before the fix, over 180 s with the host ready to act every second: 8
 * actions when the host ordered the floor (a whole 25 s turn clock a round),
 * and 1, then a desync, when the friend's id made them the floor's host.
 *
 * Both players are real (`PartyPair`): party session, rejoin and floor sync.
 */

const LOW = 'aaaAAAAAAAAAAAAAAAAA';
const HIGH = 'bbbBBBBBBBBBBBBBBBBB';
const DUNGEON = 'frosty-forest';
/** In combat range of both seats: the round waits for everyone on the roster. */
const FIGHT = [{ enemyId: 'enemy-0', pos: { x: 7, y: 6 }, dir: 'down', species: 'Rattata', level: 5, shiny: false }];

/** The longest a silent link is kept: three unanswered pings, read on the next ping tick. */
const LET_GO_MS = BALANCE.partyPingStaleMs + BALANCE.partyPingProbeMs;
/** …and the longest its seat then holds the round. */
const SWEPT_MS = FLOOR_SWEEP_INTERVAL_MS * SWEEP_STRIKES_GONE;

describe('a friend from whom nothing arrives', () => {
    let net: PartyPair;
    let desyncs: string[];

    beforeEach(() => {
        vi.useFakeTimers({ now: 1_000_000 });
        localStorage.clear();
        TestBed.configureTestingModule({});
        vi.spyOn(TestBed.inject(CrashReportService), 'captureDegradation').mockImplementation(() => undefined);
        vi.spyOn(console, 'debug').mockImplementation(() => undefined);
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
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

    /** The one who made the party (`host`) and the friend who joined it, linked, in town. */
    async function party(hostId: string, friendId: string): Promise<{ host: PairClient; friend: PairClient }> {
        const host = await net.client(hostId);
        const friend = await net.client(friendId);
        await host.act(() => host.session.joinParty('ABCDEF', 'create'));
        await friend.act(() => friend.session.joinParty('ABCDEF', 'join'));
        await net.pass(2 * PAIR_MS);
        expect(host.session.peers().map(peer => peer.peerId)).toEqual([friendId]);
        return { host, friend };
    }

    /** Onto floor 1, as the scene builds it: everyone in the party has a seat. */
    function enter(wilds: typeof FIGHT, ...players: PairClient[]): void {
        for (const { act, id, session, sync } of players) {
            act(() => {
                session.updateLocalStatus({ location: 'dungeon', floor: 1, dungeonId: DUNGEON, hp: 20, maxHp: 20 });
                sync.startFloor(1, undefined, { dungeonId: DUNGEON });
                sync.seedExpectedPeers([LOW, HIGH].map((peerId, i) => ({ peerId, pos: { x: 5 + i, y: 5 }, roomIndex: 0 })));
                sync.seedFloorEnemies(wilds);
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

    const dropLog = (client: PairClient) => client.log.snapshot()
        .filter(entry => entry.kind === 'link-silent' || entry.kind === 'link-drop')
        .map(entry => entry.detail ? `${entry.kind} ${entry.detail}` : entry.kind);

    /** Both on one floor, in one round, with the rounds going round. */
    async function expectTogether(host: PairClient, friend: PairClient): Promise<void> {
        await play(5_000, host, friend);
        expect(net.linked()).toBe(true);
        expect(host.sync.hostId()).toBe(LOW);
        expect(friend.sync.hostId()).toBe(LOW);
        const acted = await play(20_000, host, friend);
        for (const times of acted) expect(times).toBeGreaterThanOrEqual(18);
        for (const { sync } of [host, friend]) expect(sync.roundPeers()).toHaveLength(2);
        expect(host.sync.round()).toBe(friend.sync.round());
        expect(desyncs).toEqual([]);
    }

    // The friend's id sorts after the host's, then before it: then the floor is theirs to order.
    for (const [hostId, friendId, whose] of [[LOW, HIGH, 'the host orders the floor'], [HIGH, LOW, 'the friend orders the floor']] as const) {
        describe(whose, () => {
            it('frozen on the floor: their link is let go, the host plays on alone, and they come back', async () => {
                const { host, friend } = await party(hostId, friendId);
                enter(FIGHT, host, friend);
                await net.pass(2_000);
                net.freeze(friend);

                await play(LET_GO_MS, host);
                expect(host.session.hasLivePeers()).toBe(false);
                expect(dropLog(host)).toEqual(['link-silent', 'link-drop stalled']);
                // What the screen says: "Lost the connection to party …".
                expect([host.rejoin.status(), host.rejoin.lostLink()]).toEqual(['rejoining', true]);
                await play(SWEPT_MS, host);
                expect(host.sync.isHosting()).toBe(true);
                expect(host.sync.roundPeers().map(peer => peer.peerId)).toEqual([hostId]);
                expect(await play(10_000, host), 'every press is a turn').toEqual([10]);

                net.thaw(friend);
                await net.pass(PAIR_MS + 1_000);
                expect(host.rejoin.status()).toBe('rejoined');
                await expectTogether(host, friend);
            });

            it('frozen in town as the run starts: the same', async () => {
                const { host, friend } = await party(hostId, friendId);
                net.freeze(friend);
                enter(FIGHT, host);
                await play(LET_GO_MS + SWEPT_MS, host);
                expect(host.session.hasLivePeers()).toBe(false);
                expect(await play(10_000, host)).toEqual([10]);

                net.thaw(friend);
                enter(FIGHT, friend);
                await net.pass(PAIR_MS + 1_000);
                await expectTogether(host, friend);
            });

            it('a link that only carries one way: it is let go and the two pair again', async () => {
                const { host, friend } = await party(hostId, friendId);
                enter(FIGHT, host, friend);
                await net.pass(2_000);
                net.loseFrom(friend, host);

                await play(LET_GO_MS, host, friend);
                expect(dropLog(host)).toEqual(['link-silent', 'link-drop stalled']);
                await play(PAIR_MS + 1_000, host, friend);
                expect(host.rejoin.status()).toBe('rejoined');
                await expectTogether(host, friend);
            });

            it('a run that starts while the link is being found again: the host plays alone, the friend rejoins', async () => {
                const { host, friend } = await party(hostId, friendId);
                net.signaling = false;
                net.drop();
                await net.pass(2_000);
                enter(FIGHT, host);
                expect(host.rejoin.status()).toBe('rejoining');
                await play(SWEPT_MS, host);
                expect(await play(10_000, host)).toEqual([10]);

                net.signaling = true;
                enter(FIGHT, friend);
                await net.pass(PAIR_MS + 1_000);
                expect(host.rejoin.status()).toBe('rejoined');
                await expectTogether(host, friend);
            });
        });
    }

    it('back after the window closed: the host is alone in the run, and Try again finds them', async () => {
        const { host, friend } = await party(LOW, HIGH);
        enter(FIGHT, host, friend);
        await net.pass(2_000);
        net.freeze(friend);
        await play(LET_GO_MS + BALANCE.partyRejoinWindowMs, host);
        expect(host.rejoin.status()).toBe('empty');
        expect(await play(60_000, host)).toEqual([60]);

        net.thaw(friend);
        await play(10_000, host, friend);
        expect(net.linked(), 'the host has left the room').toBe(false);
        host.act(() => host.rejoin.tryAgain());
        await net.pass(2 * PAIR_MS);
        expect(host.rejoin.status()).toBe('rejoined');
        await expectTogether(host, friend);
    });

    /**
     * The friend's own screen. Their page slept through being let go, and the
     * far side's close reads on their end as a teammate leaving, so nothing
     * told them the link was lost (follow-up of #8425).
     */
    describe('the friend, back on their own phone', () => {
        const banner = ({ rejoin }: PairClient) => [rejoin.status(), rejoin.lostLink(), rejoin.notifying()];

        /** Let go at `LET_GO_MS`; the friend's page is frozen for `ms` in all. */
        async function asleep(ms: number): Promise<{ host: PairClient; friend: PairClient }> {
            const { host, friend } = await party(LOW, HIGH);
            enter(FIGHT, host, friend);
            await net.pass(2_000);
            net.freeze(friend);
            await play(ms, host);
            net.thaw(friend);
            await net.pass(1_000);
            return { host, friend };
        }

        it('is told the connection was lost, then that they are back', async () => {
            const { host, friend } = await asleep(LET_GO_MS + SWEPT_MS);
            expect(banner(friend)).toEqual(['rejoining', true, true]);
            await net.pass(PAIR_MS + 1_000);
            expect(banner(friend)).toEqual(['rejoined', true, true]);
            await expectTogether(host, friend);
        });

        describe('the host has left the room meanwhile', () => {
            const GONE_MS = LET_GO_MS + BALANCE.partyRejoinWindowMs;

            it('is told nobody answered, and the host’s Try again alone still finds them, however late', async () => {
                const { host, friend } = await asleep(GONE_MS);
                expect(host.rejoin.status()).toBe('empty');
                expect(banner(friend)).toEqual(['rejoining', true, true]);
                await play(BALANCE.partyRejoinWindowMs, host, friend);
                expect(friend.rejoin.status()).toBe('empty');
                expect(friend.rejoin.canTryAgain()).toBe(true);
                await play(5 * 60_000, host, friend);

                host.act(() => host.rejoin.tryAgain());
                await net.pass(2 * PAIR_MS);
                expect([host.rejoin.status(), friend.rejoin.status()]).toEqual(['rejoined', 'rejoined']);
                await expectTogether(host, friend);
            });

            it('their own Try again waits once more in the same room, and Dismiss only puts the banner away', async () => {
                const { host, friend } = await asleep(GONE_MS);
                await play(BALANCE.partyRejoinWindowMs, host, friend);
                const epoch = friend.session.connectionEpoch();
                friend.act(() => friend.rejoin.tryAgain());
                expect(banner(friend)).toEqual(['rejoining', true, true]);
                await play(BALANCE.partyRejoinWindowMs, host, friend);
                expect(friend.rejoin.status()).toBe('empty');
                friend.act(() => friend.rejoin.dismiss());
                expect(friend.rejoin.notifying()).toBe(false);
                expect(friend.session.connectionEpoch()).toBe(epoch);

                host.act(() => host.rejoin.tryAgain());
                await net.pass(2 * PAIR_MS);
                await expectTogether(host, friend);
            });
        });

        it('a teammate who leaves while nobody slept is not a lost link', async () => {
            const { host, friend } = await party(LOW, HIGH);
            await host.act(() => host.session.leaveParty());
            await net.pass(2_000);
            expect(friend.session.hasLivePeers()).toBe(false);
            expect(banner(friend)).toEqual(['idle', false, false]);
        });

        it('a teammate who leaves well after a nap the link survived is not one either', async () => {
            const { host, friend } = await party(LOW, HIGH);
            net.freeze(friend);
            await net.pass(12_000);
            net.thaw(friend);
            await net.pass(BALANCE.partyPingStaleMs);
            await host.act(() => host.session.leaveParty());
            await net.pass(2_000);
            expect(banner(friend)).toEqual(['idle', false, false]);
        });
    });

    /**
     * The link comes back with a floor on each side: the one the host went on
     * with alone, and the friend's copy from when it dropped. Which of the two
     * stays was the lower id's to say, so a friend whose id sorts first put
     * the older copy back: wilds the host had beaten stood again.
     */
    describe('the floor that went on stays', () => {
        const TWO_WILDS = [...FIGHT, { ...FIGHT[0], enemyId: 'enemy-1', pos: { x: 8, y: 6 } }];
        const beaten = ({ sync }: PairClient) => TWO_WILDS.map(wild => wild.enemyId).filter(id => sync.isEnemyDefeatedShared(id));
        const beat = (client: PairClient, enemyId: string) => client.act(() => client.sync.reportEnemyDefeated(enemyId));

        /** The link is out for `ms`: `ahead` beats a wild and plays on, the other presses nothing. */
        async function apart(ms: number, ahead: PairClient): Promise<number> {
            net.signaling = false;
            net.drop();
            await net.pass(1_000);
            beat(ahead, 'enemy-0');
            await play(ms, ahead);
            expect(beaten(ahead)).toEqual(['enemy-0']);
            return ahead.sync.round();
        }

        async function expectKept(round: number, host: PairClient, friend: PairClient): Promise<void> {
            await expectTogether(host, friend);
            for (const client of [host, friend]) {
                expect(beaten(client), client.id).toEqual(['enemy-0']);
                // 25 s of play together on top of it, not in place of it.
                expect(client.sync.round(), client.id).toBeGreaterThanOrEqual(round + 18);
            }
        }

        for (const [hostId, friendId, whose] of [[LOW, HIGH, 'the host’s id sorts first'], [HIGH, LOW, 'the friend’s id sorts first']] as const) {
            describe(whose, () => {
                it('the friend’s page was frozen', async () => {
                    const { host, friend } = await party(hostId, friendId);
                    enter(TWO_WILDS, host, friend);
                    await net.pass(2_000);
                    net.freeze(friend);
                    await play(LET_GO_MS + SWEPT_MS, host);
                    beat(host, 'enemy-0');
                    await play(10_000, host);
                    const round = host.sync.round();

                    net.thaw(friend);
                    await net.pass(PAIR_MS + 1_000);
                    await expectKept(round, host, friend);
                });

                it('the link dropped, and the friend stood still meanwhile', async () => {
                    const { host, friend } = await party(hostId, friendId);
                    enter(TWO_WILDS, host, friend);
                    await play(5_000, host, friend);
                    const round = await apart(30_000, host);

                    net.signaling = true;
                    await net.pass(PAIR_MS + 1_000);
                    await expectKept(round, host, friend);
                });

                it('the link dropped, and the friend is the one who went on', async () => {
                    const { host, friend } = await party(hostId, friendId);
                    enter(TWO_WILDS, host, friend);
                    await play(5_000, host, friend);
                    const round = await apart(30_000, friend);

                    net.signaling = true;
                    await net.pass(PAIR_MS + 1_000);
                    await expectKept(round, host, friend);
                });

                it('the link was back before anybody was swept off the floor', async () => {
                    const { host, friend } = await party(hostId, friendId);
                    enter(TWO_WILDS, host, friend);
                    await play(3_000, host, friend);
                    net.drop();
                    await net.pass(1_000);
                    expect(host.sync.isHosting()).toBe(true);
                    beat(host, 'enemy-0');
                    await play(PAIR_MS, host);
                    expect(net.linked()).toBe(true);
                    expect(host.sync.roundPeers()).toHaveLength(2);
                    const round = host.sync.round();
                    await expectKept(round, host, friend);
                });

                // A move decision, a story line: whoever reads it can neither
                // say how far their floor has got nor stand aside.
                for (const reader of ['host', 'friend'] as const) {
                    it(`the ${reader} has a prompt open for longer than anybody waits`, async () => {
                        const { host, friend } = await party(hostId, friendId);
                        enter(TWO_WILDS, host, friend);
                        await play(5_000, host, friend);
                        const round = await apart(30_000, host);
                        let close!: () => void;
                        (reader === 'host' ? host : friend).sync['waitForEffect'](new Promise<void>(resolve => { close = resolve; }));

                        net.signaling = true;
                        await net.pass(PAIR_MS + 2 * BALANCE.floorSnapshotRequestHoldMs);
                        close();
                        await expectKept(round, host, friend);
                    });
                }

                it('a friend on a build from before this: still one floor in the end, the lower id’s as it was there', async () => {
                    const { host, friend } = await party(hostId, friendId);
                    enter(TWO_WILDS, host, friend);
                    friend.sync['noteParted'] = () => undefined;
                    friend.sync['hearPartedFloor'] = () => undefined;
                    await play(5_000, host, friend);
                    await apart(30_000, host);

                    net.signaling = true;
                    await play(PAIR_MS + 2 * BALANCE.floorSnapshotRequestHoldMs, host, friend);
                    await expectTogether(host, friend);
                });
            });
        }
    });

    describe('is not let go', () => {
        it('a friend who presses nothing for two minutes: the turn clock speaks for them, as before', async () => {
            const { host, friend } = await party(LOW, HIGH);
            enter(FIGHT, host, friend);
            await play(120_000, host);
            expect(dropLog(host)).toEqual([]);
            expect(host.sync.roundPeers()).toHaveLength(2);
        });

        it('a page that stands still for ten seconds, theirs or ours', async () => {
            const { host, friend } = await party(LOW, HIGH);
            enter(FIGHT, host, friend);
            for (const page of [friend, host]) {
                net.freeze(page);
                await net.pass(10_000);
                net.thaw(page);
                await net.pass(LET_GO_MS);
            }
            expect([...dropLog(host), ...dropLog(friend)]).toEqual([]);
            await expectTogether(host, friend);
        });

        it('a link whose messages wait behind a long transfer: its own probe still answers', async () => {
            const { host, friend } = await party(LOW, HIGH);
            net.transferFrom(friend, host);
            await net.pass(60_000);
            expect(dropLog(host)).toEqual([]);
        });
    });
});
