import type { PlayerCard } from '@singularity/pmd-contracts';
import { Injectable, computed, inject, signal } from '@angular/core';
import { BALANCE } from '../../../shared/config/balance.config';
import { getModelHome } from '../config/model-homes';
import { boundHomeSnapshot, sanitizeHomeSnapshot } from '../../../shared/lib/home-snapshot/home-snapshot';
import type { HomeSnapshot, SnapshotPlots } from '../../../shared/lib/home-snapshot/home-snapshot';
import type { GardenWaterPayload, PlotDirtyPayload } from '../../multiplayer/lib/protocol';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import { HomeService } from './home.service';
import { FriendPlotsService } from './friend-plots.service';

/**
 * Visiting somebody else's home (design doc 22 §6, T2c) — both flavours,
 * one state machine.
 *
 * **The rule this file exists to enforce: visitors render, they never write
 * (MP-1).** There is no `SaveService` here. Not "there is a write path that
 * checks a flag" — there is no write path. A visitor's client cannot touch
 * `pmdHome`, cannot move a chair, cannot evict a resident and cannot be
 * talked into it by a malicious payload, because the only thing this store
 * can do with a received layout is hand it to the renderer. The editor
 * additionally refuses to open while `readOnly()` is true, which is the
 * belt to this file's braces.
 *
 * Two transports, one shape:
 *  - **live** (doc 22 §6.1): the party layer. The visitor's presence says
 *    `homeOwner: <ownerPeerId>`; the owner's client notices and sends a
 *    targeted `homeSnap`. Needs no account on either side — a guest can
 *    visit, and a guest can host.
 *  - **async / model** (doc 22 §6.2, §6.3): a rendered copy from
 *    `GET /pmd/homes/:userId`, or one of the three authored neighbours.
 *    The model homes never fail, which is what makes the offline face real.
 */

/** Where a visit's layout came from — carried through, per doc 19 §7. */
export type VisitSource = 'peer' | 'server' | 'local';

export type VisitKind = 'live' | 'async' | 'model';

/** What the road sign hands back when the player picks a house. */
export type VisitTarget =
    | { kind: 'live'; peerId: string; teamName: string }
    | {
          kind: 'async';
          userId: string;
          teamName: string;
          /** A deed holder's own friend-plot slot: arrive at its sign (doc 22 §6.4). */
          plotSlot?: number;
      }
    | { kind: 'model'; id: string; teamName: string };

/**
 * `loading` — asked, waiting. `ready` — walk in. `empty` — the owner never
 * answered (they left, or their save would not draw): narrated with a line, not
 * an error. `gone` — the party dropped mid-visit.
 */
export type VisitStatus = 'loading' | 'ready' | 'empty' | 'gone';

export interface VisitState {
    /**
     * The plot's presence key — `selfId` at home, the owner's peer id on a
     * live visit, `async:<userId>` / `model:<id>` for a rendered copy. Both
     * the ghost filter and the owner's send rule key off this one value.
     */
    plotKey: string;
    kind: VisitKind;
    teamName: string;
    status: VisitStatus;
    source: VisitSource;
    snapshot: HomeSnapshot | null;
    /** Only asynchronous account visits carry canonical account identity. */
    owner?: Readonly<PlayerCard>;
    /** The friend-plot slot whose sign this visit arrives at, if any. */
    plotSlot?: number;
}

@Injectable({ providedIn: 'root' })
export class HomeVisitStore {
    private readonly session = inject(PartySessionService);
    private readonly homes = inject(HomeService);
    /** Friend plots are an account read, needed only by a host with someone on its doorstep. */
    private readonly friendPlots = inject(FriendPlotsService);

    private readonly _visit = signal<VisitState | null>(null);
    /** Null means "standing on my own plot" — the only state that can edit. */
    readonly visit = this._visit.asReadonly();

    /** True whenever the house on screen belongs to somebody else (MP-1). */
    readonly readOnly = computed(() => this._visit() !== null);

    /** The layout to draw: a visited snapshot, or null for "use my save". */
    readonly snapshot = computed(() => this._visit()?.snapshot ?? null);

    /**
     * The plot the player is standing on, as presence reports it. At home
     * this is our own peer id — which is what lets the owner's rule ("a peer
     * whose homeOwner is my id") and the visitor's ghost filter be the same
     * comparison instead of two special cases.
     */
    readonly plotKey = computed(() => this._visit()?.plotKey ?? this.session.selfId);

    /** The host of this live visit is no longer in the party. */
    readonly hostLeft = computed(() => {
        const visit = this._visit();
        return visit?.kind === 'live' && visit.status === 'ready' && !this.inParty(visit.plotKey);
    });

