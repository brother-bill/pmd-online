import type { Browser, BrowserContext, Page } from '@playwright/test';
import { DUNGEON_ASSETS, assetsReachable, openApp, playFromMenu, waitForFloor } from './boot';
import type { BootTurn } from './boot-turns';
import { mirrorAssets } from './asset-mirror';
import { expect } from './fixtures';
import type { LocalSignalling } from './nostr-relay';
import { recordPeerConnections, selectedPairs, useTurnRelay, type TurnRelay } from './turn-relay';

/**
 * Two real clients on one dungeon floor, and what "in step" means there:
 * the same floor and map, the same place in the host's ordered stream with
 * the same state hash, and no desync in either event log.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via a Node-scope helper.

export interface FloorPlayer {
    name: string;
    page: Page;
    close(): Promise<void>;
}

export interface FloorPlayerSpec {
    name: string;
    species: string;
    /** Cleared for them already, so whoever sets out may enter it. */
    dungeon: string;
    /** Another build's server; the config's `baseURL` without one. */
    baseURL?: string;
    /** Run in the page before the game, on every load of it. */
    init?: () => void;
    /** Its own routes, over the 503 every other `/api` call gets: an account, a register. */
    routes?: (context: BrowserContext) => Promise<void>;
}

const VIEWPORT = { width: 1280, height: 720 } as const;
/** How long two pages on one machine may take to pair, signaling included. */
const LINK_BOUND_MS = 45_000;

/** A player at level 100 in the square, cold: its own context, save and party session. Null with no CDN. */
export async function bootFloorPlayer(
    browser: Browser, spec: FloorPlayerSpec, signalling: LocalSignalling, relay: TurnRelay, turn: BootTurn,
): Promise<FloorPlayer | null> {
    const context = await browser.newContext({ viewport: { ...VIEWPORT }, ...(spec.baseURL ? { baseURL: spec.baseURL } : {}) });
    await mirrorAssets(context);
    await context.addInitScript(recordPeerConnections);
    if (spec.init) await context.addInitScript(spec.init);
    await signalling.route(context);
    await context.route('**/api/**', route => route.fulfill({ status: 503, body: '{}' }));
    await spec.routes?.(context);
    const page = await context.newPage();
    await turn(() => openApp(page));
    if (!(await assetsReachable(page, DUNGEON_ASSETS))) {
        await context.close();
        return null;
    }
    // On the menu, before the square stands: a write there costs a frame each.
    await page.evaluate(async ({ species, dungeon }) => {
        const api = (window as any).__pmdTestApi;
        await api.completeQuiz('Docile', species);
        await api.setStoryFlag('team-alakazam-intro');
        await api.markCleared(dungeon);
        await api.resetLevels(100);
    }, { species: spec.species, dungeon: spec.dungeon });
    await playFromMenu(page, { starter: null });
    await useTurnRelay(page, relay);
    return { name: spec.name, page, close: () => context.close() };
}

/** `a` opens a party, `b` joins it by its code, and `a` sets out: both stand on the first floor. */
export async function setOutTogether(a: FloorPlayer, b: FloorPlayer, dungeon: string, seed: number): Promise<void> {
    await a.page.evaluate(() => (window as any).__pmdTestApi.openHubStation('party'));
    const aDialog = a.page.locator('app-party-dialog');
    await aDialog.getByRole('button', { name: /^create a party$/i }).click();
    await expect(aDialog.locator('.code')).toBeVisible();
    const code = await a.page.evaluate(() => (window as any).__pmdTestApi.partyState().code as string);
    await b.page.evaluate(() => (window as any).__pmdTestApi.openHubStation('party'));
    const bDialog = b.page.locator('app-party-dialog');
    await bDialog.getByRole('textbox', { name: 'Party code' }).fill(code);
    await bDialog.locator('.join-row').getByRole('button', { name: /^join$/i }).click();
    for (const { name, page } of [a, b]) {
        await expect
            .poll(() => page.evaluate(() => (window as any).__pmdTestApi.partyPeers().length as number),
                { message: `${name} never met the other player`, timeout: LINK_BOUND_MS })
            .toBe(1);
        for (const pair of await selectedPairs(page)) {
            expect([pair.local.type, pair.remote.type], `${name} paired off the relay`).toEqual(['relay', 'relay']);
        }
        await page.evaluate(() => (window as any).__pmdTestApi.closeDialogs());
    }
    expect(await a.page.evaluate(({ dungeon, seed }) => {
        const api = (window as any).__pmdTestApi;
        api.pinNextRunSeed(seed);
        return api.enterDungeon(dungeon);
    }, { dungeon, seed })).toBe(true);
    for (const { page } of [a, b]) await waitForFloor(page);
}

