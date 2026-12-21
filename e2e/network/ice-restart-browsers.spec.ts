import { chromium, expect, firefox, test, type Browser, type BrowserType, type LaunchOptions, type Page } from '@playwright/test';
import { createServer, type Server } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { startTurnServer, type TurnServer } from '../helpers/turn-server';
import type * as Gathering from '../../src/app/features/multiplayer/lib/bounded-ice-gathering';
import type * as Upkeep from '../../src/app/features/multiplayer/lib/peer-link-upkeep';

/**
 * An ICE restart over a live party link, in the browsers players use (@network).
 *
 * From 2026-12-03 every relayed link restarted ICE 20 s after it connected.
 * In Firefox the restart's offer or answer left before the new candidates
 * were gathered (`iceGatheringState` still read `complete` from the round
 * before), and Firefox fails a restarted link that cannot find a new pair
 * 5 s later: 63 of 65 restarts on Firefox killed the link, 0 of 106
 * elsewhere, and players were dropped about every 30 s. The suite drove
 * Chromium only, which keeps the old pair, so nothing here saw it.
 *
 * Two real browsers therefore run the game's own wrappers
 * (`upkeepPeerLinks` over `boundIceGathering`, bundled from `src/`) and
 * nothing else of the app, in all four pairings of Firefox and Chromium,
 * on a direct link and on one relayed by the suite's TURN server. With
 * Firefox at either end the restart must not run at all (Chromium
 * restarting toward Firefox goes silent even with a full set of
 * candidates); between Chromiums it must carry its candidates. No
 * namespaces: everything is on loopback, so this also runs where the
 * matrix (`webrtc-matrix.spec.ts`) cannot.
 */

const APP_ROOT = path.resolve(__dirname, '../..');
/** Firefox gives a restarted link 5 s to find a pair; watch past it. */
const WATCH_MS = 8_000;

const BROWSERS: Record<'firefox' | 'chromium', { type: BrowserType; options: LaunchOptions }> = {
    firefox: {
        type: firefox,
        options: { firefoxUserPrefs: { 'media.peerconnection.ice.loopback': true, 'media.peerconnection.ice.obfuscate_host_addresses': false } },
    },
    chromium: { type: chromium, options: { args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] } },
};
type BrowserName = keyof typeof BROWSERS;

/** What the page script below puts on `window`. */
interface LinkPage {
    pc: RTCPeerConnection;
    received: number;
    states: string[];
    descriptions: { type: string; candidates: number }[];
    offer(): Promise<string>;
    answer(sdp: string): Promise<string>;
    accept(sdp: string): Promise<void>;
    restart(): Promise<boolean>;
}

/** The game's wrappers as one browser script (`window.links`). */
async function bundledWrappers(): Promise<string> {
    const require = createRequire(path.join(APP_ROOT, 'package.json'));
    const { build } = createRequire(require.resolve('@angular/build/package.json'))('esbuild') as {
        build(options: object): Promise<{ outputFiles: { text: string }[] }>;
    };
    const { outputFiles } = await build({
        stdin: {
            contents: `export { boundIceGathering } from './bounded-ice-gathering'; export { upkeepPeerLinks, restartIceNow } from './peer-link-upkeep';`,
            resolveDir: path.join(APP_ROOT, 'src/app/features/multiplayer/lib'),
            loader: 'ts',
        },
        bundle: true,
        write: false,
        format: 'iife',
        globalName: 'links',
    });
    return outputFiles[0].text;
}

/** Runs in the page: one end of the link, its data channel, and what was seen on it. */
function installLink({ iceServers, relayOnly }: { iceServers: RTCIceServer[]; relayOnly: boolean }): void {
    const { links } = window as unknown as {
        links: typeof Upkeep & typeof Gathering;
    };
    const descriptions: LinkPage['descriptions'] = [];
    /** Counts the candidates each description leaves with, where the game sends it: once `setLocalDescription` resolves. */
    const Bounded = links.boundIceGathering(RTCPeerConnection, { capMs: 2_000, extendedCapMs: 5_000, backstopMs: 10_000 });
    class Counted extends Bounded {
        override async setLocalDescription(description?: RTCLocalSessionDescriptionInit): Promise<void> {
            await super.setLocalDescription(description);
            const local = this.localDescription;
            if (local) descriptions.push({ type: local.type, candidates: (local.sdp.match(/^a=candidate:/gm) ?? []).length });
        }
    }
    const Link = links.upkeepPeerLinks(Counted, { restartAfterMs: 600_000, restartTimeoutMs: 25_000 });
    const pc = new Link({ iceServers, iceTransportPolicy: relayOnly ? 'relay' : 'all' });
    const page: LinkPage = {
        pc,
        received: 0,
        states: [],
        descriptions,
        async offer() {
            use(pc.createDataChannel('data'));
            await pc.setLocalDescription(await pc.createOffer());
            return pc.localDescription!.sdp;
        },
        async answer(sdp) {
            await pc.setRemoteDescription({ type: 'offer', sdp });
            await pc.setLocalDescription();
            return pc.localDescription!.sdp;
        },
        accept: sdp => pc.setRemoteDescription({ type: 'answer', sdp }),
        restart: () => links.restartIceNow(pc),
    };
    const use = (channel: RTCDataChannel) => {
        channel.onmessage = () => { page.received++; };
        setInterval(() => {
            if (channel.readyState === 'open') channel.send('tick');
        }, 100);
    };
    pc.addEventListener('datachannel', event => use(event.channel));
    pc.addEventListener('iceconnectionstatechange', () => page.states.push(pc.iceConnectionState));
    Object.assign(window, { link: page });
}

