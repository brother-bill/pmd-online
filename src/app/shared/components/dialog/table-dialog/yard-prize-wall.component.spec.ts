import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { YardPrizeWallComponent } from './yard-prize-wall.component';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { YardPrizeService } from '../../../../core/services/yard/yard-prize.service';
import type { YardPurchase } from '../../../../core/services/yard/yard-prize.service';
import { emptyYardRecords } from '../../../lib/minigames/yard-tickets';
import type { YardRecords } from '../../../lib/minigames/yard-tickets';
import { getYardPrize } from '../../../config/yard-prizes';

/**
 * The wall says everything in words: the balance, each price, what stands
 * between the player and a prize, and why a press was refused. The rules
 * behind those words are `yard-prize.service.spec.ts`; this is the text.
 */

const EN_JSON = ['public/i18n/en.json', 'apps/pmd-online/public/i18n/en.json']
    .map(p => join(process.cwd(), p))
    .find(existsSync);
const EN = JSON.parse(readFileSync(EN_JSON!, 'utf-8')) as Record<string, unknown>;

function lookup(key: string): string {
    let node: unknown = EN;
    for (const part of key.split('.')) node = (node as Record<string, unknown> | undefined)?.[part];
    if (typeof node !== 'string') throw new Error(`missing en.json key: ${key}`);
    return node;
}

const transStub = {
    instant: (key: string, params?: Record<string, unknown>) =>
        lookup(key).replace(/\{\{\s*(\w+)\s*\}\}/g, (_, name: string) => String(params?.[name] ?? '')),
};

async function render(ledger: YardRecords, answer?: YardPurchase) {
    const buy = vi.fn(async () => answer);
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
        imports: [YardPrizeWallComponent],
        providers: [
            { provide: TranslationService, useValue: transStub },
            { provide: DialogService, useValue: { claimInput: () => () => undefined } },
            { provide: YardPrizeService, useValue: { reconcile: async () => ledger, buy } },
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(YardPrizeWallComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const row = (name: string) =>
        [...el.querySelectorAll<HTMLElement>('li.row')].find(li =>
            li.querySelector('.row-title')?.textContent?.includes(name),
        )!;
    return { fixture, el, row, buy };
}

describe('YardPrizeWallComponent', () => {
    it('states the balance, each price, and what is short, in text', async () => {
        const { el, row } = await render({ ...emptyYardRecords(), tickets: 20 });

        expect(el.querySelector('.balance')?.textContent).toContain('Play tickets: 20');
        const gummi = row('Gummi Drop table');
        expect(gummi.querySelector('.row-state')?.textContent?.trim()).toBe('18 tickets');
        expect(gummi.querySelector('button')?.getAttribute('aria-disabled')).toBeNull();
        expect(gummi.querySelector('button')?.getAttribute('aria-label')).toBe(
            'Trade 18 tickets for Gummi Drop table',
        );

        const chess = row('Chess table');
        expect(chess.querySelector('.row-state')?.textContent?.trim()).toBe('30 tickets · 10 more needed');
        expect(chess.querySelector('button')?.getAttribute('aria-disabled')).toBe('true');
    });

    it('marks an owned prize as owned', async () => {
        const { row } = await render({ ...emptyYardRecords(), tickets: 40, prizes: ['yard-table-chess'] });

        const chess = row('Chess table');
        expect(chess.querySelector('.row-state')?.textContent?.trim()).toBe('Already yours');
        expect(chess.querySelector('button')?.textContent?.trim()).toBe('Owned');
    });

    it('answers a press it cannot honour with the reason, in the live region', async () => {
        const ledger = { ...emptyYardRecords(), tickets: 20 };
        const { fixture, el, row, buy } = await render(ledger, {
            ok: false,
            reason: 'short',
            prize: getYardPrize('yard-table-chess'),
            records: ledger,
            short: 10,
        });

        row('Chess table').querySelector('button')!.click();
        await fixture.whenStable();
        fixture.detectChanges();

        expect(buy).toHaveBeenCalledWith('yard-table-chess');
        const notice = el.querySelector('.notice')!;
        expect(notice.getAttribute('role')).toBe('status');
        expect(notice.textContent?.trim()).toBe('Not enough tickets: Chess table needs 10 more.');
    });

    it('says where a bought table went and what is left', async () => {
        const before = { ...emptyYardRecords(), tickets: 20 };
        const after = { ...before, tickets: 2, prizes: ['yard-table-gummi'] };
        const { fixture, el, row } = await render(before, {
            ok: true,
            prize: getYardPrize('yard-table-gummi')!,
            records: after,
            delivery: 'bag',
        });

        row('Gummi Drop table').querySelector('button')!.click();
        await fixture.whenStable();
        fixture.detectChanges();

        expect(el.querySelector('.notice')?.textContent?.trim()).toBe(
            'Gummi Drop table is in your bag — place it from the home editor. 2 tickets left.',
        );
        expect(el.querySelector('.balance')?.textContent).toContain('Play tickets: 2');
    });
});
