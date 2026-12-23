import { growHomeRooms } from '../../../shared/lib/home-layout/home-growth';
import { Injector, signal } from '@angular/core';
import type { FriendPlot } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { MODEL_HOMES } from '../config/model-homes';
import { HomeService } from './home.service';
import { HttpClient } from '@angular/common/http';
import { HomeResidentsService } from './home-residents.service';
import { HomeVisitStore } from './home-visit.store';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { SaveService } from '../../../core/services/save/save.service';
import { AppearanceService } from '../../../core/services/appearance/appearance.service';
import { StoryStateService } from '../../story/services/story-state.service';
import { tentRoom } from '../../../shared/lib/home-layout/placement';
import type { PeerPresence } from '../../multiplayer/services/party-session.service';
import { residentLook, type HomeSnapshot } from '../../../shared/lib/home-snapshot/home-snapshot';
import type { AccessoryLook } from '../../../shared/config/accessories.config';
import { FriendPlotsService } from './friend-plots.service';
import type { FriendPlotsRead } from './friend-plots.service';
import { parseGardenWater, parsePlotDirty } from '../../multiplayer/lib/parse';
import type { GardenWaterPayload, PlotDirtyPayload } from '../../multiplayer/lib/protocol';

/**
 * Two peers, in memory, over the `floor-sim.spec.ts` pattern (doc 22 §11):
 * no WebRTC, no browser, no scene — just two `HomeVisitStore`s wired through
 * a bus that behaves the way Trystero does.
 *
 * What this proves, which is exactly what T2c's acceptance asks for:
 *  1. the snapshot is **targeted** — only the peer standing on the plot gets
 *     it, and only once until it changes;
 *  2. a visitor **cannot mutate** the owner's home — structurally, not by
 *     policy: the store exposes no write and the received value never
 *     reaches a save;
 *  3. a visitor who has **never signed in** can live-visit.
 *
 * And for friend plots (doc 22 §6.4): a deed holder's `plotDirty` hint
 * makes the live host re-read its plots from api-time and send them in its
 * next `homeSnap` — which is the only thing any peer draws.
 */

/** The party bus: presence is broadcast, `homeSnap` is addressed. */
class Bus {
    readonly presence = new Map<string, PeerPresence>();
    /** Every homeSnap that crossed the wire — the targeting audit trail. */
    readonly sends: { from: string; to: string; body: unknown }[] = [];
    /** Every `plotDirty` hint, likewise addressed. */
    readonly hints: { from: string; to: string; body: unknown }[] = [];
    private readonly inboxes = new Map<string, FakeSession>();

    register(session: FakeSession): void {
        this.inboxes.set(session.selfId, session);
    }

    publish(peerId: string, presence: PeerPresence): void {
        this.presence.set(peerId, presence);
    }

    send(from: string, to: string, body: unknown): void {
        this.sends.push({ from, to, body });
        // Trystero delivers to the target and to nobody else. Round-tripping
        // through JSON is not ceremony: it is how a real payload arrives,
        // and it is what makes "the visitor got a COPY" true.
        this.inboxes.get(to)?.deliver(from, JSON.parse(JSON.stringify(body)));
    }

    hint(from: string, to: string, body: unknown): void {
        this.hints.push({ from, to, body });
        this.inboxes.get(to)?.deliverHint(from, JSON.parse(JSON.stringify(body)));
    }

    /** Every `gardenWater` request, likewise addressed (v2). */
    readonly waters: { from: string; to: string; body: unknown }[] = [];

    water(from: string, to: string, body: unknown): void {
        this.waters.push({ from, to, body });
        this.inboxes.get(to)?.deliverWater(from, JSON.parse(JSON.stringify(body)));
    }
}

/** A `PartySessionService` with the same surface and none of the network. */
class FakeSession {
    onHomeSnap?: (payload: unknown, fromPeerId: string) => void;
    onPlotDirty?: (payload: PlotDirtyPayload, fromPeerId: string) => void;
    onGardenWater?: (payload: GardenWaterPayload, fromPeerId: string) => void;
    private status: Record<string, unknown> = { location: 'hub', homeOwner: '' };

    constructor(
        readonly selfId: string,
        private readonly bus: Bus,
    ) {
        bus.register(this);
        this.broadcast();
    }

    isActive(): boolean {
        return true;
    }

