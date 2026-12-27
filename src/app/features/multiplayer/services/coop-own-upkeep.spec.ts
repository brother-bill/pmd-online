vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { BALANCE } from '../../../shared/config/balance.config';
import type { DungeonEntity, EntityAction, EntityStatus } from '../../dungeon/lib/turn-system/entity-types';
import type { HostStrikeOutcome } from '../lib/floor-host';
import { FakeNet } from '../../../../testing/floor-sync-net.harness';
import { type CoopClient, FIGHT, GUEST, HOST, coopClient } from '../../../../testing/coop-client.harness';

/**
 * One turn of a party member runs that member's own upkeep once, as it does
 * alone (doc 10 §3.2, players' reports 2026-12-24: Perish Song "instantly
 * goes down to count 1").
 *
 * Until 2026-12-27 an action that closed the round out of combat was aged
 * twice: by the engine right after reporting it, because the round it had
 * just closed was already reset and so the member read as "not in combat",
 * and by that round's own tick. Belly, poison, burn, weather, recovery and
 * every timer ran at double speed.
 *
 * Two real clients on one fake wire, each with a real FloorSync and turn
 * loop (`coop-client.harness.ts`). `alone` is the same engine with no party,
 * so every expected number is the solo loop's own.
 */

const WAIT: EntityAction = { type: 'wait' };
const AWAY = { x: 60, y: 60 };
/** Out of each other's way, and out of a fight's range of each other. */
const HOME: Record<string, { x: number; y: number }> = { [HOST]: { x: 5, y: 5 }, [GUEST]: { x: 25, y: 5 } };
const SPEEDS = [1, 2, 0.5];
const MEMBERS = ['host', 'guest'] as const;

type Member = CoopClient & { upkeep: () => number };

let net: FakeNet;
let clients: CoopClient[];

beforeEach(() => {
    vi.useFakeTimers();
    net = new FakeNet();
    clients = [];
});

afterEach(async () => {
    const stopped = Promise.all(clients.map(client => client.stop()));
    await vi.advanceTimersByTimeAsync(1_000); // a fallen member's idle beat
    await stopped;
    vi.useRealTimers();
});

async function settle(passes = 3): Promise<void> {
    for (let pass = 0; pass < passes; pass++) {
        net.flush();
        await vi.advanceTimersByTimeAsync(BALANCE.turnGateWakeBoundMs + 400);
    }
    net.flush();
}

/** Host and guest at their prompts, `foe` standing somewhere on the floor. */
async function pair(foe = AWAY, home = HOME) {
    const floor = {
        spawns: [HOST, GUEST].map((peerId, roomIndex) => ({ peerId, pos: { ...home[peerId] }, roomIndex })),
        fight: { ...FIGHT, pos: foe },
    };
    const member = (id: string, partner: string): Member => {
        const client = coopClient(net, id, partner, () => null, floor);
        (client.player as unknown as DungeonEntity).position = { ...home[id] };
        const ran = vi.spyOn(
            client.engine as unknown as { processPersonalWorldPhase(): Promise<boolean> },
            'processPersonalWorldPhase',
        );
        clients.push(client);
        return Object.assign(client, { upkeep: () => ran.mock.calls.length });
    };
    const host = member(HOST, GUEST);
    const guest = member(GUEST, HOST);
    await settle();
    return { host, guest };
}

/** The same engine with nobody else: the solo loop. */
async function alone(): Promise<Member> {
    const { host } = await pair();
    host.engine.mpRoundMode = undefined;
    host.engine.externalTurnGate = undefined;
    host.engine.onPlayerActionCommitted = undefined;
    host.engine.puppetEnemyPhase = undefined;
    return host;
}

/** One key press, and everything it sets off on both clients. */
async function act(client: CoopClient, action: EntityAction): Promise<void> {
    expect(client.press(action), `${client.id} at its prompt`).toBe(true);
    await settle();
}

function stepTo(client: CoopClient, dx: number, dy = 0): EntityAction {
    const { x, y } = (client.player as unknown as DungeonEntity).position;
    return { type: 'move', direction: 'down', targetPosition: { x: x + dx, y: y + dy } };
}

/** Back and forth between two tiles. */
const pace = (client: CoopClient, turn: number): EntityAction => stepTo(client, 0, turn % 2 === 0 ? 1 : -1);

