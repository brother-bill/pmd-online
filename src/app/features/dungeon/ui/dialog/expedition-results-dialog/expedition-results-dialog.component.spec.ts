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
import { itemIconChain } from '../../../../../shared/lib/items/item-icon';
import { esInstant } from '../../../../../../testing/es-pack';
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
    exclusive: { used: 0, cap: 999, locked: 0 },
};

function render(over: Partial<ExpeditionResultsData> = {}, instant: (key: string, params?: Record<string, string | number>) => string = logText) {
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
            { provide: TranslateService, useValue: { instant } },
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

describe('ExpeditionResultsDialogComponent: held items a collapse took (owner, 2027-01-02)', () => {
    const losses = (data: Partial<ExpeditionResultsData>) =>
        [...render({ outcome: 'collapse', ...data }).host.querySelectorAll('li.loss')].map(li => li.textContent?.replace(/\s+/g, ' ').trim());

    it('names each one and who held it, after the count of the bag, which it is not part of', () => {
        expect(losses({ lootLostQty: 2, heldLost: [{ itemId: 'power_band', name: 'Biscuit' }, { itemId: 'power_band' }] })).toEqual([
            '📦 Lost 2 carried item(s)', '🎒 Lost Power Band, held by Biscuit', '🎒 Lost a held item: Power Band',
        ]);
    });

    it('says a fusion ended, and that both are there', () => {
        expect(losses({ fusionsEnded: [{ itemId: 'dna_splicers', name: 'Kyurem', partner: 'Zekrom' }] }))
            .toEqual(['💔 Lost the DNA Splicers: Kyurem and Zekrom are two Pokémon again']);
    });
});

describe('ExpeditionResultsDialogComponent: the floors a run skipped by shortcut (doc 105)', () => {
    it.each(['clear', 'collapse', 'sos'] as const)('names them on a run that ended in a %s', outcome => {
        const { host } = render({ outcome, floorsSkipped: 11 });
        expect(host.querySelector('ul.lines')?.textContent).toContain('Floors skipped by shortcut: 11');
    });

    it.each([0, undefined])('says nothing with %s skipped', floorsSkipped => {
        const { host } = render({ floorsSkipped });
        expect(host.textContent).not.toMatch(/shortcut|floors-skipped/i);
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

describe('ExpeditionResultsDialogComponent — item names and pictures', () => {
    const lines = (host: HTMLElement) =>
        [...host.querySelectorAll('li')].map(li => li.textContent?.replace(/\s+/g, ' ').trim() ?? '');
    const icons = (root: Element) => [...root.querySelectorAll<HTMLImageElement>('app-item-icon img')];

    const everyList: Partial<ExpeditionResultsData> = {
        clearItem: { itemId: 'cleanse_orb', qty: 2 },
        bossDrop: { itemId: 'blast_seed', qty: 1 },
        haul: [{ itemId: 'wood', qty: 3 }],
        haulScroll: 'toolbox',
        lootBanked: [
            { itemId: 'oran_berry', qty: 3 },
            { itemId: 'apple_red', qty: 1 },
        ],
        lootStored: [{ itemId: 'petrify_orb', qty: 1 }],
        lootOwed: [{ itemId: 'tm_ice_beam', qty: 1 }],
        party: [
            {
                species: 'Pikachu',
                level: 8,
                hp: 20,
                maxHp: 26,
                heldItem: 'oran_berry',
                stats: { atk: 12, spAtk: 13, def: 11, spDef: 12, speed: 10 },
                boostedKeys: [],
            },
        ],
    };

    it('names every item in Spanish: rewards, lists, the learned recipe and the held item', () => {
        const { host } = render(everyList, esInstant);
        expect(lines(host)).toEqual([
            `🎁 Premio por primera superación: ${esInstant('item_names.id.cleanse_orb')} ×2`,
            `👑 Botín del jefe: ${esInstant('item_names.id.blast_seed')} ×1`,
            `🪵 Materiales: ${esInstant('item_names.id.wood')} ×3`,
            '📜 Aprendido: Caja de Herramientas',
            `🎒 Traído a casa: ${esInstant('item_names.id.oran_berry')} ×3, ${esInstant('item_names.id.apple_red')} ×1`,
            `${esInstant('story.results.lootStored')} ${esInstant('item_names.id.petrify_orb')} ×1`,
            `${esInstant('story.results.lootOwed')} MT Ice Beam ×1`,
        ]);
        expect(lineText(host, '.member-item')).toBe(`🎒 ${esInstant('item_names.id.oran_berry')}`);
        expect(host.textContent).not.toMatch(/Oran Berry|Cleanse Orb|item_names/);
    });

    it('reads in English exactly as the comma-joined text did', () => {
        const { host } = render(everyList);
        expect(lines(host).slice(0, 5)).toEqual([
            '🎁 First-clear reward: Cleanse Orb ×2',
            '👑 Boss drop: Blast Seed ×1',
            '🪵 Materials: Wood ×3',
            '📜 Learned: Toolbox',
            '🎒 Brought home: Oran Berry ×3, Apple ×1',
        ]);
    });

    it('draws one decorative icon per item, its own art', () => {
        const { host } = render(everyList);
        expect([...host.querySelectorAll('li')].map(li => icons(li).length)).toEqual([1, 1, 1, 1, 2, 1, 1]);
        expect(icons(host.querySelector('.member-item')!)).toHaveLength(1);
        expect(icons(host).every(img => img.getAttribute('alt') === '')).toBe(true);
        expect(icons(host)[0].src).toContain(itemIconChain('cleanse_orb')[0].path);
    });

    it('keeps the icon box when the art fails to load, so the line does not move', () => {
        const { host } = render({ lootBanked: [{ itemId: 'oran_berry', qty: 3 }] });
        for (const _ of itemIconChain('oran_berry')) {
            icons(host)[0].dispatchEvent(new Event('error'));
            TestBed.tick();
        }
        expect(icons(host)).toHaveLength(0);
        expect(host.querySelectorAll('app-item-icon')).toHaveLength(1);
        expect(lines(host)).toEqual(['🎒 Brought home: Oran Berry ×3']);
    });

    it('prints the id of an item it does not know, with no picture', () => {
        const { host } = render({ lootBanked: [{ itemId: 'not_an_item', qty: 2 }] }, esInstant);
        expect(lines(host)).toEqual(['🎒 Traído a casa: not_an_item ×2']);
        expect(host.querySelector('app-item-icon')).toBeNull();
    });
});