    peers(): PeerPresence[] {
        return [...this.bus.presence.values()].filter(p => p.peerId !== this.selfId);
    }

    peersOnPlot(homeOwner: string): PeerPresence[] {
        return this.peers().filter(
            p => p.location === 'plot' && (p.homeOwner ?? '') === homeOwner,
        );
    }

    visitorsOnMyPlot(): PeerPresence[] {
        return this.peersOnPlot(this.selfId);
    }

    updateLocalStatus(patch: Record<string, unknown>): void {
        this.status = { ...this.status, ...patch };
        this.broadcast();
    }

    sendHomeSnap(snapshot: unknown, toPeerId: string): void {
        this.bus.send(this.selfId, toPeerId, snapshot);
    }

    deliver(fromPeerId: string, payload: unknown): void {
        this.onHomeSnap?.(payload, fromPeerId);
    }

    sendPlotDirty(payload: PlotDirtyPayload, toPeerId: string): void {
        this.bus.hint(this.selfId, toPeerId, payload);
    }

    /** The real session parses before it hands on; so does this one. */
    deliverHint(fromPeerId: string, payload: unknown): void {
        const hint = parsePlotDirty(payload);
        if (hint) this.onPlotDirty?.(hint, fromPeerId);
    }

    sendGardenWater(payload: GardenWaterPayload, toPeerId: string): boolean {
        this.bus.water(this.selfId, toPeerId, payload);
        return true;
    }

    /** Parsed first, as the real session does. */
    deliverWater(fromPeerId: string, payload: unknown): void {
        const request = parseGardenWater(payload);
        if (request) this.onGardenWater?.(request, fromPeerId);
    }

    /** Simulate quitting the game: presence stops, peers stop seeing us. */
    drop(): void {
        this.bus.presence.delete(this.selfId);
    }

    private broadcast(): void {
        this.bus.publish(this.selfId, {
            peerId: this.selfId,
            name: `${this.selfId} team`,
            species: 'Pikachu',
            badge: '🥉',
            rankTier: 2,
            floor: 0,
            hp: 10,
            maxHp: 10,
            x: 0,
            y: 0,
            lastSeen: 0,
            ...this.status,
        } as PeerPresence);
    }
}

/** The owner's house. `buildMine` is the only thing the visit store reads. */
class FakeHomes {
    snapshot: HomeSnapshot | null = ownerHome();
    buildCount = 0;

    async buildMine(): Promise<HomeSnapshot | null> {
        this.buildCount++;
        return this.snapshot;
    }

    async fetchHome(): Promise<HomeSnapshot | null> {
        return null; // no server in this sim — live visits must not need one
    }

    async fetchVisitHome(): Promise<null> {
        return null; // nor an account copy: an async visit here finds nobody home
    }
}

function ownerHome(): HomeSnapshot {
    return {
        tier: 1,
        // The ground and the structure ride the snapshot since W5a (doc 33 §3).
        terrain: 'forest',
        house: 'house',
        rooms: [
            {
                id: 'main',
                w: 8,
                h: 6,
                placed: [
                    {
                        instanceId: 'chest-1',
                        furnitureId: 'chest',
                        x: 2,
                        y: 2,
                        rot: 0,
                        layer: 'object',
                    },
                ],
            },
        ],
        residents: [{ species: 'Bidoof', shiny: false }],
        teamName: 'Owner Team',
        leaderSpecies: 'Chikorita',
        badge: '🥈',
        rankTier: 3,
        visibility: 'private',
        updatedAt: '',
    };
}

interface Peer {
    id: string;
    session: FakeSession;
    homes: FakeHomes;
    plots: FakeFriendPlots;
    store: HomeVisitStore;
}

/**
 * The account half: api-time's plot rows for this peer's own road. A guest
 * (`viewerId` null) has none — which is every peer, unless a spec signs one in.
 */
class FakeFriendPlots {
    readonly viewerId = signal<number | null>(null);
    readonly mineChanged = signal(0);
    rows: FriendPlot[] = [0, 1, 2].map(slot => plotRow(slot));
    readonly plots = vi.fn(async (_host: number | 'mine'): Promise<FriendPlotsRead> => ({
        ok: true,
        plots: this.rows.map(row => ({ ...row, placed: [...row.placed] })),
        viewer: { isFriend: false, canBuy: false, ownedSlot: null },
    }));
}