function expectInStep({ host, guest }: { host: CoopClient; guest: CoopClient }): void {
    for (const client of [host, guest]) {
        expect(client.sync.desync()).toBeNull();
        expect(client.tickErrors).toEqual([]);
        expect(client.ticks()).toBe(client.sync.round());
    }
    expect(guest.sync.round()).toBe(host.sync.round());
    expect(guest.sync.stateFingerprint()?.hash).toBe(host.sync.stateFingerprint()?.hash);
}

const status = (type: EntityStatus['type'], turnsLeft = 0): EntityStatus => ({ type, turnsLeft });

describe('a party member out of combat: one turn, one upkeep', () => {
    for (const speed of SPEEDS) {
        for (const [kind, action] of [['waiting', () => WAIT], ['walking', pace]] as const) {
            it(`alone, for comparison: ${kind} at speed ${speed}`, async () => {
                const member = await alone();
                member.player.stats.travelSpeed = speed;
                for (let turn = 0; turn < 8; turn++) await act(member, action(member, turn));
                expect(member.upkeep()).toBe({ 1: 8, 2: 4, 0.5: 16 }[speed]);
            });
        }
    }

    for (const who of MEMBERS) {
        for (const speed of SPEEDS) {
            for (const [kind, action] of [['waiting', () => WAIT], ['walking', pace]] as const) {
                it(`the ${who} ${kind} at speed ${speed}`, async () => {
                    const party = await pair();
                    const member = party[who];
                    member.player.stats.travelSpeed = speed;
                    for (let turn = 0; turn < 8; turn++) await act(member, action(member, turn));
                    // At half speed the turns sat out are reported (and are
                    // turns) too; at double speed a turn is two actions.
                    const turns = speed === 2 ? member.committed.length / 2 : member.committed.length;
                    expect(member.committed.length).toBeGreaterThanOrEqual(8);
                    expect(member.upkeep()).toBe(turns);
                    expectInStep(party);
                });
            }
        }

        it(`the ${who}, both players acting at once`, async () => {
            const party = await pair();
            for (let turn = 0; turn < 6; turn++) {
                expect(party.host.press(WAIT)).toBe(true);
                expect(party.guest.press(pace(party.guest, turn))).toBe(true);
                await settle();
            }
            expect(party[who].upkeep()).toBe(6);
            expectInStep(party);
        });
    }
});

describe('what the upkeep does to a member out of combat is what it does alone', () => {
    /** Past the second poison beat, and the fourth of recovery and of the weather. */
    const TURNS = 28;
    const EFFECTS: Record<string, (member: CoopClient) => void> = {
        'Belly and natural recovery': () => undefined,
        'a held Stamina Band': ({ player }) => {
            (player as unknown as { heldItem: string }).heldItem = 'stamina_band';
        },
        poison: ({ player }) => void player.statuses.push(status('poison')),
        'bad poison': ({ player }) => void player.statuses.push(status('badPoison')),
        burn: ({ player }) => void player.statuses.push(status('burn')),
        'a sandstorm': ({ store }) => void (store.currentWeather = () => 'sandstorm'),
        'a status timer': ({ player }) => void player.statuses.push(status('perishSong', TURNS + 5)),
        'a stat timer': ({ player }) => void (player.stats.practiceSwinger = { atk: 1, spAtk: 1, turns: TURNS + 5 }),
    };

    async function after(member: CoopClient, arrange: (member: CoopClient) => void, action: typeof pace) {
        const { stats, statuses } = member.player;
        stats.maxHp = 1000;
        stats.hp = 500;
        arrange(member);
        for (let turn = 0; turn < TURNS; turn++) await act(member, action(member, turn));
        return {
            belly: member.store.depleteBelly.mock.calls.reduce((sum, [points]) => sum + (points as number), 0),
            hp: stats.hp,
            statuses: statuses.map(({ type, turnsLeft }) => ({ type, turnsLeft })),
            practiceSwinger: stats.practiceSwinger?.turns,
        };
    }

    for (const [name, arrange] of Object.entries(EFFECTS)) {
        for (const [kind, action] of [['waiting', () => WAIT], ['walking', pace]] as const) {
            it(`${name}, ${kind}`, async () => {
                const solo = await after(await alone(), arrange, action);
                for (const who of MEMBERS) {
                    net = new FakeNet();
                    const party = await pair();
                    expect(await after(party[who], arrange, action), who).toEqual(solo);
                    expectInStep(party);
                }
            });
        }
    }
});