    private inParty(peerId: string): boolean {
        return this.session.isActive() && this.session.peers().some(peer => peer.peerId === peerId);
    }

    /**
     * Which visit operation owns the plot right now. `begin`, `end` and
     * `leftPlot` each start a new one; nothing else does. A live owner
     * redecorating around us (`receiveSnap`) or leaving (`gone`) is the same
     * operation, so a scene staged for this visit stays valid through them.
     *
     * Not a signal on purpose: it is read by work that has to know whether it
     * still belongs to the visit it started under, never to trigger a redraw.
     * A plot stage captures it when it resets and drops everything it was
     * about to publish — a layout, a structure, an arrival line — the moment
     * it moves (`PlotScene.stagingTicket`).
     */
    operation(): number {
        return this.operationEpoch;
    }

    private operationEpoch = 0;

    private hostTimer?: ReturnType<typeof setInterval>;
    /** peerId → the snapshot body we last sent them, so we re-send on change. */
    private readonly sentTo = new Map<string, string>();
    /** Resolvers waiting on a live `homeSnap` from a given peer. */
    private readonly awaiting = new Map<string, (snapshot: HomeSnapshot | null) => void>();

    /** My friend plots as last read for my visitors (doc 22 §6.4); null when unread or signed out. */
    private hostPlots: SnapshotPlots | null = null;
    /** Read them again before the next send: a `plotDirty` hint came, or I changed a slot. */
    private hostPlotsStale = true;
    private hostPlotsReadAt = Number.NEGATIVE_INFINITY;
    private seenMineChanged = 0;

    // ─── hosting: my house, sent to whoever walked into it ───

    /**
     * Install the owner half. App-level (AppComponent), NOT scene-level: a
     * teammate can walk onto my plot while I am standing in the square, and
     * "the owner has to be looking at their own house to host" would make
     * live visiting a coincidence rather than a feature.
     */
    installHost(): void {
        if (this.hostTimer) return;
        this.session.onHomeSnap = (payload, fromPeerId) => this.receiveSnap(payload, fromPeerId);
        this.session.onPlotDirty = (payload, fromPeerId) => this.receivePlotDirty(payload, fromPeerId);
        this.session.onGardenWater = (payload, fromPeerId) => this.receiveGardenWater(payload, fromPeerId);
        this.hostTimer = setInterval(() => void this.serveVisitors(), BALANCE.homeVisitHostTickMs);
    }

    /**
     * The editor committed. Anyone standing in the room should see the
     * change (doc 22 §6.1: "again after any editor commit while a visitor is
     * present"), so forget what we sent and let the next tick re-send.
     */
    notifyHomeChanged(): void {
        this.sentTo.clear();
    }

    /**
     * One pass of the owner rule: every party peer reporting `location:
     * 'plot'` with MY id as their `homeOwner` gets my layout, once, and
     * again whenever it changes.
     *
     * Visibility deliberately does not gate this. Visibility governs the
     * SERVER copy (doc 22 §6.2 — a private home is simply not uploaded); a
     * teammate who is in your party and standing on your doorstep was let in
     * by the share code, which is a stronger permission than a dropdown.
     */
    private async serveVisitors(): Promise<void> {
        if (!this.session.isActive()) {
            this.sentTo.clear();
            return;
        }
        const visitors = this.session
            .visitorsOnMyPlot()
            .filter(peer => peer.peerId !== this.session.selfId);

        // Nobody is here — drop the memo so a returning visitor gets a fresh
        // copy rather than being told "you already have it".
        for (const peerId of [...this.sentTo.keys()]) {
            if (!visitors.some(peer => peer.peerId === peerId)) this.sentTo.delete(peerId);
        }
        if (visitors.length === 0) return;

        // A tier-0 host sends its campsite too: the starter tent on the
        // host's ground, with the transient tent as its one room. Null only
        // when the local save would not make a home a peer could draw, and
        // then the visitor's wait times out into the authored "nobody is
        // home" line rather than into an empty room.
        const built = await this.homes.buildMine();
        if (!built) return;
        const plots = await this.plotsForVisitors();
        const snapshot = plots ? boundHomeSnapshot({ ...built, plots }) : built;
        const body = JSON.stringify(snapshot);
        for (const peer of visitors) {
            if (this.sentTo.get(peer.peerId) === body) continue;
            this.sentTo.set(peer.peerId, body);
            this.session.sendHomeSnap(snapshot, peer.peerId);
        }
    }

    // ─── hosting: the friend plots beside my house (doc 22 §6.4) ───