function plotRow(slot: number, version = 0, placed: FriendPlot['placed'] = [], owner: number | null = null): FriendPlot {
    return {
        slot,
        owner: owner === null ? null : { userId: owner, teamName: `Team ${owner}`, alias: 'Calm Eevee', aliasAvatar: 'Eevee', leaderSpecies: null, rankTier: 2 },
        mayDecorate: owner !== null,
        placed,
        version,
        updatedAt: '2026-10-16T00:00:00Z',
    };
}

/** One peer = one injector, because a peer is one device. */
function makePeer(id: string, bus: Bus): Peer {
    const session = new FakeSession(id, bus);
    const homes = new FakeHomes();
    const plots = new FakeFriendPlots();
    const injector = Injector.create({
        providers: [
            { provide: PartySessionService, useValue: session },
            { provide: HomeService, useValue: homes },
            { provide: FriendPlotsService, useValue: plots },
            { provide: HomeVisitStore, useClass: HomeVisitStore, deps: [] },
        ],
    });
    return { id, session, homes, plots, store: injector.get(HomeVisitStore) };
}

/** Drive the owner's host tick by hand — no timers in a sim. */
async function hostTick(peer: Pick<Peer, 'store'>): Promise<void> {
    await (peer.store as unknown as { serveVisitors(): Promise<void> }).serveVisitors();
}

