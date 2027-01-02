import { bootTurns } from '../helpers/boot-turns';
import { expect } from '../helpers/fixtures';
import { localSignalling } from '../helpers/nostr-relay';
import {
    allOnFloor, bootFloorPlayer, bringFoe, desyncs, expectInStep, floorMap, hostAndGuest, playRounds, setOutTogether,
    type FloorPlayer,
} from '../helpers/party-floor';
import { test } from '../helpers/turn-relay';
import { PARTY_FLOORS_DUNGEON, PARTY_FLOORS_RUN_SEED } from '../../src/testing/e2e-floor-seeds';
import EN from '../../public/i18n/en.json';

/**
 * A party's shared floor on two real clients, at two moments that must not
 * stop it (`coop-desync-causes.spec.ts` has the known causes one by one):
 *
 *   1. A Pitfall, with a wild Pokémon in range so every turn is a round. The
 *      player who falls waits for the party like one on the stairs, and the
 *      other plays rounds meanwhile. That player's engine used to stop there,
 *      so each of those rounds was a desync. The floor host falls first, and
 *      the vote's own timer takes the party down; then the guest falls, and
 *      the host's stairs do. Each time both land on one floor, in step.
 *      Whoever fell has the waiting screen until then, with the menu and the
 *      chat still theirs, and the other never does.
 *   2. The floor host's page goes away in the middle of a round the other has
 *      already acted in: that round closes, and the one left plays on. This
 *      plain goodbye worked before #3806 as well; it is held here so it stays.
 *      Their log says who left.
 *
 * What only two browsers show is the seam: the rounds, the vote and the
 * goodbye over a real link. COLD BOOT, twice, for `dojo-seal`'s reasons: two
 * players, each their own save and party session.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via a Node-scope helper.

/** Its wild Pokémon are no danger at level 100, and the floors this seed builds have no shop or story of their own. */
const DUNGEON = PARTY_FLOORS_DUNGEON;
/** What a teammate's stairs vote says to everyone else, up to its countdown. */
const VOTE_LINE = EN.dungeon.log.party['stairs-vote'].split('{{')[0];
/** What the log says of a teammate whose page closed. */
const leftLine = (name: string) => EN.dungeon.log.party['left-game'].replace('{{name}}', name);

test.describe.configure({ mode: 'serial' });

let a: FloorPlayer | null = null;
let b: FloorPlayer | null = null;

test.beforeAll(async ({ browser, turnRelay }) => {
    const signalling = localSignalling();
    const turn = bootTurns();
    [a, b] = await Promise.all([
        bootFloorPlayer(browser, { name: 'A', species: 'Charmander', dungeon: DUNGEON }, signalling, turnRelay, turn),
        bootFloorPlayer(browser, { name: 'B', species: 'Bulbasaur', dungeon: DUNGEON }, signalling, turnRelay, turn),
    ]);
    if (a && b) await setOutTogether(a, b, DUNGEON, PARTY_FLOORS_RUN_SEED);
});

test.afterAll(async () => {
    await Promise.all([a?.close(), b?.close()]);
});

/** How long a press may take to be taken before it is pressed again (`stepToStairsPrompt`'s bound). */
const PRESS_TAKEN_MS = 3_000;

/** Lay a Pitfall one step from the leader and step onto it. */
async function fallDown({ page }: FloorPlayer): Promise<void> {
    const trap = await page.waitForFunction(() => {
        const api = (window as any).__pmdTestApi;
        if (api.playerPromptOpen() !== true) return false;
        const at = api.dungeonState().player.position as { x: number; y: number };
        // An item too: picking it up is what a step onto its tile does, before any trap there.
        const taken = new Set([...api.stairs(), ...api.partyPeers(), ...api.roundState().liveEnemies, ...api.floorItems().items]
            .map((tile: { x: number; y: number }) => `${tile.x},${tile.y}`));
        for (const [key, dx, dy] of [['ArrowRight', 1, 0], ['ArrowLeft', -1, 0], ['ArrowDown', 0, 1], ['ArrowUp', 0, -1]] as const) {
            if (taken.has(`${at.x + dx},${at.y + dy}`) || !api.tileAt(at.x + dx, at.y + dy)?.walkableForLeader) continue;
            return { key, at: api.placeTrap('Pitfall', dx, dy) as { x: number; y: number } };
        }
        throw new Error('no open tile beside the leader for a Pitfall');
    }).then(handle => handle.jsonValue() as Promise<{ key: string; at: { x: number; y: number } }>);
    for (;;) {
        await page.waitForFunction(() => (window as any).__pmdTestApi.playerPromptOpen() === true);
        await page.keyboard.press(trap.key);
        const stepped = await page.waitForFunction(({ x, y }) => {
            const now = (window as any).__pmdTestApi.dungeonState().player.position;
            return now.x === x && now.y === y;
        }, trap.at, { timeout: PRESS_TAKEN_MS }).then(() => true, () => false);
        if (stepped) return;
    }
}

