import type { BrowserContext, Route } from '@playwright/test';
import { bootTurns } from '../helpers/boot-turns';
import { expect } from '../helpers/fixtures';
import { localSignalling } from '../helpers/nostr-relay';
import { routeOnlineStanding } from '../helpers/online-standing';
import {
    allOnFloor, bootFloorPlayer, bringFoe, expectInStep, hostAndGuest, playRounds, setOutTogether, type FloorPlayer,
} from '../helpers/party-floor';
import { test } from '../helpers/turn-relay';
import { PARTY_FLOORS_DUNGEON, PARTY_FLOORS_RUN_SEED } from '../../src/testing/e2e-floor-seeds';

/**
 * A party whose run started without its server number asks again on its way
 * (doc 28 §3.1.4), on two real clients. The register does not answer as they
 * set out, and does from then on:
 *
 *   1. Floor 1: neither run has a number, and nobody asks again there.
 *   2. Floor 2: the floor host alone asks, for the floors from 3 on. Both
 *      agree on the number over the link, and neither uses it yet.
 *   3. Floor 3: each opens a run of its own under that one number, and both
 *      build the same floor from its coats, in step.
 *
 * What only two browsers show is the seam: the agreement over a real link and
 * the floor change that ends it, in two scenes. The rules, an older build, a
 * host that goes and whoever comes in later are unit-tested
 * (`late-run-number.spec.ts`).
 *
 * COLD BOOT, twice, for `dojo-seal`'s reasons: two players, each their own
 * save, account and party session.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via a Node-scope helper.

/** In the register's catalog, and with no shop or story of its own on the floors this seed builds. */
const DUNGEON = PARTY_FLOORS_DUNGEON;
const COAT_NUMBER = 987654321;

test.describe.configure({ mode: 'serial' });

/** The register's half of a run, for one player: what they asked it, and its answers. */
class Register {
    readonly numbers: { fromFloor?: number }[] = [];
    readonly runs: (string | null)[] = [];
    static open = false;

    constructor(private readonly user: number) {}

    async route(context: BrowserContext): Promise<void> {
        const json = (route: Route, status: number, body: unknown) =>
            route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
        await context.addInitScript(id => localStorage.setItem('pmd-auth-last-user', JSON.stringify({ id })), this.user);
        await context.route('**/api/auth/current-user', route => json(route, 200, { id: this.user, email: `${this.user}@example.test` }));
        await routeOnlineStanding(context);
        await context.route('**/api/pmd/registry/acquisition/numbers', route => {
            const { dungeonId, fromFloor } = route.request().postDataJSON() as { dungeonId: string; fromFloor?: number };
            this.numbers.push({ ...(fromFloor === undefined ? {} : { fromFloor }) });
            if (!Register.open) return json(route, 503, {});
            return json(route, 201, {
                protocolVersion: 1, numberKey: crypto.randomUUID(), dungeonId, coatNumber: COAT_NUMBER,
                issuedAt: new Date().toISOString(), fromFloor,
            });
        });
        await context.route('**/api/pmd/registry/acquisition/runs', route => {
            const { dungeonId, catalogVersion, numberKey } = route.request().postDataJSON() as Record<string, string | undefined>;
            this.runs.push(numberKey ?? null);
            return json(route, 201, {
                protocolVersion: 1, catalogVersion, runKey: crypto.randomUUID(), dungeonId, floors: 5,
                grantedAt: new Date().toISOString(), slotsUntil: new Date(Date.now() + 3_600_000).toISOString(),
                ...(numberKey ? { numberKey } : {}),
            });
        });
    }
}

let a: FloorPlayer | null = null;
let b: FloorPlayer | null = null;
const registers = { A: new Register(6301), B: new Register(6302) };

test.beforeAll(async ({ browser, turnRelay }) => {
    const signalling = localSignalling();
    const turn = bootTurns();
    const boot = (name: 'A' | 'B', species: string) => bootFloorPlayer(
        browser, { name, species, dungeon: DUNGEON, routes: context => registers[name].route(context) }, signalling, turnRelay, turn,
    );
    [a, b] = await Promise.all([boot('A', 'Charmander'), boot('B', 'Bulbasaur')]);
    if (a && b) await setOutTogether(a, b, DUNGEON, PARTY_FLOORS_RUN_SEED);
});

test.afterAll(async () => {
    await Promise.all([a?.close(), b?.close()]);
});

const parked = ({ page }: FloorPlayer) => page.evaluate(async id => {
    const row = await (window as any).__pmdTestApi.getRunState(id);
    return { coatSalt: row.coatSalt, numberKey: row.numberKey ?? null, lateNumber: row.lateNumber ?? null } as {
        coatSalt: number; numberKey: string | null; lateNumber: { numberKey: string; coatSalt: number; fromFloor: number } | null;
    };
}, DUNGEON);
const goDown = (players: readonly FloorPlayer[]) =>
    Promise.all(players.map(({ page }) => page.evaluate(() => (window as any).__pmdTestApi.advanceFloor())));

test('a number missed at the start reaches both players on a later floor, and both switch on the same one', async () => {
    test.skip(!a || !b, 'game asset CDN unreachable here');
    const players = [a!, b!];
    await allOnFloor(players, 1);
    // The starter asked before the first floor, once, and got no answer
    expect(registers.A.numbers).toEqual([{}]);
    await expect.poll(() => [registers.A.runs, registers.B.runs]).toEqual([[null], [null]]);

    Register.open = true;
    await goDown(players);
    await allOnFloor(players, 2);
    const [host] = await hostAndGuest(a!, b!);
    for (const player of players) {
        await expect.poll(() => parked(player), { message: `${player.name} never took the number` })
            .toMatchObject({ numberKey: null, lateNumber: { coatSalt: COAT_NUMBER, fromFloor: 3 } });
    }
    const [mine, theirs] = await Promise.all(players.map(parked));
    expect(theirs).toEqual(mine);
    // Only the host asked, and the floor underfoot has nothing to do with it
    const asked = { A: registers.A.numbers.slice(1), B: registers.B.numbers };
    expect(asked).toEqual({ A: host === a ? [{ fromFloor: 3 }] : [], B: host === a ? [] : [{ fromFloor: 3 }] });
    expect([registers.A.runs, registers.B.runs]).toEqual([[null], [null]]);

    await goDown(players);
    await allOnFloor(players, 3);
    const { numberKey } = mine.lateNumber!;
    await expect.poll(() => [registers.A.runs, registers.B.runs]).toEqual([[null, numberKey], [null, numberKey]]);
    const [orders, follows] = await hostAndGuest(a!, b!);
    await bringFoe(orders);
    await playRounds([orders, follows], 2);
    // The floor's state hash has every foe's coat in it
    await expectInStep(orders, follows);
    expect([registers.A.numbers.length + registers.B.numbers.length]).toEqual([2]);
});