describe('two-peer home visiting (doc 22 §6.1, T2c acceptance)', () => {
    let bus: Bus;
    let owner: Peer;
    let visitor: Peer;
    let bystander: Peer;

    beforeEach(() => {
        bus = new Bus();
        owner = makePeer('owner', bus);
        visitor = makePeer('visitor', bus);
        bystander = makePeer('bystander', bus);
        // Only the owner hosts; the visitor still needs its receive handler.
        for (const peer of [owner, visitor, bystander]) {
            peer.session.onHomeSnap = (payload, from) =>
                (peer.store as unknown as {
                    receiveSnap(p: unknown, f: string): void;
                }).receiveSnap(payload, from);
            peer.session.onPlotDirty = (payload, from) =>
                (peer.store as unknown as {
                    receivePlotDirty(p: PlotDirtyPayload, f: string): void;
                }).receivePlotDirty(payload, from);
        }
    });

    it('sends the snapshot ONLY to the peer standing on the plot', async () => {
        // The bystander is on a plot too — their own. Nobody visits anybody.
        bystander.session.updateLocalStatus({
            location: 'plot',
            homeOwner: bystander.id,
        });
        await hostTick(owner);
        expect(bus.sends).toHaveLength(0);

        const visit = visitor.store.begin({
            kind: 'live',
            peerId: owner.id,
            teamName: 'Owner Team',
        });
        await hostTick(owner);
        const state = await visit;

        expect(bus.sends).toHaveLength(1);
        expect(bus.sends[0]).toMatchObject({ from: owner.id, to: visitor.id });
        expect(state.status).toBe('ready');
        expect(state.source).toBe('peer');
        expect(state.snapshot!.teamName).toBe('Owner Team');
        // The bystander, on their own plot, received nothing at all
        expect(bystander.store.snapshot()).toBeNull();
    });

    it('does not re-send an unchanged house on every tick', async () => {
        const visit = visitor.store.begin({
            kind: 'live',
            peerId: owner.id,
            teamName: 'Owner Team',
        });
        await hostTick(owner);
        await visit;

        await hostTick(owner);
        await hostTick(owner);
        expect(bus.sends).toHaveLength(1);
    });

    it('re-sends after an editor commit while the visitor is inside', async () => {
        const visit = visitor.store.begin({
            kind: 'live',
            peerId: owner.id,
            teamName: 'Owner Team',
        });
        await hostTick(owner);
        await visit;

        // The owner redecorates and closes the editor (doc 22 §6.1)
        owner.homes.snapshot = {
            ...ownerHome(),
            rooms: [
                {
                    id: 'main',
                    w: 8,
                    h: 6,
                    placed: [
                        {
                            instanceId: 'bed-1',
                            furnitureId: 'bed',
                            x: 1,
                            y: 1,
                            rot: 0,
                            layer: 'object',
                        },
                    ],
                },
            ],
        };
        owner.store.notifyHomeChanged();
        await hostTick(owner);

        expect(bus.sends).toHaveLength(2);
        // The room changed under the visitor's feet — which is the point
        expect(visitor.store.snapshot()!.rooms[0].placed[0].furnitureId).toBe('bed');
    });

    it('sends floor growth and the new room to a visitor already inside', async () => {
        const visit = visitor.store.begin({ kind: 'live', peerId: owner.id, teamName: 'Owner Team' });
        await hostTick(owner);
        await visit;
        const before = ownerHome();
        owner.homes.snapshot = { ...before, tier: 3,
            rooms: growHomeRooms(3, before.rooms.map(room => ({ ...room }))) as unknown as HomeSnapshot['rooms'],
        };
        // The host compares snapshots each tick, so bank purchases do not
        // depend on the owner opening or closing the furniture editor.
        await hostTick(owner);
        const received = visitor.store.snapshot()!;
        expect(received.rooms).toEqual(owner.homes.snapshot.rooms);
        expect(received.rooms[0]).toMatchObject({ w: 12, h: 8, placed: [{ x: 4, y: 2 }] });
        expect(received.rooms[1]).toMatchObject({ id: 'ext', w: 8, h: 6 });
        expect(visitor.store.readOnly()).toBe(true);
    });

    it('a visitor cannot mutate the owner: the copy is a copy', async () => {
        const visit = visitor.store.begin({
            kind: 'live',
            peerId: owner.id,
            teamName: 'Owner Team',
        });
        await hostTick(owner);
        await visit;

        // MP-1, structurally: there is no write on the store to call, so the
        // strongest thing a hostile visitor can do is scribble on the object
        // it was handed. Prove that lands nowhere.
        const received = visitor.store.snapshot()!;
        received.rooms[0].placed.push({
            instanceId: 'hostile-1',
            furnitureId: 'chest',
            x: 5,
            y: 5,
            rot: 0,
            layer: 'object',
        });
        received.teamName = 'Pwned';

        const ownerSide = await owner.homes.buildMine();
        expect(ownerSide!.rooms[0].placed).toHaveLength(1);
        expect(ownerSide!.teamName).toBe('Owner Team');
        // And the visit store exposes nothing that could push it back
        expect((visitor.store as unknown as Record<string, unknown>)['save']).toBeUndefined();
    });

    it('drops a hostile payload rather than rendering it', async () => {
        const visit = visitor.store.begin({
            kind: 'live',
            peerId: owner.id,
            teamName: 'Owner Team',
        });
        // The "owner" answers with garbage instead of a house
        owner.session.sendHomeSnap({ rooms: 'not-a-room', evil: true }, visitor.id);
        const state = await visit;

        expect(state.status).toBe('empty');
        expect(state.snapshot).toBeNull();
    });

    it('a guest who never signed in can live-visit (and a guest can host)', async () => {
        // Neither peer has an auth token anywhere in this sim: `buildMine`
        // is a local read and `homeSnap` is the party layer. Sign-in gates
        // publishing (doc 22 §6.2) and nothing else.
        const visit = visitor.store.begin({
            kind: 'live',
            peerId: owner.id,
            teamName: 'Owner Team',
        });
        await hostTick(owner);
        const state = await visit;

        expect(state.status).toBe('ready');
        expect(state.snapshot!.rooms[0].placed[0].furnitureId).toBe('chest');
    });

    it('an owner whose house cannot be built sends nothing, and the visitor is told so', async () => {
        owner.homes.snapshot = null; // a local save no peer could draw
        vi.useFakeTimers();
        try {
            const visit = visitor.store.begin({
                kind: 'live',
                peerId: owner.id,
                teamName: 'Owner Team',
            });
            await hostTick(owner);
            expect(bus.sends).toHaveLength(0);
            await vi.advanceTimersByTimeAsync(BALANCE.homeVisitSnapTimeoutMs + 10);
            const state = await visit;
            expect(state.status).toBe('empty');
        } finally {
            vi.useRealTimers();
        }
    });

    it('presence carries the plot key, so ghosts filter by house', async () => {
        const visit = visitor.store.begin({
            kind: 'live',
            peerId: owner.id,
            teamName: 'Owner Team',
        });
        await hostTick(owner);
        await visit;
        bystander.session.updateLocalStatus({
            location: 'plot',
            homeOwner: bystander.id,
        });

        // From the owner's doorstep: the visitor is here, the bystander is
        // on their own plot and is nowhere to be seen (doc 22 §6.1).
        expect(owner.session.peersOnPlot(owner.id).map(p => p.peerId)).toEqual([visitor.id]);
        expect(visitor.store.plotKey()).toBe(owner.id);
        expect(bystander.store.plotKey()).toBe(bystander.id);
    });

    it('the owner leaving ends the visit', async () => {
        const visit = visitor.store.begin({
            kind: 'live',
            peerId: owner.id,
            teamName: 'Owner Team',
        });
        await hostTick(owner);
        await visit;
        expect(visitor.store.checkHostStillPresent()).toBe(true);

        owner.session.drop();
        expect(visitor.store.checkHostStillPresent()).toBe(false);
        expect(visitor.store.visit()!.status).toBe('gone');
    });

    it('going home clears the visit and the plot key', async () => {
        const visit = visitor.store.begin({
            kind: 'live',
            peerId: owner.id,
            teamName: 'Owner Team',
        });
        await hostTick(owner);
        await visit;

        visitor.store.end();
        expect(visitor.store.visit()).toBeNull();
        expect(visitor.store.readOnly()).toBe(false);
        expect(visitor.store.plotKey()).toBe(visitor.id);
    });

    it('forgets a visitor who left, so a return visit gets a fresh copy', async () => {
        const visit = visitor.store.begin({
            kind: 'live',
            peerId: owner.id,
            teamName: 'Owner Team',
        });
        await hostTick(owner);
        await visit;

        visitor.store.end();
        await hostTick(owner); // nobody on the plot — the memo is dropped

        const again = visitor.store.begin({
            kind: 'live',
            peerId: owner.id,
            teamName: 'Owner Team',
        });
        await hostTick(owner);
        await again;
        expect(bus.sends).toHaveLength(2);
    });

    describe('friend plots on a live road (doc 22 §6.4)', () => {
        let now: number;
        const crate = { instanceId: 'crate-1', furnitureId: 'crate', x: 2, y: 3, rot: 0, layer: 'object' };
        const sentPlots = () => (bus.sends.at(-1)!.body as HomeSnapshot).plots;

        beforeEach(() => {
            now = 1_000_000;
            vi.spyOn(Date, 'now').mockImplementation(() => now);
            // The owner is signed in as account 1; the visitor holds slot 0.
            owner.plots.viewerId.set(1);
            owner.plots.rows[0] = plotRow(0, 4, [], 2);
        });

        async function visitOwner(peer: Peer): Promise<void> {
            const visit = peer.store.begin({ kind: 'live', peerId: owner.id, teamName: 'Owner Team' });
            await hostTick(owner);
            await visit;
        }

        it('a signed-in host sends its road with its house; a guest host sends none', async () => {
            await visitOwner(visitor);
            expect(owner.plots.plots).toHaveBeenCalledExactlyOnceWith('mine');
            expect(sentPlots()).toMatchObject({ host: 1, plots: [{ slot: 0, version: 4, owner: { userId: 2 } }, { slot: 1 }, { slot: 2 }] });
            expect(visitor.store.snapshot()!.plots!.host).toBe(1);

            owner.plots.viewerId.set(null);
            owner.homes.snapshot = { ...ownerHome(), teamName: 'Guest now' };
            await hostTick(owner);
            expect(sentPlots()).toBeUndefined();
        });

        it('the hint makes the host re-read and re-send; peers draw only the homeSnap it sends', async () => {
            await visitOwner(visitor);
            await visitOwner(bystander);
            const reads = owner.plots.plots.mock.calls.length;

            // The deed holder saved (api-time now has version 5 with a crate)…
            owner.plots.rows[0] = plotRow(0, 5, [crate], 2);
            visitor.store.notifyPlotSaved(0, 5);
            expect(bus.hints).toEqual([{ from: visitor.id, to: owner.id, body: { slot: 0, version: 5 } }]);
            // …and the hint itself carries nothing a peer could draw.
            expect(bystander.store.snapshot()!.plots!.plots[0].placed).toEqual([]);

            now += BALANCE.plotDirtyRefetchMinMs;
            await hostTick(owner);
            expect(owner.plots.plots).toHaveBeenCalledTimes(reads + 1);
            expect(owner.plots.plots).toHaveBeenLastCalledWith('mine');
            for (const peer of [visitor, bystander]) {
                expect(peer.store.snapshot()!.plots!.plots[0]).toMatchObject({ version: 5, placed: [crate] });
            }
        });

        it('believes a hint only as far as one read per window, from someone on the plot, about something newer', async () => {
            await visitOwner(visitor);
            const reads = () => owner.plots.plots.mock.calls.length;
            const before = reads();
            now += BALANCE.plotDirtyRefetchMinMs;

            // A peer who is not standing on my plot has no deed here to save.
            bystander.session.sendPlotDirty({ slot: 0, version: 9 }, owner.id);
            // A version I already hold is old news.
            visitor.store.notifyPlotSaved(0, 4);
            // Garbage never reaches the store at all.
            visitor.session.sendPlotDirty({ slot: 7, version: -1 } as never, owner.id);
            await hostTick(owner);
            expect(reads()).toBe(before);

            // A flood inside one window is one read, and the next window's.
            for (let version = 5; version < 25; version++) visitor.store.notifyPlotSaved(0, version);
            await hostTick(owner);
            await hostTick(owner);
            expect(reads()).toBe(before + 1);
            visitor.store.notifyPlotSaved(0, 30);
            await hostTick(owner);
            expect(reads()).toBe(before + 1);
            now += BALANCE.plotDirtyRefetchMinMs;
            await hostTick(owner);
            expect(reads()).toBe(before + 2);
        });

        it('a permission or eviction the host makes is re-read without any hint', async () => {
            await visitOwner(visitor);
            owner.plots.rows[0] = { ...plotRow(0, 4, [], 2), mayDecorate: false };
            owner.plots.mineChanged.update(n => n + 1);
            now += BALANCE.plotDirtyRefetchMinMs;
            await hostTick(owner);
            expect(visitor.store.snapshot()!.plots!.plots[0].mayDecorate).toBe(false);
        });

        it('only a live visit hints: an async road has nobody to tell', async () => {
            await visitor.store.begin({ kind: 'async', userId: '1', teamName: 'Owner Team' });
            visitor.store.notifyPlotSaved(0, 5);
            expect(bus.hints).toEqual([]);
        });
    });

    describe('a friend\'s water (v2, doc 31 §2.4)', () => {
        let now: number;
        let granted: [string, string, string][];

        beforeEach(() => {
            now = 1_000_000;
            vi.spyOn(Date, 'now').mockImplementation(() => now);
            granted = [];
            for (const peer of [owner, visitor, bystander]) {
                peer.session.onGardenWater = (payload, from) =>
                    (peer.store as unknown as {
                        receiveGardenWater(p: GardenWaterPayload, f: string): void;
                    }).receiveGardenWater(payload, from);
            }
            owner.store.setVisitorWaterHandler((roomId, instanceId, visitorId) => granted.push([roomId, instanceId, visitorId]));
        });

        it('a visitor on the plot asks its owner, and only its owner, to water', async () => {
            const visit = visitor.store.begin({ kind: 'live', peerId: owner.id, teamName: 'Owner Team' });
            await hostTick(owner);
            await visit;
            expect(visitor.store.sendGardenWater('yard', 'flowers_town_1-1')).toBe(true);
            expect(bus.waters).toEqual([{ from: visitor.id, to: owner.id, body: { roomId: 'yard', instanceId: 'flowers_town_1-1' } }]);
            expect(granted).toEqual([['yard', 'flowers_town_1-1', visitor.id]]);
        });

        it('takes one request a visitor per window, and none from a peer who is not on the plot or is garbage', async () => {
            const visit = visitor.store.begin({ kind: 'live', peerId: owner.id, teamName: 'Owner Team' });
            await hostTick(owner);
            await visit;
            visitor.store.sendGardenWater('yard', 'a');
            visitor.store.sendGardenWater('yard', 'b');
            expect(granted).toHaveLength(1);
            now += BALANCE.gardenV2.visitorWaterMinMs;
            visitor.store.sendGardenWater('yard', 'b');
            expect(granted).toHaveLength(2);

            bystander.session.sendGardenWater({ roomId: 'yard', instanceId: 'a' }, owner.id);
            visitor.session.sendGardenWater({ roomId: '', instanceId: 'a' } as never, owner.id);
            expect(granted).toHaveLength(2);
        });

        it('an async visit has nobody to ask', async () => {
            await visitor.store.begin({ kind: 'async', userId: '1', teamName: 'Owner Team' });
            expect(visitor.store.sendGardenWater('yard', 'a')).toBe(false);
            expect(bus.waters).toEqual([]);
        });
    });
});

