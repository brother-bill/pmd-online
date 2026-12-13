import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { replayAfterReload, bootPlayer, diagnose, logClock, readLifecycleLog, readParty, recordStep, test } from '../helpers/party-pair';
import type { Diagnosis, Player, PlayerSpec } from '../helpers/party-pair';
import { startWorldRelay } from '../helpers/world-relay';
import { closeDialog } from '../helpers/close-dialog';
import { expectSquareStaged, readSquareStaging, stagingCounts } from '../helpers/square-staged';
import type { WorldRelay } from '../helpers/world-relay';

/**
 * Can two players actually reach each other through Play Together, on
 * Chromium, on WebKit, and on one of each? (#1406, the two-browser
 * reproduction child of the iOS party report.) Run ONLY through its own
 * config, from `e2e/`:
 *
 *   npx playwright test --config=party-connectivity.config.ts --workers=2
 *
 * Unlike `zosma-party.spec.ts`, which closes every non-local WebSocket so
 * that the WORLD is all it can test, this probe keeps the public Nostr
 * signalling relays open: the P2P link is its subject. World visibility is
 * established FIRST and separately, over a local `apps/pmd-world`
 * (`helpers/world-relay.ts`), because a matching world party tag proves
 * nothing about P2P. The party is then made the way a player makes one:
 * Play Together, Create a party, the code typed into the other player's Join.
 *
 * A party link counts only when BOTH sides hold a party peer, BOTH received
 * that peer's presence over the room, and BOTH timed an app-level ping round
 * trip to it (`rttProbe`/`rttReply`, every 5 s): data in both directions.
 *
 * Steps, in order, on the same two players (each one is a named step, so a
 * failure says which):
 *   world      both join Zosma; each sees the other in the roster
 *   mismatch   A creates; B joins a DIFFERENT valid code. Nobody pairs, and
 *              B's diagnostics must say `no-pairing` (no network failure)
 *   cold-join  B (a page that has never been in a party) joins A's code
 *   reload     B reloads; `PartyRejoinService` must bring it back, and the
 *              square it comes back to must be whole: the walker, the
 *              buildings, the keepers and A's ghost, as before the reload
 *              (`helpers/square-staged.ts`; players saw only the ground
 *              after "Rejoined party" on 2026-12-03)
 *   lifecycle  synthetic `visibilitychange` hidden→visible on B. Records what
 *              the app does with it; it does NOT reproduce iOS suspending a
 *              page, which no desktop engine here can
 *   blocked    every non-local WebSocket on B is closed, B reloads and joins
 *              A's code by hand: `no-signalling`, whatever the engine
 *
 * `pair.expect` (the project's option): `required` for Chromium/Chromium,
 * the baseline this probe must reproduce or it is the probe that is broken;
 * `record` for any pair with WebKit, where the outcome IS the finding and the
 * assertion is that the diagnostics name it. Each step appends a sanitized
 * row to `test-results/party-connectivity/<project>.json` (or
 * `PMD_PARTY_RESULTS_DIR`): enums, counts and ms offsets only.
 *
 * COLD BOOT, twice: two players are two browser PROCESSES (not two contexts
 * of one, see `helpers/party-pair.ts`), each with its own save, party session
 * and world seat. Two pages on one machine still share one network: this
 * says nothing about an iPhone on a carrier NAT or a particular router.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via a Node-scope helper.

test.describe.configure({ mode: 'serial' });

const A_SPEC: PlayerSpec = { sub: '14061', alias: 'Brave Charmander #14061', starter: { nature: 'Docile', species: 'Charmander' } };
const B_SPEC: PlayerSpec = { sub: '14062', alias: 'Calm Bulbasaur #14062', starter: { nature: 'Docile', species: 'Bulbasaur' } };

/** How long a link may take to come up before the step records what it has. */
const LINK_BOUND_MS = 45_000;
/** How long a pair that must NOT link is watched for one. */
const NO_LINK_BOUND_MS = 20_000;

let relay: WorldRelay | undefined;
let a: Player;
let b: Player;
let code: string;
let linked = false;
const results: Record<string, unknown>[] = [];

const api = (page: Page) => ({
    shareCode: () => page.evaluate(() => (window as any).__pmdTestApi.partyState().code as string | null),
    world: () => page.evaluate(() => (window as any).__pmdTestApi.worldState() as { state: { state: string }; roster: { alias: string }[] }),
});

async function openPlayTogether(page: Page): Promise<Locator> {
    await page.evaluate(() => (window as any).__pmdTestApi.openHubStation('party'));
    const dialog = page.locator('app-party-dialog');
    await expect(dialog).toBeVisible();
    return dialog;
}

