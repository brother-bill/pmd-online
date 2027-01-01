import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { getItemDef } from '../../../../../shared/config/item-registry';
import { offeredSwaps, swapHelpsTeam } from '../../../lib/swap-shop/swap-shop';
import type { AnySwap, SwapRecipe } from '../../../lib/swap-shop/swap-shop';
import { SwapShopService } from '../../../services/swap-shop/swap-shop.service';
import type { SwapResult } from '../../../services/swap-shop/swap-shop.service';
import { SwapShopDialogComponent } from './swap-shop-dialog.component';
import { enNode } from '../../../../../../testing/en-pack';
import { HELD_CONFIRMS } from '../../../../../../testing/held-confirm';

/**
 * Croagunk's counter (doc 88 §5, EX-2b): what each tab lists, what the
 * detail pane says in words, and that Swap hands the service exactly the
 * picks, or says why it will not. The swap's own writes are
 * `swap-shop.service.spec.ts`'s.
 */

// The real English pack, so the spec reads the sentences a player reads.
function instant(key: string, params?: Record<string, string | number>): string {
    const node = enNode(key);
    if (typeof node !== 'string') return key;
    return node.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params?.[name] ?? ''));
}

async function settle(): Promise<void> {
    for (let i = 0; i < 8; i++) await Promise.resolve();
    TestBed.inject(ApplicationRef).tick();
}

const rows = () => [...document.querySelectorAll<HTMLButtonElement>('.swaps .swap-row')];
const rowNames = () => rows().map(row => row.querySelector('.swap-name')!.textContent!.trim());
const tabs = () => [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
const swapButton = () => document.querySelector<HTMLButtonElement>('button.swap')!;
const why = () => document.querySelector('.why')!.textContent!.trim();
const live = () => document.querySelector('.announce[role="status"]')!.textContent!.trim();
const detail = () => document.querySelector('.detail')!.textContent!.replace(/\s+/g, ' ');

const question = () => document.querySelector('app-confirm-dialog .body')?.textContent!.trim();
const answer = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('app-confirm-dialog button')].find(button => button.textContent!.trim() === label)!;

/** The first any-five item this build offers, and a species it helps (a family with no 1★ and 2★ chain). */
const ANY_FIVE = offeredSwaps().find((r): r is AnySwap => r.kind === 'any' && 'species' in r.output.appliesTo)!;
const ANY_FIVE_SPECIES = 'species' in ANY_FIVE.output.appliesTo ? ANY_FIVE.output.appliesTo.species[0] : '';