/**
 * A tier-0 host through the REAL producer: `HomeService.buildMine` over a
 * campsite save, a story cast and nobody signed in, served by the real host
 * tick. Only the save, the cast, the residents and the party are stand-ins.
 */
function makeCampsitePeer(id: string, bus: Bus) {
    const session = new FakeSession(id, bus);
    const cast = { hero: 'Pikachu' as string | null };
    const looks = new Map<string, AccessoryLook>();
    const save = {
        // Private on purpose: visibility gates the server copy, not a party
        // visitor on the doorstep (`serveVisitors`).
        getHome: vi.fn(async () => ({ id: 'main', tier: 0, terrain: 'cavestop', house: 'house', visibility: 'private', updatedAt: '' })),
        getProfile: vi.fn(async () => ({ teamName: 'Camp Team', rankPoints: 0 })),
        // Today's leader is on another starter line: the tent must not follow it.
        getLeader: vi.fn(async () => ({ species: 'Squirtle' })),
        updateHome: vi.fn(),
    };
    const injector = Injector.create({
        providers: [
            { provide: PartySessionService, useValue: session },
            { provide: PmdAuthService, useValue: { accountVersion: 0, isSignedIn: () => false, renewSession: async () => false } },
            { provide: SaveService, useValue: save },
            { provide: HomeResidentsService, useValue: { residents: async () => [{ id: 'r-pichu', species: 'Pichu', shiny: true }] } },
            // Each resident's saved look and nudges, by roster id (parent #7316).
            { provide: AppearanceService, useValue: { getLook: async (id: string) => looks.get(id) ?? { ids: [], fit: {} } } },
            {
                provide: StoryStateService,
                useValue: {
                    cast: async () => cast.hero
                        ? { original: { hero: { species: cast.hero }, partner: { species: 'Eevee' } }, current: { hero: { species: 'Eevee' } } }
                        : null,
                },
            },
            // The host only builds its snapshot here: nothing is published.
            { provide: HttpClient, useValue: {} },
            { provide: HomeService, useClass: HomeService, deps: [] },
            // Signed out, so no friend plots to send (doc 22 §6.4).
            { provide: FriendPlotsService, useValue: new FakeFriendPlots() },
            { provide: HomeVisitStore, useClass: HomeVisitStore, deps: [] },
        ],
    });
    return { id, session, save, cast, looks, store: injector.get(HomeVisitStore) };
}