describe('Perish Song counts 2, 1, 0 for a party member', () => {
    /** The count after each of the member's turns; null once it has fainted from it. */
    async function counts(member: CoopClient, turns: number): Promise<(number | null)[]> {
        const seen: (number | null)[] = [];
        for (let turn = 0; turn < turns; turn++) {
            await act(member, WAIT);
            seen.push(member.player.statuses.find(s => s.type === 'perishSong')?.turnsLeft ?? null);
        }
        return seen;
    }

    for (const who of MEMBERS) {
        it(`the ${who} waiting out of combat`, async () => {
            const party = await pair();
            party[who].player.statuses.push(status('perishSong', BALANCE.perishSongTurns));
            expect(await counts(party[who], BALANCE.perishSongTurns - 1)).toEqual([2, 1]);
            expectInStep(party);
        });

        for (const speed of [1, 2]) {
            it(`the ${who} whose knockout ended the fight and set the song off, at speed ${speed}`, async () => {
                const party = await pair({ x: HOME[who === 'host' ? HOST : GUEST].x + 1, y: 5 });
                const member = party[who];
                member.player.stats.travelSpeed = speed;
                wireKnockout(party, who, () => member.player.statuses.push(status('perishSong', BALANCE.perishSongTurns)));
                await act(member, { type: 'attack', direction: 'right' });
                expect(party.host.sync.isEnemyDefeatedShared(FIGHT.enemyId)).toBe(true);
                expect(member.upkeep()).toBe(1);
                expect(member.player.statuses).toEqual([expect.objectContaining({ type: 'perishSong', turnsLeft: 2 })]);
                expectInStep(party);
            });
        }
    }
});

/**
 * The one swing of `who` fells the foe, resolved the way the scene has it: a
 * host's own strike goes out as its outcome, a guest's is resolved by the
 * host and comes back.
 */
function wireKnockout({ host, guest }: { host: Member; guest: Member }, who: (typeof MEMBERS)[number], landed: () => void): void {
    const member = who === 'host' ? host : guest;
    const outcome = (): HostStrikeOutcome => ({
        moveName: 'Tackle', regular: true, direction: 'right', at: { ...HOME[member.id] },
        spd: member.player.stats.travelSpeed ?? 1,
        strikes: [{ vfx: [], hits: [{ targetEnemyId: FIGHT.enemyId, damage: 99, hpAfter: 0, fainted: true }] }],
        log: [], defeats: [FIGHT.enemyId],
    });
    if (who === 'host') {
        const engine = host.engine as unknown as {
            attackMirror: { sent: boolean } | null;
            executeLinkedChain(action: EntityAction): Promise<boolean>;
        };
        vi.spyOn(engine, 'executeLinkedChain').mockImplementation(async () => {
            landed();
            host.sync.submitHostStrike(outcome());
            engine.attackMirror!.sent = true;
            return false;
        });
        return;
    }
    host.sync.onStrikeIntent = () => outcome();
    guest.engine.strikesViaHost = () => guest.sync.strikesViaHost();
    guest.engine.onHostStrike = strike => {
        const settled = new Promise<boolean>(resolve => {
            guest.sync.onOwnStrikeResolved = () => {
                landed();
                resolve(true);
            };
        });
        guest.sync.submitStrike({ kind: 'strike', direction: 'right', spd: member.player.stats.travelSpeed ?? 1, sheet: strike.sheet });
        return { settled, swungTo: () => undefined };
    };
}