    /**
     * A visitor says they saved their plot. Believed only as far as "read
     * your plots again": it must come from someone standing on my plot, it
     * is skipped when I already hold that version, and the read itself
     * waits for the next host tick and `plotDirtyRefetchMinMs` — so a flood
     * of hints is one read per window, and the hint itself is never drawn.
     */
    private receivePlotDirty(hint: PlotDirtyPayload, fromPeerId: string): void {
        if (!this.session.visitorsOnMyPlot().some(peer => peer.peerId === fromPeerId)) return;
        const known = this.hostPlots?.plots.find(plot => plot.slot === hint.slot);
        if (known && known.version >= hint.version) return;
        this.hostPlotsStale = true;
    }

    // ─── hosting: a friend's water (v2, doc 31 §2.4) ───

    /** Who grants a visitor's water: `GardenService` hands itself over (`setVisitorWaterHandler`). */
    private visitorWaterHandler?: (roomId: string, instanceId: string, visitorId: string) => void;
    /** When each visitor's last request was taken, for `BALANCE.gardenV2.visitorWaterMinMs`. */
    private readonly visitorWaterAt = new Map<string, number>();

    /**
     * The garden's half of a friend's water. `GardenService` registers here
     * rather than this store injecting it, because the garden already
     * depends on this store (the visit is what makes it refuse), and the
     * wire listener belongs to the host half above, armed in `installHost`.
     */
    setVisitorWaterHandler(handler: (roomId: string, instanceId: string, visitorId: string) => void): void {
        this.visitorWaterHandler = handler;
    }

    /**
     * A visitor watered a flower of mine. Believed only from someone standing
     * on my plot, one request a visitor per window; what it names is looked
     * up in MY layout by the garden, so a forged id waters nothing (MP-1).
     */
    private receiveGardenWater(request: GardenWaterPayload, fromPeerId: string): void {
        if (this._visit()) return;
        if (!this.session.visitorsOnMyPlot().some(peer => peer.peerId === fromPeerId)) return;
        const now = Date.now();
        const last = this.visitorWaterAt.get(fromPeerId);
        if (last !== undefined && now - last < BALANCE.gardenV2.visitorWaterMinMs) return;
        this.visitorWaterAt.set(fromPeerId, now);
        this.visitorWaterHandler?.(request.roomId, request.instanceId, fromPeerId);
    }

    /**
     * I watered a flower on the plot I am visiting live: ask its owner to
     * apply it (`gardenWater`). False on an async or model visit, where there
     * is nobody to ask, and when no party room is open.
     */
    sendGardenWater(roomId: string, instanceId: string): boolean {
        const visit = this._visit();
        if (visit?.kind !== 'live') return false;
        return this.session.sendGardenWater({ roomId, instanceId }, visit.plotKey);
    }

    /**
     * The plots to put in the next `homeSnap`: re-read from api-time when
     * stale (first visitor, a hint, my own permission or eviction change) and
     * the window allows, else the last read. A failed read keeps the last
     * good copy rather than taking the signs away from my guests.
     */
    private async plotsForVisitors(): Promise<SnapshotPlots | null> {
        const plots = this.friendPlots;
        const changed = plots.mineChanged();
        if (changed !== this.seenMineChanged) {
            this.seenMineChanged = changed;
            this.hostPlotsStale = true;
        }
        const host = plots.viewerId();
        if (host === null) {
            this.hostPlots = null;
            return null;
        }
        if (this.hostPlotsStale && Date.now() - this.hostPlotsReadAt >= BALANCE.plotDirtyRefetchMinMs) {
            this.hostPlotsStale = false;
            this.hostPlotsReadAt = Date.now();
            const read = await plots.plots('mine');
            if (read.ok) this.hostPlots = { host, plots: read.plots };
        }
        return this.hostPlots?.host === host ? this.hostPlots : null;
    }

    /**
     * I saved my plot beside the host I am visiting live: tell them, so
     * their next `homeSnap` carries it to everyone else on the road. An
     * async visit has nobody to tell — the next reader reads the server.
     */
    notifyPlotSaved(slot: number, version: number): void {
        const visit = this._visit();
        if (visit?.kind !== 'live') return;
        this.session.sendPlotDirty({ slot, version }, visit.plotKey);
    }

    // ─── visiting: somebody else's house, drawn and nothing else ───

    /**
     * Every layout from outside this device lands here first. Sanitised
     * before it is stored, so nothing downstream — the renderer, the
     * resident loader, the ghost filter — ever sees an unchecked value.
     */
    private receiveSnap(payload: unknown, fromPeerId: string): void {
        const snapshot = sanitizeHomeSnapshot(payload);
        const waiter = this.awaiting.get(fromPeerId);
        if (waiter) {
            this.awaiting.delete(fromPeerId);
            waiter(snapshot);
        }
        // A re-send while we are already inside (the owner redecorated
        // around us) swaps the room under the player's feet, which is the
        // intended behaviour — they are watching it happen.
        const current = this._visit();
        if (snapshot && current?.kind === 'live' && current.plotKey === fromPeerId) {
            this._visit.set({ ...current, status: 'ready', source: 'peer', snapshot });
        }
    }

