import { Injector } from '@angular/core';
import { describe, expect, it, vi } from 'vitest';
import { getModelHome } from '../config/model-homes';
import type { HomeSnapshot } from '../../../shared/lib/home-snapshot/home-snapshot';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import { HomeService } from './home.service';
import { HomeVisitStore } from './home-visit.store';
import { FriendPlotsService } from './friend-plots.service';

/**
 * `HomeVisitStore.operation()`: which visit owns the plot (doc 22 §6).
 *
 * Beginning a visit, ending one and leaving the plot each start a new
 * operation; everything that happens INSIDE one visit (the answer arriving,
 * the owner redecorating, the owner leaving) does not. A plot stage holds on
 * to the operation it was reset under, so this is the line between "the
 * room changed under my feet" and "this is somebody else's visit now".
 */

const HOST = 'host-peer';
const CHANSEY = getModelHome('chansey')!.snapshot;

function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(yes => { resolve = yes; });
    return { promise, resolve };
}

function store() {
    const fetches: ReturnType<typeof deferred<HomeSnapshot | null>>[] = [];
    let peers = [{ peerId: HOST }];
    const session = {
        selfId: 'me',
        isActive: () => true,
        peers: () => peers,
        visitorsOnMyPlot: () => [],
        updateLocalStatus: vi.fn(),
        sendHomeSnap: vi.fn(),
    };
    const homes = {
        buildMine: async () => null,
        fetchVisitHome: () => {
            const fetch = deferred<HomeSnapshot | null>();
            fetches.push(fetch);
            return fetch.promise.then(snapshot => snapshot ? {
                snapshot,
                owner: { userId: 42, teamName: 'Visitor fixture', alias: 'Brave Charizard #42',
                    aliasAvatar: 'Charizard', leaderSpecies: 'Totodile', rankTier: 3 },
            } : null);
        },
    };
    const injector = Injector.create({
        providers: [
            { provide: PartySessionService, useValue: session },
            { provide: HomeService, useValue: homes },
            { provide: FriendPlotsService, useValue: { mineChanged: () => 0, viewerId: () => null, plots: async () => ({ ok: false }) } },
            { provide: HomeVisitStore, useClass: HomeVisitStore, deps: [] },
        ],
    });
    const visits = injector.get(HomeVisitStore);
    const receive = (body: unknown) =>
        Reflect.get(visits, 'receiveSnap').call(visits, JSON.parse(JSON.stringify(body)), HOST);
    return { visits, fetches, receive, hostLeaves: () => { peers = []; } };
}

describe('the visit operation', () => {
    it('moves on begin, end and leftPlot, and on nothing else', async () => {
        const f = store();
        const start = f.visits.operation();
        await f.visits.begin({ kind: 'model', id: 'chansey', teamName: 'Chansey' });
        const visiting = f.visits.operation();
        expect(visiting).not.toBe(start);
        f.visits.end();
        const home = f.visits.operation();
        expect(home).not.toBe(visiting);
        f.visits.leftPlot();
        expect(f.visits.operation()).not.toBe(home);
    });

    it('stays put through one live visit: the answer, a redecoration and the host leaving', async () => {
        const f = store();
        const pending = f.visits.begin({ kind: 'live', peerId: HOST, teamName: 'Host' });
        const operation = f.visits.operation();
        f.receive(CHANSEY);
        expect((await pending).status).toBe('ready');
        f.receive({ ...CHANSEY, tier: 1 });
        expect(f.visits.visit()?.snapshot?.tier).toBe(1);
        f.hostLeaves();
        expect(f.visits.checkHostStillPresent()).toBe(false);
        expect(f.visits.visit()?.status).toBe('gone');
        expect(f.visits.operation()).toBe(operation);
    });

    it('a second visit to the same house: a late answer for the first cannot overwrite it', async () => {
        const f = store();
        const target = { kind: 'async', userId: 'u1', teamName: 'U1' } as const;
        const first = f.visits.begin(target);
        f.visits.end();
        const second = f.visits.begin(target);

        const fresh = { ...CHANSEY, teamName: 'fresh' };
        f.fetches[1].resolve(fresh);
        expect((await second).snapshot?.teamName).toBe('fresh');
        // The first knock's answer lands late. Same key, older visit: dropped.
        f.fetches[0].resolve({ ...CHANSEY, teamName: 'stale' });
        await first;
        expect(f.visits.visit()?.snapshot?.teamName).toBe('fresh');
    });

    it('an answer for a visit already ended does not bring it back', async () => {
        const f = store();
        const pending = f.visits.begin({ kind: 'async', userId: 'u1', teamName: 'U1' });
        f.visits.end();
        f.fetches[0].resolve(CHANSEY);
        await pending;
        expect(f.visits.visit()).toBeNull();
    });
});