type WithLink = Window & { link: LinkPage };
const received = (page: Page) => page.evaluate(() => (window as unknown as WithLink).link.received);

test.describe('an ICE restart keeps the link @network', () => {
    let site: Server;
    let origin: string;
    let turn: TurnServer;
    let wrappers: string;

    test.beforeAll(async () => {
        wrappers = await bundledWrappers();
        turn = await startTurnServer({ host: '127.0.0.1' });
        site = createServer((_request, response) => response.setHeader('content-type', 'text/html').end('<!doctype html>'));
        await new Promise<void>(resolve => site.listen(0, '127.0.0.1', resolve));
        origin = `http://127.0.0.1:${(site.address() as AddressInfo).port}/`;
    });
    test.afterAll(async () => {
        await turn?.close();
        await new Promise(resolve => (site ? site.close(resolve) : resolve(undefined)));
    });

    for (const relayOnly of [false, true]) {
        for (const from of Object.keys(BROWSERS) as BrowserName[]) {
            for (const to of Object.keys(BROWSERS) as BrowserName[]) {
                const restarts = from === 'chromium' && to === 'chromium';
                test(`${from} ${restarts ? 'restarts' : 'leaves alone'} a ${relayOnly ? 'relayed' : 'direct'} link to ${to}`, async () => {
                    const browsers: Browser[] = [];
                    try {
                        const open = async (name: BrowserName): Promise<Page> => {
                            const browser = await BROWSERS[name].type.launch(BROWSERS[name].options);
                            browsers.push(browser);
                            const page = await browser.newPage();
                            await page.goto(origin);
                            await page.addScriptTag({ content: wrappers });
                            const iceServers = relayOnly
                                ? [{ urls: `turn:${turn.host}:${turn.port}?transport=udp`, username: turn.username, credential: turn.credential }]
                                : [];
                            await page.evaluate(installLink, { iceServers, relayOnly });
                            return page;
                        };
                        const [a, b] = await Promise.all([open(from), open(to)]);

                        const offer = await a.evaluate(() => (window as unknown as WithLink).link.offer());
                        const answer = await b.evaluate(sdp => (window as unknown as WithLink).link.answer(sdp), offer);
                        await a.evaluate(sdp => (window as unknown as WithLink).link.accept(sdp), answer);
                        await expect.poll(() => received(a)).toBeGreaterThan(5);
                        await expect.poll(() => received(b)).toBeGreaterThan(5);

                        expect(await a.evaluate(() => (window as unknown as WithLink).link.restart())).toBe(restarts);
                        await a.waitForTimeout(WATCH_MS);

                        const before = [await received(a), await received(b)];
                        await a.waitForTimeout(1_000);
                        const after = [await received(a), await received(b)];
                        const seen = await Promise.all([a, b].map(page => page.evaluate(() => {
                            const { link } = window as unknown as WithLink;
                            return { states: link.states, descriptions: link.descriptions };
                        })));
                        const story = JSON.stringify({ [`${from} (offered)`]: seen[0], [`${to} (answered)`]: seen[1], before, after });
                        for (const side of seen) {
                            expect(side.states, story).not.toContain('failed');
                            // The first description, and the restart's if it ran: neither leaves without its candidates.
                            expect(side.descriptions.map(d => d.candidates > 0), story).toEqual(restarts ? [true, true] : [true]);
                        }
                        // The party's traffic still crosses, both ways.
                        expect(after[0], story).toBeGreaterThan(before[0]);
                        expect(after[1], story).toBeGreaterThan(before[1]);
                    } finally {
                        await Promise.all(browsers.map(browser => browser.close()));
                    }
                });
            }
        }
    }
});