/** Play Together → type the code → Join, the way a player does. */
async function joinByHand(player: Player, typed: string): Promise<void> {
    const dialog = await openPlayTogether(player.page);
    await dialog.getByRole('textbox', { name: 'Party code' }).fill(typed);
    // The party's own Join, not the Zosma row's.
    await dialog.locator('.join-row').getByRole('button', { name: /^join$/i }).click();
    await expect(dialog.locator('.code')).toBeVisible();
    await closeDialog(dialog);
}

async function leaveByHand(player: Player): Promise<void> {
    const dialog = await openPlayTogether(player.page);
    await dialog.getByRole('button', { name: /^leave party$/i }).click();
    await expect(dialog.getByRole('button', { name: /^create a party$/i })).toBeVisible();
    await closeDialog(dialog);
}

/** A valid code that is not `of`: same alphabet, last character moved on one. */
function otherCode(of: string): string {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const last = alphabet[(alphabet.indexOf(of[5]) + 1) % alphabet.length];
    return `${of.slice(0, 5)}${last}`;
}

/** Both sides' readouts until both are paired or `boundMs` runs out; how long it took, or null. */
async function watchLink(boundMs: number): Promise<{ ms: number | null; diag: [Diagnosis, Diagnosis] }> {
    const started = Date.now();
    for (;;) {
        const [ra, rb] = await Promise.all([readParty(a.page), readParty(b.page)]);
        const diag: [Diagnosis, Diagnosis] = [diagnose(ra), diagnose(rb)];
        if (diag[0] === 'paired' && diag[1] === 'paired') return { ms: Date.now() - started, diag };
        if (Date.now() - started > boundMs) return { ms: null, diag };
        // A poll interval, not a wait FOR anything: the loop reads again.
        await a.page.waitForTimeout(1000);
    }
}

async function snapshot(step: string, extra: Record<string, unknown> = {}): Promise<void> {
    const [ra, rb] = await Promise.all([readParty(a.page), readParty(b.page)]);
    recordStep(test.info().project.name, results, {
        step,
        engines: `${a.engine}/${b.engine}`,
        ...extra,
        a: { diagnosis: diagnose(ra), partyPeers: ra.peers, presence: ra.presenceSpecies.length, rejoin: ra.rejoin, ...ra.connectivity },
        b: { diagnosis: diagnose(rb), partyPeers: rb.peers, presence: rb.presenceSpecies.length, rejoin: rb.rejoin, ...rb.connectivity },
    });
}