describe('SwapShopDialogComponent', () => {
    let pad: Subject<{ type: string; action: string }>;
    let bag: { itemId: string; qty: number; stickyQty?: number }[];
    let storage: { itemId: string; qty: number; lockedQty: number }[];
    let party: { id: string; species: string; partySlot: number }[];
    let swap: ReturnType<typeof vi.fn>;
    let restoreVisibility: () => void;

    beforeEach(() => {
        pad = new Subject();
        bag = [];
        storage = [];
        party = [{ id: 'r1', species: 'Scizor', partySlot: 0 }];
        swap = vi.fn(
            async (outputId: string): Promise<SwapResult> => ({
                ok: true,
                recipe: offeredSwaps().find(r => r.outputId === outputId) as SwapRecipe,
                delivery: 'bag',
            }),
        );
        // DialogService's walk skips what is not rendered; jsdom lays nothing out.
        const offsetParent = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent')!;
        Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
            configurable: true,
            get() {
                return this.parentElement;
            },
        });
        // The question puts its focus on the safe answer only where that is on screen; jsdom lays nothing out.
        const rects = vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
        restoreVisibility = () => {
            rects.mockRestore();
            Object.defineProperty(HTMLElement.prototype, 'offsetParent', offsetParent);
        };
        TestBed.configureTestingModule({
            providers: [
                { provide: SwapShopService, useValue: { swap } },
                {
                    provide: SaveService,
                    useValue: { getBag: async () => bag, getStorage: async () => storage, getParty: async () => party },
                },
                { provide: CrashReportService, useValue: { reportRejection: () => vi.fn() } },
                { provide: TranslationService, useValue: { instant } },
                {
                    provide: LibGamepadService,
                    useValue: {
                        registerAction: vi.fn(),
                        unregisterAction: vi.fn(),
                        armConfirmGrace: vi.fn(),
                        buttonEvents: () => pad,
                    },
                },
            ],
        });
    });

    afterEach(() => {
        TestBed.inject(DialogService).closeAll();
        pad.complete();
        restoreVisibility();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        TestBed.resetTestingModule();
    });

    async function open(): Promise<void> {
        TestBed.inject(DialogService).open(SwapShopDialogComponent);
        TestBed.inject(ApplicationRef).tick();
        await settle();
    }

    async function showTab(label: string): Promise<void> {
        tabs().find(tab => tab.textContent!.trim() === label)!.click();
        await settle();
    }

    it('a mouse on its way to Swap selects nothing: only a press does', async () => {
        const named = offeredSwaps().flatMap(r => (r.kind === 'named' ? [r] : [])).slice(0, 2);
        bag = named.map(r => ({ itemId: r.inputs[0], qty: 1 }));
        await open();
        const [first, second] = rows();
        expect(second).toBeDefined();
        first.click();
        await settle();
        const before = detail();

        second.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse', bubbles: true }));
        await settle();
        expect(first.getAttribute('aria-current')).toBe('true');
        expect(detail()).toBe(before);

        second.click();
        await settle();
        expect(second.getAttribute('aria-current')).toBe('true');
    });

    it('names itself and tabs its two lists', async () => {
        await open();
        expect(document.querySelector('cdk-dialog-container')!.getAttribute('aria-label')).toBe('Croagunk Swap Shop');
        expect(tabs().map(tab => tab.textContent!.trim())).toEqual(['Swaps', 'Any five']);
    });

    describe('Swaps', () => {
        it('lists only the swaps the bag and storage hold an input of, and says so when there are none', async () => {
            await open();
            expect(rows()).toEqual([]);
            expect(document.querySelector('app-swap-shop-dialog .empty')!.textContent).toContain('You hold none of the items a swap here takes.');

            TestBed.inject(DialogService).closeAll();
            storage = [{ itemId: 'scizor_card', qty: 1, lockedQty: 0 }];
            await open();
            // Steel Charm (Scizor Wing + Scizor Card) and Red Armlet (those two and the Charm).
            expect(rowNames()).toEqual(['Steel Charm', 'Red Armlet']);
        });

        it('says the stars, who it helps and each input held or missing in words, and why Swap is refused', async () => {
            bag = [{ itemId: 'scizor_wing', qty: 1 }];
            await open();
            expect(detail()).toContain('Steel Charm');
            expect(detail()).toContain('2★ (two stars)');
            expect(detail()).toContain('Scizor');
            const lines = [...document.querySelectorAll('.lines .line')].map(line => line.textContent!.replace(/\s+/g, ' ').trim());
            expect(lines).toEqual(['Scizor Wing Held', 'Scizor Card Missing']);
            expect(swapButton().getAttribute('aria-disabled')).toBe('true');
            expect(swapButton().hasAttribute('disabled')).toBe(false);
            expect(why()).toBe('Missing: Scizor Card.');

            swapButton().click();
            await settle();
            expect(swap).not.toHaveBeenCalled();
            expect(live()).toBe('Missing: Scizor Card.');
        });

        it('a row press puts the player on Swap, and Swap swaps and says where the item went', async () => {
            bag = [{ itemId: 'scizor_wing', qty: 1 }];
            storage = [{ itemId: 'scizor_card', qty: 1, lockedQty: 0 }];
            await open();
            rows()[0].click();
            await settle();
            expect(document.activeElement).toBe(swapButton());
            expect(swapButton().getAttribute('aria-disabled')).toBeNull();
            expect(rows()[0].querySelector('.swap-state')!.textContent!.trim()).toBe('Ready');

            swapButton().click();
            await settle();
            expect(question()).toBe("Swap 2 items for Steel Charm? You can't get them back.");
            // No holds the focus, and spends nothing.
            expect(document.activeElement).toBe(answer('Not now'));
            answer('Not now').click();
            await settle();
            expect(swap).not.toHaveBeenCalled();

            swapButton().click();
            await settle();
            answer('Swap').click();
            await settle();
            await settle();
            expect(swap).toHaveBeenCalledWith('steel_charm', { picks: [], interactive: true });
            expect(live()).toBe('Swapped for Steel Charm.');
        });
    });

    /** An item spent here is an exclusive one: the press that reaches Swap, and the one held on it, never answer the question. */
    describe('a held press', () => {
        beforeEach(() => {
            // The real pad service: its repeat of a held button is the subject.
            TestBed.overrideProvider(LibGamepadService, { useFactory: () => new LibGamepadService(), deps: [] });
            TestBed.overrideProvider(LibSoundFxService, { useValue: { play: () => undefined } });
            vi.useFakeTimers();
        });

        afterEach(() => {
            vi.useRealTimers();
        });

        for (const press of HELD_CONFIRMS) {
            it(`${press.name} on a row stops at Swap, and held on Swap it stops at the question`, async () => {
                // Enough for two Steel Charms; the row stays after the first.
                bag = [{ itemId: 'scizor_wing', qty: 2 }, { itemId: 'scizor_card', qty: 2 }];
                await open();
                rows()[0].focus();

                await press.hold();
                expect(document.activeElement).toBe(swapButton());
                expect(swap).not.toHaveBeenCalled();
                await press.letGo();

                await press.hold();
                expect(question()).toContain('Steel Charm');
                expect(document.activeElement).toBe(answer('Not now'));
                expect(swap).not.toHaveBeenCalled();
                await press.letGo();
                expect(question()).toContain('Steel Charm');
                expect(swap).not.toHaveBeenCalled();
            });
        }
    });

    describe('Any five', () => {
        it("lists the single 3★ items that help someone on the team, and says so when none does", async () => {
            // Scizor's line is a full 1★/1★/2★/3★ chain: no any-five item is his.
            await open();
            await showTab('Any five');
            expect(rows()).toEqual([]);
            expect(document.querySelector('app-swap-shop-dialog .empty')!.textContent).toContain('None of these items helps a Pokémon on your team.');

            TestBed.inject(DialogService).closeAll();
            party = [...party, { id: 'r2', species: ANY_FIVE_SPECIES, partySlot: 1 }];
            await open();
            await showTab('Any five');
            expect(rowNames()).toContain(getItemDef(ANY_FIVE.outputId)!.name);
            for (const name of rowNames()) {
                const recipe = offeredSwaps().find(r => getItemDef(r.outputId)?.name === name)!;
                expect(swapHelpsTeam(recipe, ['Scizor', ANY_FIVE_SPECIES]), name).toBe(true);
            }
        });

        it('takes five copies picked one by one, then hands the service exactly those', async () => {
            bag = [
                { itemId: 'scizor_wing', qty: 3 },
                { itemId: 'oran_berry', qty: 4 },
            ];
            storage = [{ itemId: 'red_armlet', qty: 2, lockedQty: 0 }];
            party = [{ id: 'r2', species: ANY_FIVE_SPECIES, partySlot: 0 }];
            const target = ANY_FIVE;
            await open();
            await showTab('Any five');
            const index = rowNames().indexOf(getItemDef(target.outputId)!.name);
            rows()[index].focus();
            await settle();

            // Only exclusive items are offered as payment; the berry is not one.
            const payNames = [...document.querySelectorAll('.pay-line .line-name')].map(n => n.textContent!.trim());
            expect(payNames).toEqual(['Red Armlet', 'Scizor Wing']);
            expect(why()).toBe('Choose 5 items to pay with (0 chosen).');
            expect(swapButton().getAttribute('aria-disabled')).toBe('true');

            const more = (name: string) =>
                document.querySelector<HTMLButtonElement>(`button.step.more[aria-label="One more ${name}"]`)!;
            for (let i = 0; i < 3; i++) more('Scizor Wing').click();
            await settle();
            // Held only three: a fourth press does nothing, and says so by aria-disabled.
            expect(more('Scizor Wing').getAttribute('aria-disabled')).toBe('true');
            more('Scizor Wing').click();
            more('Red Armlet').click();
            more('Red Armlet').click();
            await settle();
            expect(document.querySelector('.chosen')!.textContent!.trim()).toBe('Chosen: 5 of 5');
            expect(swapButton().getAttribute('aria-disabled')).toBeNull();

            swapButton().click();
            await settle();
            expect(question()).toMatch(/^Swap 5 items for /);
            answer('Swap').click();
            await settle();
            await settle();
            expect(swap).toHaveBeenCalledTimes(1);
            const [outputId, opts] = swap.mock.calls[0] as [string, { picks: string[]; interactive: boolean }];
            expect(outputId).toBe(target.outputId);
            expect([...opts.picks].sort()).toEqual(['red_armlet', 'red_armlet', 'scizor_wing', 'scizor_wing', 'scizor_wing']);
            expect(live()).toBe(`Swapped for ${getItemDef(target.outputId)!.name}.`);
            // The picks are spent: the counter starts the next swap from none.
            expect(document.querySelector('.chosen')!.textContent!.trim()).toBe('Chosen: 0 of 5');
        });
    });
});
