import { DialogRef } from '@angular/cdk/dialog';
import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { enText } from '../../../../../../testing/en-pack';
import { enTranslation } from '../../../../../../testing/fakes/translation';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { chooseRenown, openRenownLooks, type RenownChoice, type RenownRecord } from '../../../lib/colosseum-renown';
import { ColosseumRenownService } from '../../../services/colosseum-renown.service';
import { RenownDialogComponent } from './renown-dialog.component';

/**
 * The Renown dialog (doc 64 §17.4) in the English that ships: the four looks
 * in order, open or with what they need, and the two arena choices. Opening
 * it, the keys, the pad and the focus are
 * `colosseum-hud-renown.component.spec.ts`'s, over the real dialog layer.
 */

async function render(saved: Partial<RenownRecord> | null) {
    const record = signal<RenownRecord | null>(saved && { points: 0, flags: 'painted', fans: false, ...saved });
    const points = computed(() => record()?.points ?? 0);
    const choose = vi.fn(async (choice: RenownChoice) => {
        const next = record() && chooseRenown(record()!, choice);
        if (next) record.set(next);
        return !!next;
    });
    TestBed.configureTestingModule({
        imports: [RenownDialogComponent],
        providers: [
            { provide: DialogRef, useValue: { close: vi.fn(), config: {} } },
            { provide: TranslationService, useValue: enTranslation() },
            {
                provide: ColosseumRenownService,
                useValue: {
                    points, choose, unreadable: () => record() === null, openLooks: () => openRenownLooks(points()),
                    flags: () => record()?.flags ?? 'painted', fans: () => record()?.fans ?? false,
                },
            },
        ],
    });
    const fixture = TestBed.createComponent(RenownDialogComponent);
    const host = fixture.nativeElement as HTMLElement;
    document.body.appendChild(host);
    const settle = async () => {
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    };
    await settle();
    const q = <T extends HTMLElement = HTMLButtonElement>(id: string) => host.querySelector<T>(`[data-testid="${id}"]`);
    const words = (id: string) => q(id)?.textContent?.trim() ?? null;
    const looks = () => [...host.querySelectorAll('.look')].map(li => [li.querySelector('h3')!.textContent, li.querySelector('.state')!.textContent]);
    const flags = () => [...host.querySelectorAll<HTMLButtonElement>('[data-testid^="renown-flag-"]')];
    return { host, q, words, looks, flags, choose, settle };
}

describe('RenownDialogComponent (doc 64 §17.4)', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        document.body.innerHTML = '';
    });

    it('lists the four looks in order, each open or with what it needs', async () => {
        const d = await render({ points: 40 });
        expect(d.words('renown-points')).toBe('Renown 40.');
        expect(d.looks()).toEqual([
            ['Flag colors', 'Open'],
            ['Arena Medal', 'Open'],
            ["Your starter's fans", 'Opens at 100 Renown'],
            ["Champion's Laurel", 'Opens at 250 Renown'],
        ]);
        expect(d.host.textContent).toContain('1 for bout 1, rising to 5 for bout 5, and 10 for the Final');
        // Only a worn piece the player has is sent to the Wardrobe.
        const wear = [...d.host.querySelectorAll('[data-testid="renown-wear"]')];
        expect(wear.map(p => [p.closest('.look')!.getAttribute('data-testid'), p.textContent])).toEqual([['renown-look-medal', 'Put it on in the Wardrobe.']]);
    });

    it('a flag color is a button named in words, the chosen one pressed', async () => {
        const d = await render({ points: 10, flags: 'green' });
        expect(d.flags().map(b => b.textContent!.trim())).toEqual(['As painted', 'Gold', 'Green', 'Violet', 'Teal']);
        const pressed = () => d.flags().filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.textContent!.trim());
        expect(pressed()).toEqual(['Green']);
        expect(d.host.querySelector('[role=group]')!.getAttribute('aria-labelledby')).toBe(d.host.querySelector('h3')!.id);
        d.q('renown-flag-violet')!.click();
        await d.settle();
        expect(d.choose).toHaveBeenCalledWith({ flags: 'violet' });
        expect(pressed()).toEqual(['Violet']);
    });

    it('the fans are one button, on and off, that says which', async () => {
        const d = await render({ points: 100 });
        const fans = () => [d.words('renown-fans'), d.q('renown-fans')!.getAttribute('aria-pressed')];
        expect(fans()).toEqual(['Fans: off', 'false']);
        d.q('renown-fans')!.click();
        await d.settle();
        expect(fans()).toEqual(['Fans: on', 'true']);
        d.q('renown-fans')!.click();
        await d.settle();
        expect(fans()).toEqual(['Fans: off', 'false']);
        expect(d.choose.mock.calls).toEqual([[{ fans: true }], [{ fans: false }]]);
    });

    it('a closed choice cannot be pressed', async () => {
        const d = await render({ points: 9 });
        const buttons = [...d.flags(), d.q('renown-fans')!];
        expect(buttons).toHaveLength(6);
        for (const button of buttons) {
            expect(button.disabled).toBe(true);
            button.click();
        }
        expect(d.choose).not.toHaveBeenCalled();
    });

    it('says a record cannot be read, with every look closed', async () => {
        const d = await render(null);
        expect(d.words('renown-unreadable')).toContain("Your Renown can't be read");
        expect(d.q('renown-points')).toBeNull();
        expect(d.host.querySelectorAll('[data-open="true"]')).toHaveLength(0);
        expect(d.flags().every(b => b.disabled)).toBe(true);
    });

    it('says a choice that was not saved, until the next one is', async () => {
        const d = await render({ points: 10 });
        d.choose.mockResolvedValueOnce(false);
        d.q('renown-flag-gold')!.click();
        await d.settle();
        expect(d.q('renown-failed')!.getAttribute('role')).toBe('status');
        expect(d.words('renown-failed')).toBe("That choice couldn't be saved. Please try again.");
        expect(d.q('renown-flag-gold')!.getAttribute('aria-pressed')).toBe('false');
        d.q('renown-flag-gold')!.click();
        await d.settle();
        expect(d.words('renown-failed')).toBe('');
    });

    it("the Wardrobe's lines name the points the two pieces open at", () => {
        const { medal, laurel } = BALANCE.colosseum.renownSteps;
        expect(enText('story.wardrobe.earn.colosseum-medal')).toBe(`Earn ${medal} Renown at Marowak's Colosseum`);
        expect(enText('story.wardrobe.earn.colosseum-laurel')).toBe(`Earn ${laurel} Renown at Marowak's Colosseum`);
    });
});
