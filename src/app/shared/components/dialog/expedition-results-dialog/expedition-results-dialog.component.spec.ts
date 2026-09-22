import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import {
    ExpeditionResultsDialogComponent,
    type ExpeditionResultsData,
} from './expedition-results-dialog.component';

/**
 * The expedition results screen, for a live exit that brought the bag home
 * (doc 06 / 2026-07-28). The settlement that fills `lootBanked` is the
 * scene's, pinned in `core/scenes/dungeon/loot-return.spec.ts`; this is the
 * half the player reads — the haul is listed as brought home, by name and
 * count — and the one exit, "Return to town", closes the dialog (the scene
 * changes on that close).
 *
 * Part of what replaced `e2e/tests/loot-return.spec.ts`.
 */
function render(over: Partial<ExpeditionResultsData> = {}) {
    const data: ExpeditionResultsData = {
        dungeonName: 'Tiny Woods',
        outcome: 'clear',
        firstClear: false,
        moneyEarned: 0,
        rpEarned: 0,
        moneyLost: 0,
        lootBanked: [],
        lootLostQty: 0,
        rescuesCompleted: 0,
        missionsCompleted: [],
        ...over,
    };
    let closes = 0;
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [ExpeditionResultsDialogComponent],
        providers: [
            { provide: DIALOG_DATA, useValue: data },
            { provide: DialogRef, useValue: { close: () => void closes++ } },
        ],
    });
    const fixture = TestBed.createComponent(ExpeditionResultsDialogComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    return { host, closes: () => closes };
}

describe('ExpeditionResultsDialogComponent — loot brought home', () => {
    it('lists the carried supplies as brought home, by name and count', () => {
        const { host } = render({
            lootBanked: [
                { itemId: 'oran_berry', qty: 3 },
                { itemId: 'apple_red', qty: 2 },
            ],
        });
        const line = [...host.querySelectorAll('li')]
            .map(li => li.textContent?.replace(/\s+/g, ' ').trim() ?? '')
            .find(text => /brought home/i.test(text));
        expect(line).toBeDefined();
        expect(line).toMatch(/Oran Berry ×3/);
        expect(line).toMatch(/Apple ×2/);
        // Nothing overflowed, so neither overflow line is shown
        expect(host.textContent).not.toMatch(/sent to storage|No room left/);
    });

    it('says nothing about a haul when nothing came home', () => {
        const { host } = render();
        expect(host.textContent).not.toMatch(/brought home/i);
    });

    it('"Return to town" closes the results', () => {
        const { host, closes } = render({ lootBanked: [{ itemId: 'oran_berry', qty: 3 }] });
        const button = [...host.querySelectorAll<HTMLButtonElement>('button')].find(b =>
            /return to town/i.test(b.textContent ?? ''),
        );
        expect(button).toBeDefined();
        button!.click();
        expect(closes()).toBe(1);
    });
});
