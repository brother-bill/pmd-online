import type { HttpRequest } from '@angular/common/http';
import { HttpTestingController } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { keyEchoTranslation } from '../../../../testing/fakes/translation';
import { servePmdApi, type PmdApiAnswer } from '../../../../testing/pmd-api-testing';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { SaveService } from '../../../core/services/save/save.service';
import { ScreenNoticeService, type ScreenNoticeRequest } from '../../../core/services/screen-notice/screen-notice.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { PlotLoansService } from './plot-loans.service';
import { PlotRefundsService } from './plot-refunds.service';

const MINE = '/api/pmd/plots/mine';
const host = { userId: 328, teamName: 'Team 328', alias: 'Calm Eevee #328', aliasAvatar: 'Eevee', leaderSpecies: 'Eevee', rankTier: 2 };
const deed = (...pieces: string[]) => ({
    host, slot: 1, mayDecorate: true, version: 3,
    placed: pieces.map((furnitureId, i) => ({ instanceId: `f_${i + 1}`, furnitureId, x: i, y: 1, rot: 0 })),
});
const refund = (id: number, amount: number, reason = 'evicted') => ({ id, host, amount, reason });

describe('PlotRefundsService: what the friend plots of before still owe (doc 22 §6.4)', () => {
    let service: PlotRefundsService;
    let loans: PlotLoansService;
    let http: HttpTestingController;
    let user: ReturnType<typeof signal<{ id: number } | null>>;
    let version: number;
    let log: string[];
    let creditAnswer: (id: number) => 'credited' | 'already' | null;
    let mine: PmdApiAnswer | 'offline';
    let ack: PmdApiAnswer | 'offline';
    let sent: HttpRequest<unknown>[];
    let shown: ScreenNoticeRequest[];
    let markDirty: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        user = signal({ id: 1 });
        version = 1;
        log = [];
        creditAnswer = () => 'credited';
        mine = { body: { deeds: [], refunds: [] } };
        ack = { status: 204 };
        sent = [];
        shown = [];
        markDirty = vi.fn();
        TestBed.configureTestingModule({
            providers: [
                { provide: PmdAuthService, useValue: {
                    user, isSignedIn: () => user() !== null, get accountVersion() { return version; }, renewSession: async () => false,
                } },
                { provide: SaveService, useValue: {
                    creditPlotRefund: async (id: number, amount: number) => {
                        log.push(`credit:${id}:${amount}`);
                        return creditAnswer(id);
                    },
                } },
                { provide: SyncService, useValue: { markDirty } },
                { provide: ScreenNoticeService, useValue: { show: (request: ScreenNoticeRequest) => { shown.push(request); } } },
                { provide: TranslationService, useValue: keyEchoTranslation() },
            ],
        });
        service = TestBed.inject(PlotRefundsService);
        loans = TestBed.inject(PlotLoansService);
        http = TestBed.inject(HttpTestingController);
    });
    afterEach(() => { http.verify(); TestBed.resetTestingModule(); });

    const refresh = () => servePmdApi(http, service.refresh(), request => {
        if (request.method === 'GET') return mine;
        log.push(`ack:${request.url}`);
        return ack;
    }, sent);

    it('credits each refund before acking it, and says once why the Poké came', async () => {
        mine = { body: { deeds: [], refunds: [refund(7, 200), refund(9, 300, 'unfriended')] } };
        await refresh();
        expect(log).toEqual([
            'credit:7:200', 'ack:/api/pmd/plots/refunds/7/ack',
            'credit:9:300', 'ack:/api/pmd/plots/refunds/9/ack',
        ]);
        expect(markDirty).toHaveBeenCalledTimes(2);
        expect(shown).toHaveLength(1);
        expect(shown[0]).toMatchObject({ stands: true, dismissLabel: 'story.home.plotRefund.ok' });
        expect(shown[0].text).toContain('story.home.plotRefund.text');
        expect(sent[0].url).toBe(MINE);
    });

    it('a refund this save already credited is acked, not paid or announced again', async () => {
        creditAnswer = () => 'already';
        mine = { body: { deeds: [], refunds: [refund(7, 200)] } };
        await refresh();
        expect(log).toHaveLength(2);
        expect(markDirty).not.toHaveBeenCalled();
        expect(shown).toEqual([]);
    });

    it('a refund the save could not take is left un-acked for the next pass; what was paid before it is announced', async () => {
        creditAnswer = id => (id === 9 ? null : 'credited');
        mine = { body: { deeds: [], refunds: [refund(7, 200), refund(9, 300)] } };
        await refresh();
        expect(log).toHaveLength(3);
        expect(log.at(-1)).toBe('credit:9:300');
        expect(shown).toHaveLength(1);
    });

    it('an ack that is lost costs nothing: the next one goes out all the same', async () => {
        ack = 'offline';
        mine = { body: { deeds: [], refunds: [refund(7, 200), refund(9, 300)] } };
        await refresh();
        expect(log).toHaveLength(4);
    });

    it('pays a refund for a reason this build has no name for', async () => {
        mine = { body: { deeds: [], refunds: [refund(7, 200, 'closed')] } };
        await refresh();
        expect(log).toHaveLength(2);
    });

    it('nothing owed says nothing', async () => {
        await refresh();
        expect(log).toEqual([]);
        expect(shown).toEqual([]);
    });

    it('holds the pieces of a deed the server still lists, and frees them once it lists it no more', async () => {
        mine = { body: { deeds: [deed('wooden-chair', 'wooden-chair')], refunds: [] } };
        await refresh();
        expect(loans.loaned().get('wooden-chair')).toBe(2);
        mine = 'offline';
        await refresh();
        expect(loans.loaned().get('wooden-chair'), 'no answer changes nothing').toBe(2);
        mine = { body: { deeds: [], refunds: [refund(7, 200)] } };
        await refresh();
        expect(loans.loaned().size).toBe(0);
    });

    it('frees them too once the route itself is gone, so a list kept from before cannot hold a piece for good', async () => {
        mine = { body: { deeds: [deed('wooden-chair')], refunds: [] } };
        await refresh();
        mine = { status: 500 };
        await refresh();
        expect(loans.loaned().size).toBe(1);
        mine = { status: 404 };
        await refresh();
        expect(loans.loaned().size).toBe(0);
    });

    it('another account answers for its own deeds, and a guest asks for none', async () => {
        mine = { body: { deeds: [deed('wooden-chair')], refunds: [] } };
        await refresh();
        user.set(null);
        version = 2;
        TestBed.tick();
        expect(loans.loaned().size).toBe(0);
        const before = sent.length;
        await refresh();
        expect(sent).toHaveLength(before);
    });
});
