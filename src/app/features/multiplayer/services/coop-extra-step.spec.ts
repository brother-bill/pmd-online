vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { BALANCE } from '../../../shared/config/balance.config';
import type { DungeonEntity, EntityAction } from '../../dungeon/lib/turn-system/entity-types';
import { FakeNet } from '../../../../testing/floor-sync-net.harness';
import { type CoopClient, FIGHT, GUEST, HOST, coopClient } from '../../../../testing/coop-client.harness';

/**
 * Nimble Stepper in a party (doc 112 §8): the extra step counts in the round
 * on every game at once, over the speed every action already carries, so a
 * game without the skill counts it the same.
 *
 * Two real clients on one fake wire (`coop-client.harness.ts`), a Dialga
 * between them.
 */
const feature = BALANCE.lastIqSkills as { enabled: boolean };
const shipped = feature.enabled;
const WAIT: EntityAction = { type: 'wait' };
const MEMBERS = ['host', 'guest'] as const;
const HOME: Record<string, { x: number; y: number }> = { [HOST]: { x: 5, y: 5 }, [GUEST]: { x: 15, y: 5 } };
const FOE = { x: 10, y: 5 };

let net: FakeNet;
let clients: CoopClient[];

beforeEach(() => {
    vi.useFakeTimers();
    feature.enabled = true;
    net = new FakeNet();
    clients = [];
});

afterEach(async () => {
    const stopped = Promise.all(clients.map(client => client.stop()));
    await vi.advanceTimersByTimeAsync(1_000);
    await stopped;
    vi.useRealTimers();
    feature.enabled = shipped;
});

async function settle(passes = 3): Promise<void> {
    for (let pass = 0; pass < passes; pass++) {
        net.flush();
        await vi.advanceTimersByTimeAsync(BALANCE.turnGateWakeBoundMs + 400);
    }
    net.flush();
}

/** Both at their prompts, `holder` with the skill, each five tiles from the foe. */
async function party(holder: (typeof MEMBERS)[number], species = 'Dialga') {
    const floor = {
        spawns: [HOST, GUEST].map((peerId, roomIndex) => ({ peerId, pos: { ...HOME[peerId] }, roomIndex })),
        fight: { ...FIGHT, species, pos: FOE },
    };
    const [host, guest] = [[HOST, GUEST], [GUEST, HOST]].map(([id, partner]) => {
        const client = coopClient(net, id, partner, () => null, floor, { enemy: true });
        const body = client.player as unknown as DungeonEntity;
        body.position = { ...HOME[id] };
        if ((id === HOST) === (holder === 'host')) Object.assign(body.stats, { iq: 900, iqGroup: 'D' });
        clients.push(client);
        return client;
    });
    await settle();
    const pair = { host, guest };
    return { ...pair, nimble: pair[holder], other: pair[holder === 'host' ? 'guest' : 'host'] };
}

/** A step sideways, or along the foe's row: `dx` away from or toward it. */
function step(client: CoopClient, dx: number, dy = 0): EntityAction {
    const { x, y } = (client.player as unknown as DungeonEntity).position;
    return { type: 'move', direction: 'down', targetPosition: { x: x + dx, y: y + dy } };
}

async function act(client: CoopClient, action: EntityAction): Promise<void> {
    expect(client.press(action), `${client.id} at its prompt`).toBe(true);
    await settle();
}

/** What both games say of the holder's turn. */
function turns({ host, guest, nimble }: { host: CoopClient; guest: CoopClient; nimble: CoopClient }) {
    return [host, guest].map(({ sync }) => {
        const { spent, allowance } = sync.roundPeers().find(peer => peer.peerId === nimble.id)!;
        return `${spent}/${allowance}`;
    });
}

function expectInStep({ host, guest }: { host: CoopClient; guest: CoopClient }): void {
    for (const client of [host, guest]) {
        expect(client.sync.desync()).toBeNull();
        expect(client.tickErrors).toEqual([]);
        expect(client.ticks()).toBe(client.sync.round());
    }
    expect(guest.sync.round()).toBe(host.sync.round());
    expect(guest.sync.stateFingerprint()?.hash).toBe(host.sync.stateFingerprint()?.hash);
}

for (const who of MEMBERS) {
    describe(`the ${who} has Nimble Stepper`, () => {
        it('steps and acts in one round, for three rounds', async () => {
            const pair = await party(who);
            for (let round = 0; round < 3; round++) {
                const start = pair.host.sync.round();
                await act(pair.nimble, step(pair.nimble, 0, round % 2 === 0 ? 1 : -1));
                expect(turns(pair)).toEqual(['1/2', '1/2']);
                await act(pair.nimble, WAIT);
                expect(turns(pair)).toEqual(['2/2', '2/2']);
                expect(pair.nimble.press(WAIT), 'a third action').toBe(false);
                expect(pair.host.sync.round()).toBe(start);
                await act(pair.other, WAIT);
                expect(pair.host.sync.round()).toBe(start + 1);
                expectInStep(pair);
            }
        });

        it('acting first is the whole turn, in the round after an extra step too', async () => {
            const pair = await party(who);
            await act(pair.nimble, step(pair.nimble, 0, 1));
            await act(pair.nimble, WAIT);
            await act(pair.other, WAIT);
            expect(pair.nimble.press(WAIT)).toBe(true);
            // The gate shuts before the host has answered.
            await vi.advanceTimersByTimeAsync(10);
            expect(pair.nimble.sync.myTurn()).toBe(false);
            await settle();
            expect(turns(pair)).toEqual(['1/1', '1/1']);
            await act(pair.other, WAIT);
            expect(pair.host.sync.round()).toBe(2);
            expectInStep(pair);
        });

        it('a step out of the foe’s range ends the turn, so the party never waits on it', async () => {
            const pair = await party(who);
            await act(pair.nimble, step(pair.nimble, who === 'host' ? -1 : 1));
            expect(turns(pair)).toEqual(['1/1', '1/1']);
            await act(pair.other, WAIT);
            expect(pair.host.sync.round()).toBe(1);
            expectInStep(pair);
        });

        it('the teammate without it keeps one action a round', async () => {
            const pair = await party(who);
            await act(pair.other, step(pair.other, 0, 1));
            expect(pair.other.press(WAIT)).toBe(false);
            await act(pair.nimble, WAIT);
            expect(pair.host.sync.round()).toBe(1);
            expectInStep(pair);
        });

        it('a weaker species gives no extra step, and neither does the switch off', async () => {
            const weak = await party(who, 'Sunkern');
            await act(weak.nimble, step(weak.nimble, 0, 1));
            expect(turns(weak)).toEqual(['1/1', '1/1']);
            feature.enabled = false;
            net = new FakeNet();
            const off = await party(who);
            await act(off.nimble, step(off.nimble, 0, 1));
            expect(turns(off)).toEqual(['1/1', '1/1']);
        });
    });
}