test.describe('Play Together across engines (#1406)', () => {
    test.beforeAll(async ({ pair }) => {
        const started = await startWorldRelay();
        if ('unavailable' in started) {
            test.skip(true, `no local Zosma relay: ${started.unavailable}`);
            return;
        }
        relay = started.relay;
        let booted: (Player | null)[];
        try {
            booted = await Promise.all([bootPlayer(pair.a, A_SPEC, relay), bootPlayer(pair.b, B_SPEC, relay)]);
        } catch (error) {
            // The exact execution limitation, recorded rather than guessed at.
            const reason = error instanceof Error ? error.message.split('\n')[0] : String(error);
            recordStep(test.info().project.name, results, { step: 'launch', engines: `${pair.a}/${pair.b}`, limitation: reason });
            test.skip(true, `could not launch ${pair.a}/${pair.b}: ${reason}`);
            return;
        }
        const [first, second] = booted;
        if (!first || !second) {
            await first?.browser.close();
            await second?.browser.close();
            test.skip(true, 'game asset CDN unreachable here');
            return;
        }
        a = first;
        b = second;
        recordStep(test.info().project.name, results, {
            step: 'launch',
            engines: `${pair.a}/${pair.b}`,
            versions: { a: a.browser.version(), b: b.browser.version() },
            userAgents: await Promise.all([a.page.evaluate(() => navigator.userAgent), b.page.evaluate(() => navigator.userAgent)]),
        });
    });

    test.afterAll(async () => {
        await Promise.all([a?.browser.close(), b?.browser.close()]);
        await relay?.stop();
    });

    test('world: both join Zosma and see each other, before any party exists', async () => {
        for (const player of [a, b]) {
            const dialog = await openPlayTogether(player.page);
            await dialog.locator('app-zosma-row li.recommended button.join').click();
            await expect.poll(async () => (await api(player.page).world()).state.state, { message: `${player.alias} never got into the world` }).toBe('in');
            await closeDialog(dialog);
        }
        await expect.poll(async () => (await api(a.page).world()).roster.some(e => e.alias === b.alias), { message: 'A never saw B in the world' }).toBe(true);
        await expect.poll(async () => (await api(b.page).world()).roster.some(e => e.alias === a.alias), { message: 'B never saw A in the world' }).toBe(true);
        // World presence is not a party link.
        expect((await readParty(a.page)).peers).toBe(0);
        recordStep(test.info().project.name, results, { step: 'world', engines: `${a.engine}/${b.engine}`, worldVisible: true });
    });

    test('mismatch: B holding a different valid code never meets A, and says so', async () => {
        const dialog = await openPlayTogether(a.page);
        await dialog.getByRole('button', { name: /^create a party$/i }).click();
        await expect(dialog.locator('.code')).toBeVisible();
        await closeDialog(dialog);
        code = (await api(a.page).shareCode())!;
        expect(code).toMatch(/^[A-Z2-9]{6}$/);

        await joinByHand(b, otherCode(code));
        const { ms, diag } = await watchLink(NO_LINK_BOUND_MS);
        await snapshot('mismatch', { boundMs: NO_LINK_BOUND_MS });
        expect(ms, 'two different codes linked').toBeNull();
        expect(diag[1], "B's diagnostics must read as a room nobody else is in").toBe('no-pairing');
        await leaveByHand(b);
    });

    test('cold-join: B types A\'s code into Play Together; both hold a party peer with data both ways', async ({ pair }) => {
        await joinByHand(b, code);
        const { ms, diag } = await watchLink(LINK_BOUND_MS);
        linked = ms !== null;
        await snapshot('cold-join', { boundMs: LINK_BOUND_MS, linkMs: ms });
        if (pair.expect === 'required') {
            expect(diag, 'the Chromium baseline must link').toEqual(['paired', 'paired']);
        } else {
            // The outcome is the finding; the diagnostics must name it as a
            // pairing outcome, not mistake it for no room or no signalling.
            expect(['paired', 'ice-failed', 'pairing-incomplete']).toContain(diag[0]);
            expect(['paired', 'ice-failed', 'pairing-incomplete']).toContain(diag[1]);
        }
    });

    test('reload: B reloads and PartyRejoinService brings it back to A', async () => {
        test.skip(!linked, 'the cold join never linked, so there is no party to rejoin');
        const before = await readSquareStaging(b.page);
        const reloadedAt = Date.now();
        await b.page.reload({ waitUntil: 'load' });
        await replayAfterReload(b, relay!);
        const { ms, diag } = await watchLink(LINK_BOUND_MS);
        const reloadToLinkMs = ms === null ? null : Date.now() - reloadedAt;
        // Read and recorded before any assertion, so a bare square is in the
        // results file on WebKit too (`record` pairs), not only in a failure.
        const unstaged = ms === null
            ? null
            : await expectSquareStaged(b.page, 'B back in the square after the rejoin', before).then(() => null, (error: unknown) => error);
        const square = {
            before: stagingCounts(before),
            after: stagingCounts(await readSquareStaging(b.page)),
            staged: ms !== null && unstaged === null,
        };
        await snapshot('reload', { boundMs: LINK_BOUND_MS, linkMsAfterHub: ms, reloadToLinkMs, square });
        expect(diag).toEqual(['paired', 'paired']);
        expect((await readParty(b.page)).rejoin).toBe('rejoined');
        if (unstaged) throw unstaged;
    });

    test('lifecycle: a synthetic hidden→visible on B, recorded (not iOS suspension)', async () => {
        test.skip(!linked, 'the cold join never linked');
        const since = await logClock(b.page);
        const flip = (state: 'hidden' | 'visible') =>
            b.page.evaluate((s: string) => {
                Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => s });
                Object.defineProperty(document, 'hidden', { configurable: true, get: () => s === 'hidden' });
                document.dispatchEvent(new Event('visibilitychange'));
            }, state);
        await flip('hidden');
        // A command, not a wait for anything: hold the page "hidden" for 5s.
        await b.page.waitForTimeout(5_000);
        await flip('visible');
        const { ms, diag } = await watchLink(LINK_BOUND_MS);
        await snapshot('lifecycle', { synthetic: true, linkMsAfterVisible: ms, log: await readLifecycleLog(b.page, since) });
        expect(diag).toEqual(['paired', 'paired']);
    });

    test('blocked: with every relay socket on B closed, B cannot even signal', async () => {
        await b.context.routeWebSocket(
            url => url.hostname !== 'localhost' && url.hostname !== '127.0.0.1',
            socket => socket.close(),
        );
        // A new document, so Trystero opens its relay sockets again, under the block.
        await b.page.reload({ waitUntil: 'load' });
        await replayAfterReload(b, relay!);
        if ((await api(b.page).shareCode()) === null) await joinByHand(b, code);
        const { ms, diag } = await watchLink(NO_LINK_BOUND_MS);
        await snapshot('blocked', { boundMs: NO_LINK_BOUND_MS });
        expect(ms).toBeNull();
        expect(diag[1]).toBe('no-signalling');
    });
});
