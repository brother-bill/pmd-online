import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';

import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { GATE_BANNER_SPOTS } from '../config/gate-banner.config';
import { Camp3dWalkService } from './camp-3d-walk.service';
import { GATE_BANNERS, type GateBanner } from './gate-banner';
import { CAMP_GATE_BANNER_LOADER, GateBannerService } from './gate-banner.service';
import { HomeVisitStore } from './home-visit.store';

/** The banner at the gate of the home the player is at: whose home that is, and the camp's 3D view it stands in. */

const BANNER = { key: 'moon', picture: {} } as GateBanner;

function setup() {
    const visit = signal<{ status: string; plotKey: string } | null>(null);
    const stage = signal<object | null>(null);
    const here = signal<GateBanner | null>(null);
    const at = vi.fn((_visit: unknown) => here());
    const load = vi.fn(async () => undefined);
    const drawn: { stage: object; picture: unknown; at: unknown; dispose: ReturnType<typeof vi.fn> }[] = [];
    class CampGateBanner {
        readonly dispose = vi.fn();
        constructor(readonly stage: object, readonly picture: unknown, readonly at: unknown) {
            drawn.push(this);
        }
    }
    const loader = vi.fn(async () => ({ CampGateBanner }));
    TestBed.configureTestingModule({ providers: [
        { provide: GATE_BANNERS, useValue: { at, load } },
        { provide: HomeVisitStore, useValue: { visit } },
        { provide: Camp3dWalkService, useValue: { stage, plotFacts: () => ({ terrainId: 'cliff' }) } },
        { provide: CAMP_GATE_BANNER_LOADER, useValue: loader },
        { provide: CrashReportService, useValue: { reportRejection: () => (error: unknown) => { throw error; } } },
    ] });
    const service = TestBed.inject(GateBannerService);
    const settle = async () => {
        TestBed.tick();
        await new Promise(resolve => setTimeout(resolve, 0));
    };
    return { service, visit, stage, here, at, load, loader, drawn, settle };
}

describe('GateBannerService', () => {
    it('is the player\'s own gate until a visit is there to be walked into, and theirs after', () => {
        const h = setup();
        h.here.set(BANNER);
        const asked = () => {
            h.service.shown();
            return h.at.mock.lastCall![0];
        };
        expect(asked()).toBeNull();
        for (const status of ['loading', 'empty']) {
            h.visit.set({ status, plotKey: 'async:3' });
            expect(asked(), status).toBeNull();
        }
        const ready = { status: 'ready', plotKey: 'async:3' };
        h.visit.set(ready);
        expect(asked()).toBe(ready);
    });

    it('stands in the camp\'s 3D view on the camp\'s spot, and goes with the banner or the view', async () => {
        const h = setup();
        const camp = {};
        h.stage.set(camp);
        await h.settle();
        // No banner: not even its code is loaded.
        expect(h.loader).not.toHaveBeenCalled();
        h.here.set(BANNER);
        await h.settle();
        expect(h.drawn).toMatchObject([{ stage: camp, picture: BANNER.picture, at: GATE_BANNER_SPOTS.cliff }]);
        h.here.set(null);
        await h.settle();
        expect(h.drawn[0].dispose).toHaveBeenCalledOnce();
        h.here.set(BANNER);
        await h.settle();
        expect(h.drawn).toHaveLength(2);
        h.stage.set(null);
        await h.settle();
        expect(h.drawn[1].dispose).toHaveBeenCalledOnce();
    });

    it('stands once however often the camp is told, and not at all in a camp left while its code loaded', async () => {
        const h = setup();
        h.here.set(BANNER);
        h.stage.set({});
        TestBed.tick();
        h.stage.set(null);
        await h.settle();
        expect(h.drawn).toEqual([]);
        const camp = {};
        h.stage.set(camp);
        TestBed.tick();
        h.here.set({ ...BANNER });
        await h.settle();
        expect(h.drawn).toHaveLength(1);
    });
});