describe('in combat and at its edges', () => {
    /** Both members in range of the foe. */
    const CLOSE = { [HOST]: { x: 5, y: 5 }, [GUEST]: { x: 7, y: 5 } };
    const BETWEEN = { x: 6, y: 6 };

    for (const speed of SPEEDS) {
        it(`a fight ages each member once a round at speed ${speed}`, async () => {
            const party = await pair(BETWEEN, CLOSE);
            party.guest.player.stats.travelSpeed = speed;
            while (party.host.sync.round() < 6) {
                party.host.press(WAIT);
                party.guest.press(WAIT);
                await settle();
            }
            expect(party.host.upkeep()).toBe(party.host.sync.round());
            expect(party.guest.upkeep()).toBe(party.host.sync.round());
            expectInStep(party);
        });
    }

    for (const who of MEMBERS) {
        it(`the ${who} walking into the fight and out of it again: one a step`, async () => {
            const id = who === 'host' ? HOST : GUEST;
            const party = await pair({ x: HOME[id].x + 6, y: 5 });
            const member = party[who];
            let steps = 0;
            for (const dx of [1, 1, 1, -1, -1, -1]) {
                await act(member, stepTo(member, dx));
                expect(member.upkeep(), `after step ${steps + 1}`).toBe(++steps);
            }
            expectInStep(party);
        });
    }

    it("a teammate's knockout that ends the fight ages only the player who acted", async () => {
        const party = await pair({ x: 6, y: 5 }, CLOSE);
        wireKnockout(party, 'host', () => undefined);
        await act(party.host, { type: 'attack', direction: 'right' });
        expect(party.host.upkeep()).toBe(1);
        expect(party.guest.upkeep()).toBe(0);
        await act(party.guest, WAIT);
        expect(party.guest.upkeep()).toBe(1);
        expectInStep(party);
    });

    it('a foe that steps into range while the guest’s step is on the wire', async () => {
        const party = await pair({ x: 60, y: 5 });
        // The guest steps on a floor where the foe is still far away…
        expect(party.guest.press(pace(party.guest, 0))).toBe(true);
        await vi.advanceTimersByTimeAsync(10);
        expect(party.guest.upkeep()).toBe(1);
        // …and the host has already ordered it next to the guest.
        party.host.sync.hostAnnounceEnemyAction(FIGHT.enemyId, 'move', 'left', { x: 26, y: 5 });
        await settle();
        expect(party.host.sync.round()).toBe(1); // the step was charged, and closed a round
        expect(party.guest.upkeep()).toBe(1);
        expectInStep(party);
    });

    it('a foe that leaves while the guest’s step is on the wire', async () => {
        const party = await pair({ x: 26, y: 5 });
        expect(party.guest.press(pace(party.guest, 0))).toBe(true);
        await vi.advanceTimersByTimeAsync(10);
        expect(party.guest.upkeep()).toBe(0);
        party.host.sync.hostAnnounceEnemyAction(FIGHT.enemyId, 'move', 'left', { x: 60, y: 5 });
        await settle();
        // Nothing charged the step: the next round's tick makes it up.
        while (party.host.sync.round() < 2) await act(party.host, WAIT);
        expect(party.guest.upkeep()).toBe(1);
        expectInStep(party);
    });
});

describe('a member who takes no turn is not aged', () => {
    for (const who of MEMBERS) {
        const other = who === 'host' ? 'guest' : 'host';

        it(`the ${who} standing far away while the other fights`, async () => {
            const party = await pair({ x: HOME[other === 'host' ? HOST : GUEST].x + 1, y: 5 });
            for (let turn = 0; turn < 6; turn++) await act(party[other], WAIT);
            expect(party[other].upkeep()).toBe(6);
            expect(party[who].upkeep()).toBe(0);
            expectInStep(party);
        });

        it(`the ${who} down while the other walks and waits`, async () => {
            const party = await pair();
            const { engine, player, sync } = party[who];
            // The host orders a faint only against HP it can see for itself.
            const { host } = party;
            host.sync.selfVitals = () => ({ hp: host.player.stats.hp, maxHp: host.player.stats.maxHp });
            // `DungeonScene.goDownNotOut`: the party plays on around the body.
            engine.mpSpectatorDown = () => {
                host.session.presence = host.session.presence.map(peer => ({ ...peer, hp: party.guest.player.stats.hp }));
                sync.reportSelfFainted();
                return true;
            };
            player.statuses.push(status('perishSong', 1));
            await act(party[who], WAIT);
            expect(player.stats.hp).toBe(0);
            expect(party.host.sync.isDownedShared(party[who].id)).toBe(true);
            const before = party[who].upkeep();
            for (let turn = 0; turn < 6; turn++) await act(party[other], turn % 2 ? WAIT : pace(party[other], 0));
            expect(party[other].upkeep()).toBe(6);
            expect(party[who].upkeep()).toBe(before);
            expectInStep(party);
        });
    }
});
