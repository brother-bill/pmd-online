import { TestBed } from '@angular/core/testing';
import { PlotLoansService } from './plot-loans.service';

/** The loan's memory: the server's deed list, per account, kept for offline. */
const card = (userId: number) => ({
    userId, teamName: `Team ${userId}`, alias: `Calm Eevee #${userId}`, aliasAvatar: 'Eevee', leaderSpecies: 'Eevee', rankTier: 2,
});
const piece = (furnitureId: string, x = 0) => ({ instanceId: `${furnitureId}-${x}`, furnitureId, x, y: 0, rot: 0, layer: 'object' });
const deeds = [
    { host: card(7), slot: 0, mayDecorate: true, placed: [piece('chair'), piece('chair', 1)], version: 3 },
    { host: card(9), slot: 2, mayDecorate: false, placed: [piece('lamp')], version: 1 },
];

describe('PlotLoansService (doc 22 §6.4)', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('starts empty, and counts a verified list by furniture id', () => {
        const loans = TestBed.inject(PlotLoansService);
        expect(loans.loaned()).toEqual(new Map());
        loans.record(1, deeds);
        expect(loans.loaned()).toEqual(new Map([['chair', 2], ['lamp', 1]]));
        expect(loans.hostsFor('chair')).toEqual([{ name: 'Team 7', count: 2 }]);
    });

    it('keeps the list offline, per account, and never shows one account another\'s', () => {
        TestBed.inject(PlotLoansService).record(1, deeds);
        TestBed.resetTestingModule();
        // A fresh boot with no network: the offline copy is the loan.
        const loans = TestBed.inject(PlotLoansService);
        loans.useAccount(1);
        expect(loans.loaned()).toEqual(new Map([['chair', 2], ['lamp', 1]]));
        loans.useAccount(2);
        expect(loans.loaned()).toEqual(new Map());
        loans.useAccount(null);
        expect(loans.deeds()).toEqual([]);
    });

    it('a refreshed list replaces the copy: a pack-up or eviction returns its pieces', () => {
        const loans = TestBed.inject(PlotLoansService);
        loans.record(1, deeds);
        loans.record(1, [{ ...deeds[0], placed: [] }]);
        expect(loans.loaned()).toEqual(new Map());
        loans.useAccount(2);
        loans.useAccount(1);
        expect(loans.loaned()).toEqual(new Map());
    });

    it('reads a damaged copy as whatever still makes sense', () => {
        localStorage.setItem('pmd-plot-loans:1', JSON.stringify([
            { host: { userId: 7, name: 'Team 7' }, slot: 0, placed: [{ furnitureId: 'chair' }, { nope: 1 }, null] },
            { host: 'nobody', slot: 1, placed: [] },
            'junk',
        ]));
        const loans = TestBed.inject(PlotLoansService);
        loans.useAccount(1);
        expect(loans.loaned()).toEqual(new Map([['chair', 1]]));
        localStorage.setItem('pmd-plot-loans:3', '{not json');
        loans.useAccount(3);
        expect(loans.deeds()).toEqual([]);
    });
});
