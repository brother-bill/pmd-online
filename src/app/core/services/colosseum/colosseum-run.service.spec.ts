import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { BALANCE } from '../../../shared/config/balance.config';
import { bankFileName } from '../../../shared/lib/colosseum/colosseum-bank';
import { colosseumSimVersion } from '../../../shared/lib/colosseum/colosseum-fingerprint';
import { openFormation } from '../../../shared/lib/colosseum/colosseum-formation';
import { anteFor } from '../../../shared/lib/colosseum/colosseum-run';
import { frontColumn } from '../../../shared/lib/colosseum/colosseum-sim';
import type { ColosseumSide } from '../../../shared/lib/colosseum/colosseum-types';
import type { GridPosition } from '../../../shared/lib/dungeon/turn-system/entity-types';
import { ServerClock } from '../clock/server-clock.service';
import type { PmdProfile } from '../database/database.service';
import { SaveService } from '../save/save.service';
import { SyncService } from '../sync/sync.service';
import { ColosseumRunService } from './colosseum-run.service';

/**
 * The run service's placed-formation price (doc 64 §1.6), on the shipped
 * bank: a moved formation is sealed only at the price the book quoted for
 * exactly that placement, and the default line-up keeps the bank's line.
 */
describe('ColosseumRunService: a placed formation', () => {
    const C = BALANCE.colosseum;
    let profile: PmdProfile;

    // A few dozen sims, not the shipped few hundred: the price's rules are the
    // subject here, and its sampling is `colosseum-book.spec.ts`'s.
    const knob = C as unknown as { formationPriceSims: readonly number[] };
    const shipped = knob.formationPriceSims;

    beforeEach(() => {
        knob.formationPriceSims = shipped.map(() => 40);
        console.debug = () => undefined;
        const bank = readFileSync(join(process.cwd(), 'public/colosseum', bankFileName(colosseumSimVersion())), 'utf8');
        vi.stubGlobal('fetch', () => Promise.resolve(new Response(bank, { status: 200 })));
        // Sealed seeds from the CSPRNG, pinned: the run (and so the bout) is the same every time.
        vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation(<T extends ArrayBufferView | null>(array: T): T => {
            if (array instanceof Int32Array) array.fill(20261026);
            return array;
        });
        profile = { money: C.minBuyIn, settings: {} } as unknown as PmdProfile;
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: SaveService,
                    useValue: {
                        mutateProfile: (fn: (p: PmdProfile) => { patch: Partial<PmdProfile>; result: unknown }) => {
                            const out = fn(profile);
                            profile = { ...profile, ...out.patch };
                            return Promise.resolve(out.result);
                        },
                    },
                },
                { provide: SyncService, useValue: { markDirty: () => undefined } },
                { provide: ServerClock, useValue: { gameDay: () => '2026-10-26' } },
            ],
        });
    });

    afterEach(() => {
        knob.formationPriceSims = shipped;
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    async function openRun(): Promise<ColosseumRunService> {
        const service = TestBed.inject(ColosseumRunService);
        await service.enter();
        expect(service.book()).toBe('open');
        expect(await service.buyIn(C.minBuyIn)).toBe(true);
        return service;
    }

    /**
     * The underdog (the longer line: a favourite's moved formation can be too
     * sure a thing to price) with its first fighter one column back.
     */
    function moved(service: ColosseumRunService): { side: ColosseumSide; tiles: GridPosition[] } {
        const line = service.currentLine()!;
        const side: ColosseumSide = line.red >= line.blue ? 'red' : 'blue';
        const { pit } = line.row.matchup;
        const tiles = openFormation(side, line.row.matchup[side].length, pit).tiles.map(t => ({ ...t }));
        tiles[0] = { x: frontColumn(pit, side) + (side === 'red' ? -1 : 1), y: tiles[0]!.y };
        return { side, tiles };
    }

    it('refuses a placed formation it has not priced', async () => {
        const service = await openRun();
        const { side, tiles } = moved(service);
        expect(await service.placeBet(side, anteFor(service.receipt()!.run), tiles)).toBe(false);
        expect(service.refusal()).toBe('price');
        expect(service.receipt()!.bet).toBeNull();
    });

    it('seals a placed formation at its own quoted price, the same every time it is asked', async () => {
        const service = await openRun();
        const { side, tiles } = moved(service);
        const progress: number[] = [];
        const quote = await service.priceFormation(side, tiles, { onProgress: done => progress.push(done) });
        expect(quote).not.toBe('cancelled');
        expect(progress.at(-1)).toBe(1);
        expect(await service.priceFormation(side, tiles)).toEqual(quote);
        const multiple = (quote as { multiple: number | null }).multiple;
        expect(multiple).not.toBeNull();
        expect(await service.placeBet(side, anteFor(service.receipt()!.run), tiles)).toBe(true);
        expect(service.receipt()!.bet).toMatchObject({ multiple, formation: tiles });
    });

    it('stops a pricing the caller cancelled, and keeps no quote from it', async () => {
        const service = await openRun();
        const { side, tiles } = moved(service);
        expect(await service.priceFormation(side, tiles, { cancelled: () => true })).toBe('cancelled');
        expect(await service.placeBet(side, anteFor(service.receipt()!.run), tiles)).toBe(false);
        expect(service.refusal()).toBe('price');
    });
});