/** Every player plays on `floor` and sees the others there. */
export async function allOnFloor(players: readonly FloorPlayer[], floor: number): Promise<void> {
    for (const { page } of players) {
        await page.waitForFunction(({ floor, others }) => {
            const api = (window as any).__pmdTestApi;
            const peers = api.partyPeers() as { floor: number }[];
            return api.dungeonState().floorNumber === floor && api.playerPromptReady()
                && peers.length === others && peers.every(peer => peer.floor === floor);
        }, { floor, others: players.length - 1 });
    }
}

/** The floor's tiles, a row a line. */
export const floorMap = (page: Page): Promise<string> =>
    page.evaluate(() => {
        const api = (window as any).__pmdTestApi;
        const rows: string[] = [];
        for (let y = 0; api.tileAt(0, y); y++) {
            let row = '';
            for (let x = 0, tile = api.tileAt(0, y); tile; tile = api.tileAt(++x, y)) row += tile.type;
            rows.push(row);
        }
        return rows.join('\n');
    });

/** Which of the two orders the floor, once exactly one of them does: [host, guest]. */
export async function hostAndGuest(a: FloorPlayer, b: FloorPlayer): Promise<[FloorPlayer, FloorPlayer]> {
    const hosts = (page: Page) => page.evaluate(() => (window as any).__pmdTestApi.isFloorHost() as boolean);
    for (;;) {
        const [hostA, hostB] = await Promise.all([hosts(a.page), hosts(b.page)]);
        if (hostA !== hostB) return hostA ? [a, b] : [b, a];
    }
}

/**
 * Stand one of the floor's wild Pokémon by the players, as the floor host's
 * ordinary move, so the turns that follow are shared rounds (a round waits
 * for everybody within `DANGER_RANGE_TILES` of one).
 */
export async function bringFoe(host: FloorPlayer): Promise<void> {
    await host.page.waitForFunction(() => {
        const api = (window as any).__pmdTestApi;
        if (api.playerPromptOpen() !== true) return false;
        const at = api.dungeonState().player.position as { x: number; y: number };
        const party = [at, ...(api.partyPeers() as { x: number; y: number }[])];
        const reach = (x: number, y: number) => Math.max(...party.map(p => Math.max(Math.abs(p.x - x), Math.abs(p.y - y))));
        const tiles: { x: number; y: number }[] = [];
        for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) tiles.push({ x: at.x + dx, y: at.y + dy });
        const near = tiles.filter(t => reach(t.x, t.y) <= 4).sort((p, q) => reach(q.x, q.y) - reach(p.x, p.y));
        for (const { id } of api.roundState().liveEnemies as { id: string }[]) {
            if (near.some(t => api.stageEnemy(id, t.x, t.y))) return true;
        }
        return false;
    });
}

/** Every player passes their turn in each round until `rounds` more have closed on their own screen. */
export async function playRounds(players: readonly FloorPlayer[], rounds: number): Promise<void> {
    await Promise.all(players.map(({ page }) => page.evaluate(async count => {
        const api = (window as any).__pmdTestApi;
        const until = api.roundState().round + count;
        while (api.roundState().round < until) {
            if (api.playerPromptOpen()) api.waitTurn();
            await new Promise(requestAnimationFrame);
        }
    }, rounds)));
}

export interface DesyncLine {
    kind: string;
    detail: string;
}

/**
 * Every desync, hash mismatch and resync in this client's event log. The log
 * keeps its last `BALANCE.mpEventLogCap` lines, so read it once a floor.
 */
export const desyncs = (page: Page): Promise<DesyncLine[]> =>
    page.evaluate(() => ((window as any).__pmdTestApi.mpLog() as { kind: string; detail?: string }[])
        .filter(entry => entry.kind === 'floor-desync' || entry.kind === 'floor-resync')
        .map(({ kind, detail }) => ({ kind, detail: detail ?? '' })));

/** Both hold the same place in the host's stream, the same state there, and neither ever lost step. */
export async function expectInStep(a: FloorPlayer, b: FloorPlayer): Promise<void> {
    const read = (page: Page) => page.evaluate(() => {
        const { fingerprint, round, replaying } = (window as any).__pmdTestApi.roundState();
        return { ...fingerprint, round, replaying } as { floor: number; seq: number; hash: number; round: number; replaying: boolean };
    });
    for (;;) {
        const [x, y] = await Promise.all([read(a.page), read(b.page)]);
        // Two reads of one place in the stream are the only ones that compare.
        if (x.seq !== y.seq || x.replaying || y.replaying) continue;
        expect({ floor: y.floor, round: y.round, hash: y.hash }, `${b.name}'s floor is not ${a.name}'s at event ${x.seq}`)
            .toEqual({ floor: x.floor, round: x.round, hash: x.hash });
        break;
    }
    for (const { name, page } of [a, b]) expect(await desyncs(page), `${name} lost step`).toEqual([]);
}