describe('visiting a tier-0 campsite (doc 22 §3.3, the canonical tent)', () => {
    let bus: Bus;
    let host: ReturnType<typeof makeCampsitePeer>;
    let visitor: Peer;
    let fetchSpy: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        fetchSpy = vi.fn();
        vi.stubGlobal('fetch', fetchSpy);
        bus = new Bus();
        host = makeCampsitePeer('host', bus);
        visitor = makePeer('visitor', bus);
        visitor.session.onHomeSnap = (payload, from) =>
            (visitor.store as unknown as { receiveSnap(p: unknown, f: string): void }).receiveSnap(payload, from);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('a signed-out host sends its starter tent on its own ground, with no request', async () => {
        const visit = visitor.store.begin({ kind: 'live', peerId: host.id, teamName: 'Camp Team' });
        await hostTick(host);
        const state = await visit;

        expect(bus.sends).toHaveLength(1);
        expect(bus.sends[0]).toMatchObject({ from: host.id, to: visitor.id });
        expect(state.status).toBe('ready');
        expect(state.snapshot).toMatchObject({
            tier: 0, terrain: 'cavestop', house: 'tent_pikachu', teamName: 'Camp Team', leaderSpecies: 'Squirtle',
            residents: [{ species: 'Pichu', shiny: true }],
        });
        expect(JSON.parse(JSON.stringify(state.snapshot!.rooms))).toEqual([tentRoom()]);
        expect(fetchSpy).not.toHaveBeenCalled();
        // The visitor's own house was never built: nothing of theirs is drawn.
        expect(visitor.homes.buildCount).toBe(0);
    });

    it("the visitor's copy dresses the host's residents in their looks, nudges and all (parent #7316)", async () => {
        const fit = { hat: { x: 2, y: -1, rotation: 15, layer: 'behind' as const } };
        host.looks.set('r-pichu', { ids: ['straw-hat'], fit });
        const visit = visitor.store.begin({ kind: 'live', peerId: host.id, teamName: 'Camp Team' });
        await hostTick(host);
        const state = await visit;

        expect(state.snapshot!.residents).toEqual([
            { species: 'Pichu', shiny: true, accessories: ['straw-hat'], fit: ['hat_2_-1_b_r15'] },
        ]);
        expect(residentLook(state.snapshot!.residents[0])).toEqual({ ids: ['straw-hat'], fit });
    });

    it('re-sends the tent when the host\'s hero evolves, and stands the plain tent for an absent cast', async () => {
        const visit = visitor.store.begin({ kind: 'live', peerId: host.id, teamName: 'Camp Team' });
        await hostTick(host);
        await visit;
        host.cast.hero = 'Charizard';
        await hostTick(host);
        expect(visitor.store.snapshot()!.house).toBe('tent_charmander');
        host.cast.hero = null;
        await hostTick(host);
        expect(visitor.store.snapshot()!.house).toBe('tent');
        expect(bus.sends).toHaveLength(3);
    });

    it('the visitor only renders: read-only, and nothing reaches the host\'s save', async () => {
        const visit = visitor.store.begin({ kind: 'live', peerId: host.id, teamName: 'Camp Team' });
        await hostTick(host);
        await visit;
        expect(visitor.store.readOnly()).toBe(true);
        visitor.store.snapshot()!.rooms[0].placed.push({
            instanceId: 'hostile-1', furnitureId: 'chest', x: 1, y: 1, rot: 0, layer: 'object',
        });
        expect(host.save.updateHome).not.toHaveBeenCalled();
        expect((visitor.store as unknown as Record<string, unknown>)['save']).toBeUndefined();
        await hostTick(host);
        expect(bus.sends).toHaveLength(1); // the host's tent is unchanged
    });

    it('an ended visit drops a tent that arrives late', async () => {
        vi.useFakeTimers();
        try {
            const visit = visitor.store.begin({ kind: 'live', peerId: host.id, teamName: 'Camp Team' });
            // The host builds and sends for the visitor it saw, and the tent is
            // still on the wire when the visitor goes home.
            const receive = visitor.session.onHomeSnap!;
            visitor.session.onHomeSnap = undefined;
            await hostTick(host);
            expect(bus.sends).toHaveLength(1);
            visitor.store.end();
            receive(JSON.parse(JSON.stringify(bus.sends[0].body)), host.id);
            expect(visitor.store.visit()).toBeNull();
            expect(visitor.store.snapshot()).toBeNull();
            await vi.advanceTimersByTimeAsync(BALANCE.homeVisitSnapTimeoutMs + 10);
            await visit;
            expect(visitor.store.visit()).toBeNull();
        } finally {
            vi.useRealTimers();
        }
    });

    it('the host leaving ends the tent visit', async () => {
        const visit = visitor.store.begin({ kind: 'live', peerId: host.id, teamName: 'Camp Team' });
        await hostTick(host);
        await visit;
        host.session.drop();
        expect(visitor.store.checkHostStillPresent()).toBe(false);
        expect(visitor.store.visit()!.status).toBe('gone');
    });
});

describe('model-home visits need no peer and no server (doc 22 §6.3)', () => {
    it('resolves from the constant, with source local', async () => {
        const bus = new Bus();
        const solo = makePeer('solo', bus);

        const state = await solo.store.begin({
            kind: 'model',
            id: MODEL_HOMES[1].id,
            teamName: MODEL_HOMES[1].snapshot.teamName,
        });

        expect(state.status).toBe('ready');
        expect(state.source).toBe('local');
        expect(state.snapshot!.teamName).toBe(MODEL_HOMES[1].snapshot.teamName);
        expect(solo.store.readOnly()).toBe(true);
        expect(solo.store.plotKey()).toBe(`model:${MODEL_HOMES[1].id}`);
        expect(bus.sends).toHaveLength(0);
    });

    it('an unknown model id is empty, not a crash', async () => {
        const solo = makePeer('solo', new Bus());
        const state = await solo.store.begin({
            kind: 'model',
            id: 'no-such-neighbour',
            teamName: '?',
        });
        expect(state.status).toBe('empty');
    });
});
