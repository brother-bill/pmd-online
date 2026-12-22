import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslateService } from '@ngx-translate/core';
import type { Mission } from '@singularity/pmd-contracts';
import {
    ExpeditionResultsDialogComponent,
    missionResultLabel,
    type ExpeditionResultsData,
} from './expedition-results-dialog.component';
import { SaveService } from '../../../../../core/services/save/save.service';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import type { StorageUsage } from '../../../../../shared/lib/items/storage-pools';
import { logText } from '../../../../../../testing/log-text';

/**
 * The expedition results screen, for a live exit that brought the bag home
 * (doc 06 / 2026-07-28). The settlement that fills `lootBanked` is the
 * scene's, pinned in `features/dungeon/scenes/loot-return.spec.ts`; this is the
 * half the player reads — the haul is listed as brought home, by name and
 * count — and the one exit, "Return to town", closes the dialog (the scene
 * changes on that close).
 *
 * Part of what replaced `e2e/tests/loot-return.spec.ts`.
 */
/** Every limit after the haul landed, as `SaveService.getStorageUsage` answers. */
const USAGE: StorageUsage = {
    kangaskhan: { used: 64, cap: 64, locked: 0 },
    home: { used: 12, cap: 500, locked: 0 },
    materials: { used: 7, cap: 999, locked: 0 },
};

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
    let usageReads = 0;
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [ExpeditionResultsDialogComponent],
        providers: [
            { provide: DIALOG_DATA, useValue: data },
            { provide: DialogRef, useValue: { close: () => void closes++ } },
            // The REAL en.json, so a keyed line that lost its row reads as
            // its key and fails the text it is asserted on.
            { provide: TranslateService, useValue: { instant: logText } },
            {
                provide: SaveService,
                useValue: {
                    getStorageUsage: async () => {
                        usageReads++;
                        return USAGE;
                    },
                },
            },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
        ],
    });
    const fixture = TestBed.createComponent(ExpeditionResultsDialogComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    /** Let the usage read land, then render what it says. */
    const settle = async () => {
        await new Promise(resolve => setTimeout(resolve, 0));
        fixture.detectChanges();
    };
    return { host, closes: () => closes, settle, usageReads: () => usageReads };
}

/** The text of the first element matching `selector`, whitespace collapsed. */
function lineText(host: HTMLElement, selector: string): string {
    return host.querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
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

describe('ExpeditionResultsDialogComponent — overspill', () => {
    it('keys the "sent to storage" line and names the limit the stored loot went to', async () => {
        const { host, settle } = render({ lootStored: [{ itemId: 'oran_berry', qty: 5 }] });
        await settle();
        const line = lineText(host, 'li.stored');
        expect(line.startsWith(logText('story.results.lootStored'))).toBe(true);
        expect(line).toMatch(/Oran Berry ×5/);
        // A berry is Kangaskhan's; the home limit is not mentioned.
        const limits = [...host.querySelectorAll<HTMLElement>('li.stored .limit')];
        expect(limits.map(limit => limit.dataset['pool'])).toEqual(['kangaskhan']);
        expect(limits[0].querySelector('[aria-hidden="true"]')?.textContent?.trim()).toBe(
            logText('capacity.kangaskhan', { used: 64, max: 64 }),
        );
        expect(limits[0].querySelector('.sr-only')?.textContent?.trim()).toBe(
            logText('capacity.aria.kangaskhan', { used: 64, max: 64 }),
        );
    });

    it('names every limit the overspill reached: a berry, a tool and crafting stock', async () => {
        const { host, settle } = render({
            lootStored: [
                { itemId: 'wood', qty: 3 },
                { itemId: 'needle', qty: 1 },
                { itemId: 'oran_berry', qty: 5 },
            ],
        });
        await settle();
        const limits = [...host.querySelectorAll<HTMLElement>('li.stored .limit')];
        // Counter order, not loot order.
        expect(limits.map(limit => limit.dataset['pool'])).toEqual(['kangaskhan', 'home', 'materials']);
        expect(limits[1].textContent).toContain(logText('capacity.home', { used: 12, max: 500 }));
        expect(limits[2].textContent).toContain(logText('capacity.materials', { used: 7, max: 999 }));
    });

    it('keys the "waiting in the square" line', () => {
        const { host } = render({ lootOwed: [{ itemId: 'oran_berry', qty: 2 }] });
        const line = lineText(host, 'li.owed');
        expect(line.startsWith(logText('story.results.lootOwed'))).toBe(true);
        expect(line).toMatch(/Oran Berry ×2/);
        expect(host.querySelector('li.stored')).toBeNull();
    });

    it('reads no storage numbers when nothing was sent to storage', async () => {
        const { host, settle, usageReads } = render({ lootBanked: [{ itemId: 'oran_berry', qty: 3 }] });
        await settle();
        expect(usageReads()).toBe(0);
        expect(host.querySelector('.limit')).toBeNull();
    });
});

describe('ExpeditionResultsDialogComponent — a story clear names itself (owner playtest 2026-11-29)', () => {
    it('says "Dungeon cleared!" over an ordinary clear', () => {
        const { host } = render();
        expect(lineText(host, 'h2.title')).toBe('Dungeon cleared!');
        expect(lineText(host, 'p.subtitle')).toBe('Tiny Woods: expedition results');
    });

    it("reads the Act 4 farewell's own heading instead, with the dungeon's name in the subheading", () => {
        const { host } = render({
            dungeonName: 'Silent Chasm',
            firstClear: true,
            headingKey: 'story.act4.pecharunt.first.results.heading',
            subheadingKey: 'story.act4.pecharunt.first.results.subheading',
        });
        expect(lineText(host, 'h2.title')).toBe('The bell rang');
        expect(lineText(host, 'p.subtitle')).toBe('Silent Chasm: everything it kept has gone home');
        expect(host.textContent).not.toMatch(/Dungeon cleared/);
    });

    it('keeps a defeat a defeat, whatever heading a scene asked for', () => {
        const { host } = render({ outcome: 'collapse', headingKey: 'story.act4.pecharunt.first.results.heading' });
        expect(lineText(host, 'h2.title')).toBe('Your team was defeated…');
    });
});

describe('ExpeditionResultsDialogComponent — the boss reward is the first clear\'s (owner 2026-12-06)', () => {
    const lines = (host: HTMLElement) =>
        [...host.querySelectorAll('li')].map(li => li.textContent?.replace(/\s+/g, ' ').trim() ?? '');

    it('names the story reward on its own line, marked "first clear", apart from the rest of the money', () => {
        const { host } = render({ firstClear: true, moneyEarned: 1400, storyReward: 1000 });
        expect(lines(host)).toContain('💰 Boss reward: 1000 Poké (first clear)');
        expect(lines(host)).toContain('💰 Earned 400 Poké');
    });

    it('says only the money on a later clear, with no boss reward line', () => {
        const { host } = render({ moneyEarned: 400 });
        expect(lines(host)).toEqual(['💰 Earned 400 Poké']);
        expect(host.textContent).not.toMatch(/Boss reward|first clear\)/);
    });

    it('drops the plain money line when the story reward was all of it', () => {
        const { host } = render({ firstClear: true, moneyEarned: 1000, storyReward: 1000 });
        expect(lines(host)).toEqual(['💰 Boss reward: 1000 Poké (first clear)']);
    });
});

