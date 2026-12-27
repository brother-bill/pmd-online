import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SceneService } from '../../../core/services/scene/scene.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { Scenes } from '../../../shared/enums/scenes';
import { GUILD_NIGHT_REPORT } from '../../multiplayer/services/guild-night-report';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import { HomeCompanyService } from './home-company.service';
import { HomeVisitStore, type VisitState } from './home-visit.store';

const { companyMs } = BALANCE.guildNight;
const MINUTE = 60_000;
/** The first look only finds the company; the minute runs from there. */
const FIRST_MINUTE = MINUTE + companyMs;
const ME = 'me';

/** Minutes at a home with somebody else (doc 107 §2), over a stand-in party, scene and visit. */
function setup({ told = true } = {}) {
    const did = vi.fn();
    const visit = signal<Partial<VisitState> | null>(null);
    /** Who is on which plot, by plot key. */
    const plots: Record<string, string[]> = {};
    TestBed.configureTestingModule({
        providers: [
            ...(told ? [{ provide: GUILD_NIGHT_REPORT, useValue: { did } }] : []),
            { provide: PartySessionService, useValue: { peersOnPlot: (key: string) => plots[key] ?? [] } },
            { provide: HomeVisitStore, useValue: { visit, plotKey: () => visit()?.plotKey ?? ME } },
        ],
    });
    const scenes = TestBed.inject(SceneService);
    const enter = (key: Scenes) => {
        scenes.setCurrentScene({ scene: { key } } as never);
        TestBed.tick();
    };
    TestBed.inject(HomeCompanyService).start();
    enter(Scenes.Plot);
    return {
        did, plots, enter,
        visiting: (state: Partial<VisitState> | null) => {
            visit.set(state);
            TestBed.tick();
        },
        pass: (ms: number) => vi.advanceTimersByTime(ms),
    };
}

const live: Partial<VisitState> = { kind: 'live', status: 'ready', plotKey: 'host' };

describe('HomeCompanyService', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('looks a whole number of times a minute', () => {
        expect(MINUTE % companyMs).toBe(0);
    });

    it('tells of each full minute the owner has a visitor, and not a moment sooner', () => {
        const h = setup();
        h.plots[ME] = ['guest'];
        h.pass(FIRST_MINUTE - 1);
        expect(h.did).not.toHaveBeenCalled();
        h.pass(1);
        expect(h.did.mock.calls).toEqual([['home-visit']]);
        h.pass(4 * MINUTE);
        expect(h.did).toHaveBeenCalledTimes(5);
    });

    it.each<[string, Partial<VisitState>]>([
        ['a visitor with the owner', live],
        ['two guests of one home', { kind: 'async', status: 'ready', plotKey: 'async:42' }],
    ])('tells of %s', (_, visit) => {
        const h = setup();
        h.visiting(visit);
        h.plots[visit.plotKey!] = ['other'];
        h.pass(FIRST_MINUTE);
        expect(h.did.mock.calls).toEqual([['home-visit']]);
    });

    it('says nothing alone, or of somebody at another home', () => {
        const h = setup();
        h.plots['host'] = ['guest'];
        h.pass(10 * MINUTE);
        expect(h.did).not.toHaveBeenCalled();
    });

    it('starts the minute again once the player was alone', () => {
        const h = setup();
        h.plots[ME] = ['guest'];
        h.pass(MINUTE);
        h.plots[ME] = [];
        h.pass(companyMs);
        h.plots[ME] = ['guest'];
        h.pass(FIRST_MINUTE - companyMs);
        expect(h.did).not.toHaveBeenCalled();
        h.pass(companyMs);
        expect(h.did).toHaveBeenCalledTimes(1);
    });

    it('starts the minute again on leaving the home, however short the walk', () => {
        const h = setup();
        h.plots[ME] = ['guest'];
        h.pass(MINUTE);
        h.enter(Scenes.HubWorld);
        h.enter(Scenes.Plot);
        h.pass(FIRST_MINUTE - 1);
        expect(h.did).not.toHaveBeenCalled();
        h.pass(1);
        expect(h.did).toHaveBeenCalledTimes(1);
    });

    it('starts the minute again on going from one home to another', () => {
        const h = setup();
        h.plots[ME] = ['guest'];
        h.plots['host'] = ['host'];
        h.pass(MINUTE);
        h.visiting(live);
        h.pass(FIRST_MINUTE - 1);
        expect(h.did).not.toHaveBeenCalled();
    });

    it('keeps the minute going through the door between the yard and the rooms', () => {
        const h = setup();
        h.plots[ME] = ['guest'];
        h.pass(MINUTE / 2);
        h.enter(Scenes.HomeRoom);
        h.pass(FIRST_MINUTE - MINUTE / 2);
        expect(h.did).toHaveBeenCalledTimes(1);
    });

    it('never counts a visitor on the plot while the owner is somewhere else', () => {
        const h = setup();
        h.plots[ME] = ['guest'];
        for (const scene of [Scenes.HubWorld, Scenes.Dungeon, Scenes.MainMenu]) {
            h.enter(scene);
            h.pass(10 * MINUTE);
        }
        expect(h.did).not.toHaveBeenCalled();
        expect(vi.getTimerCount()).toBe(0);
    });

    it.each<[string, Partial<VisitState>]>([
        ['a model home', { kind: 'model', status: 'ready', plotKey: 'model:cosy' }],
        ['a visit still knocking', { ...live, status: 'loading' }],
        ['a home whose owner never answered', { ...live, status: 'empty' }],
        ['a home whose host has gone', { ...live, status: 'gone' }],
    ])('never counts %s', (_, visit) => {
        const h = setup();
        h.visiting(visit);
        h.plots[visit.plotKey!] = ['other'];
        h.pass(10 * MINUTE);
        expect(h.did).not.toHaveBeenCalled();
    });

    it('changes nothing where nobody listens for guild nights', () => {
        const h = setup({ told: false });
        h.plots[ME] = ['guest'];
        expect(() => h.pass(10 * MINUTE)).not.toThrow();
    });
});