    /**
     * Walk into a house. Never throws and never leaves the player on a
     * loading screen: every path ends in `ready` or in a narrated `empty`.
     */
    async begin(target: VisitTarget): Promise<VisitState> {
        const operation = ++this.operationEpoch;
        const plotKey = targetKey(target);
        const pending: VisitState = {
            plotKey,
            kind: target.kind,
            teamName: target.teamName,
            status: 'loading',
            source: target.kind === 'model' ? 'local' : 'server',
            snapshot: null,
            ...(target.kind === 'async' && target.plotSlot !== undefined ? { plotSlot: target.plotSlot } : {}),
        };
        this._visit.set(pending);
        // Tell the party where we are BEFORE we wait: on a live visit this
        // presence beat is the whole request — the owner's rule reads it.
        this.session.updateLocalStatus({ location: 'plot', homeOwner: plotKey });

        const resolved = await this.resolve(target);
        // The player may have backed out, gone home or knocked again while
        // we waited. The OPERATION decides, not the key: a second visit to
        // the same house is a new visit, and this answer is the old one's.
        if (operation !== this.operationEpoch) return this._visit() ?? pending;

        const next: VisitState = {
            ...pending,
            status: resolved.snapshot ? 'ready' : 'empty',
            source: resolved.source,
            snapshot: resolved.snapshot,
            owner: resolved.owner,
        };
        this._visit.set(next);
        return next;
    }

    private async resolve(
        target: VisitTarget,
    ): Promise<{ snapshot: HomeSnapshot | null; source: VisitSource; owner?: Readonly<PlayerCard> }> {
        switch (target.kind) {
            case 'model': {
                // Authored — no await, no failure mode, no network (doc 22 §6.3)
                const model = getModelHome(target.id);
                return { snapshot: model?.snapshot ?? null, source: 'local' };
            }
            case 'async': {
                const result = await this.homes.fetchVisitHome(target.userId);
                return { snapshot: result?.snapshot ?? null, owner: result?.owner, source: result ? 'server' : 'local' };
            }
            case 'live': {
                const snapshot = await this.awaitSnap(target.peerId);
                return { snapshot, source: 'peer' };
            }
        }
    }

    /**
     * Wait for the owner's targeted send. Times out into `null` rather than
     * hanging: an owner who quit the game is a normal thing to happen, and
     * "nobody seems to be home" is a better answer than a spinner.
     */
    private awaitSnap(peerId: string): Promise<HomeSnapshot | null> {
        return new Promise(resolve => {
            const timer = setTimeout(() => {
                this.awaiting.delete(peerId);
                resolve(null);
            }, BALANCE.homeVisitSnapTimeoutMs);
            this.awaiting.set(peerId, snapshot => {
                clearTimeout(timer);
                resolve(snapshot);
            });
        });
    }

    /**
     * The owner left, or the party dropped, while we were inside (doc 22
     * §6.1: "fades the visitor back to their own plot with one authored
     * line"). Only meaningful for a live visit — a rendered copy has no
     * owner to lose.
     */
    checkHostStillPresent(): boolean {
        const current = this._visit();
        if (current?.kind !== 'live' || current.status !== 'ready') return true;
        const stillHere = this.inParty(current.plotKey);
        if (!stillHere) this._visit.set({ ...current, status: 'gone' });
        return stillHere;
    }

    /** Go home. Presence goes back to our own plot; the layout is dropped. */
    end(): void {
        this.operationEpoch++;
        const peerId = this._visit()?.plotKey;
        if (peerId) this.awaiting.delete(peerId);
        this._visit.set(null);
        this.session.updateLocalStatus({ homeOwner: this.session.selfId });
    }

    /** Leaving the plot entirely (back to the hub): no plot, no ghosts. */
    leftPlot(): void {
        this.operationEpoch++;
        this._visit.set(null);
        this.awaiting.clear();
        this.session.updateLocalStatus({ homeOwner: '' });
    }
}

/** The presence key for a target — the one place the prefixes are decided. */
export function targetKey(target: VisitTarget): string {
    switch (target.kind) {
        case 'live':
            return target.peerId;
        case 'async':
            return `async:${target.userId}`;
        case 'model':
            return `model:${target.id}`;
    }
}