describe('ExpeditionResultsDialogComponent — a carried Egg on a collapse (doc 91 §2.4)', () => {
    it('names the Egg the cut took on its own line, beside the item count it is part of', () => {
        const { host } = render({ outcome: 'collapse', lootLostQty: 3, eggLost: true });
        const losses = [...host.querySelectorAll('li.loss')].map(li => li.textContent?.replace(/\s+/g, ' ').trim());
        expect(losses).toEqual(['📦 Lost 3 carried item(s)', '🥚 Lost your Egg']);
    });

    it('says nothing of an Egg when none was lost', () => {
        const { host } = render({ outcome: 'collapse', lootLostQty: 2 });
        expect(host.textContent).not.toMatch(/Egg/);
    });
});

describe('ExpeditionResultsDialogComponent — mission credits', () => {
    const mission = (over: Partial<Mission>): Mission => ({
        id: 'daily-1',
        kind: 'daily',
        type: 'defeat-outlaw',
        dungeonId: 'tiny-woods',
        targetFloor: 3,
        client: 'Pichu',
        target: 'Zubat',
        difficulty: 1,
        reward: { money: 100, rp: 10 },
        ...over,
    });

    it.each<[string, Partial<Mission>]>([
        ['Guarded Pichu from Zubat', { type: 'escort', variant: 'bodyguard' }],
        ["Brought out Pichu's treasure", { type: 'find-item', variant: 'treasure-hunt', target: 'box_deluxe' }],
        ['Caught the thief Zubat', { variant: 'thief' }],
        ['Defeated Zubat and its gang', { variant: 'monster-house' }],
        ['Defeated the disguised outlaw Zubat', { variant: 'impostor' }],
        // The plain jobs beside them, in today's words.
        ['Rescued Zubat for Pichu', { type: 'rescue' }],
        ['Defeated the outlaw Zubat', { type: 'defeat-outlaw' }],
        ['Escorted Pichu safely', { type: 'escort' }],
    ])('credits "%s"', (text, over) => {
        const { host } = render({ missionsCompleted: [missionResultLabel(mission(over))] });
        const lines = [...host.querySelectorAll('li')].map(li => li.textContent?.replace(/\s+/g, ' ').trim() ?? '');
        expect(lines.some(line => line.includes(text))).toBe(true);
    });
});