/** Rounds this player's own engine has played on the floor, not only heard of. */
const turnOf = ({ page }: FloorPlayer) =>
    page.evaluate(() => (window as any).__pmdTestApi.dungeonState().turnNumber as number);

/**
 * `faller` falls down a Pitfall with a foe in range, and `other` plays
 * `rounds` rounds before anything takes the party on. The one who fell plays
 * them as well, off the board: its engine has to, since the floor's next
 * events count on them (and when it hosts, nobody else orders them).
 */
async function fallsWhileTheOtherPlays(faller: FloorPlayer, other: FloorPlayer, rounds: number): Promise<void> {
    await fallDown(faller);
    await waitsInTheDark(faller, other);
    // The step was the faller's action in this round; the other's closes it.
    await other.page.waitForFunction(line => {
        const api = (window as any).__pmdTestApi;
        if (api.playerPromptOpen()) api.waitTurn();
        return (api.combatTrace().log as string[]).some(said => said.startsWith(line));
    }, VOTE_LINE);
    const from = await turnOf(faller);
    await playRounds([other], rounds);
    await faller.page.waitForFunction(turn => (window as any).__pmdTestApi.dungeonState().turnNumber >= turn, from + rounds);
}

const waitScreen = ({ page }: FloorPlayer) => page.getByTestId('floor-wait');

/** `faller` waits in the dark and is told why; `other` goes on seeing the floor. The menu and the chat answer meanwhile. */
async function waitsInTheDark(faller: FloorPlayer, other: FloorPlayer): Promise<void> {
    const words = EN.dungeon['floor-wait'];
    const screen = waitScreen(faller);
    await expect(screen.getByRole('heading', { name: words['title-pitfall'] })).toBeVisible();
    await expect(screen).toContainText(words.body);
    await expect(screen).toContainText(words.up.split('{{')[0].trim());
    await expect(screen).toContainText(/The team leaves in \d+s either way\./);
    await expect(waitScreen(other)).toHaveCount(0);
    const menu = faller.page.locator('app-dungeon-ground-menu lib-game-menu');
    await faller.page.keyboard.press('Escape');
    await expect(menu).toBeVisible();
    await faller.page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
}

/** Both stand on `floor`, on one map, and go on playing rounds there in step. */
async function playOnTogether(floor: number): Promise<[FloorPlayer, FloorPlayer]> {
    await allOnFloor([a!, b!], floor);
    for (const player of [a!, b!]) await expect(waitScreen(player)).toHaveCount(0);
    expect(await floorMap(b!.page), 'both built the same floor').toBe(await floorMap(a!.page));
    const [host, guest] = await hostAndGuest(a!, b!);
    await bringFoe(host);
    await playRounds([host, guest], 2);
    await expectInStep(host, guest);
    return [host, guest];
}

test('a Pitfall takes the party down together, and nobody stops playing for it', async () => {
    test.skip(!a || !b, 'game asset CDN unreachable here');
    let [host, guest] = await playOnTogether(1);

    // The floor host falls, and the vote's own timer takes both down.
    await fallsWhileTheOtherPlays(host, guest, 2);
    [host, guest] = await playOnTogether(2);

    // The guest falls, and the host takes the stairs in the vote.
    await fallsWhileTheOtherPlays(guest, host, 2);
    await host.page.evaluate(() => (window as any).__pmdTestApi.advanceFloor());
    await playOnTogether(3);
});

test('the floor host goes in the middle of a round, and the other player plays on', async () => {
    test.skip(!a || !b, 'game asset CDN unreachable here');
    // Whichever floor they are on: this test also runs alone (`--grep`).
    const floor = await a!.page.evaluate(() => (window as any).__pmdTestApi.dungeonState().floorNumber as number);
    const [host, guest] = await playOnTogether(floor);

    const hostName = await guest.page.evaluate(() => (window as any).__pmdTestApi.partyPeers()[0].name as string);

    // The guest has acted, and the round waits on the host, who never will.
    await guest.page.waitForFunction(() => (window as any).__pmdTestApi.playerPromptOpen() === true);
    const from = await turnOf(guest);
    await guest.page.evaluate(() => (window as any).__pmdTestApi.waitTurn());
    await host.page.waitForFunction(() => (window as any).__pmdTestApi.playerPromptOpen() === true);
    await host.page.close({ runBeforeUnload: false });

    await playRounds([guest], 4);
    await guest.page.waitForFunction(turn => (window as any).__pmdTestApi.dungeonState().turnNumber >= turn, from + 4);
    expect(await guest.page.evaluate(() => {
        const api = (window as any).__pmdTestApi;
        const { desync } = api.roundState();
        return { floor: api.dungeonState().floorNumber, hosts: api.isFloorHost(), peers: api.partyPeers().length, desync };
    })).toEqual({ floor, hosts: true, peers: 0, desync: null });
    expect(await desyncs(guest.page), 'the one left lost step').toEqual([]);
    const log = await guest.page.evaluate(() => (window as any).__pmdTestApi.combatTrace().log as string[]);
    expect(log.filter(said => said === leftLine(hostName)), `who left, said once in: ${log.join(' | ')}`).toHaveLength(1);
});
