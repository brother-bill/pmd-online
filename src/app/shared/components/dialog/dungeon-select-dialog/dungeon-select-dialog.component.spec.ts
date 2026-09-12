import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DungeonSelectDialogComponent } from './dungeon-select-dialog.component';
import { ProgressService } from '../../../../core/services/progress/progress.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { RaidScheduleService } from '../../../../core/services/raid/raid-schedule.service';
import { PartySessionService } from '../../../../core/services/party/party-session.service';
import {
    DUNGEON_REGISTRY,
    bossLevel,
    dungeonLevel,
    enemyLevelForFloor,
} from '../../../config/dungeon-registry';
import { RAID_FLOORS, raidBossLevel, raidEnemyLevel } from '../../../config/raid-config';
import { BALANCE } from '../../../config/balance.config';

/**
 * The real en.json, so the spec also fails when a referenced
 * `dungeon_select.*` key goes missing (validate:story-keys only covers
 * `story.*`).
 */
const EN_JSON = ['public/i18n/en.json', 'apps/pmd-online/public/i18n/en.json']
    .map(p => join(process.cwd(), p))
    .find(existsSync);
const EN = JSON.parse(readFileSync(EN_JSON!, 'utf-8')) as Record<string, unknown>;

function lookup(key: string): string {
    let node: unknown = EN;
    for (const part of key.split('.')) {
        node = (node as Record<string, unknown> | undefined)?.[part];
    }
    if (typeof node !== 'string') throw new Error(`missing en.json key: ${key}`);
    return node;
}

/** Minimal ngx-translate stand-in: real en.json strings, `{{x}}` params. */
const transStub = {
    instant: (key: string, params?: Record<string, unknown>) =>
        lookup(key).replace(/\{\{\s*(\w+)\s*\}\}/g, (_, name: string) =>
            String(params?.[name] ?? '')),
};

describe('DungeonSelectDialogComponent', () => {
    const PARTY_LEVEL = 20;

    const week = {
        weekKey: '2026-W37',
        raid: { boss: 'Kyogre', dexNo: 382, sourceDungeonId: DUNGEON_REGISTRY[0].id },
        source: 'local' as const,
    };

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [DungeonSelectDialogComponent],
            providers: [
                { provide: DialogRef, useValue: { close: vi.fn() } },
                { provide: TranslationService, useValue: transStub },
                {
                    provide: ProgressService,
                    useValue: {
                        isUnlocked: (index: number) => index === 1,
                        isCleared: () => true,
                    },
                },
                {
                    provide: SaveService,
                    useValue: {
                        getParty: async () => [
                            { id: 'a', species: 'Piplup', level: PARTY_LEVEL, partySlot: 0 },
                            { id: 'b', species: 'Turtwig', level: PARTY_LEVEL, partySlot: 1 },
                        ],
                        getBag: async () => [],
                        getBagCap: async () => 24,
                        getMissions: async () => [],
                        hasClaimedRaid: async () => false,
                    },
                },
                {
                    provide: RaidScheduleService,
                    useValue: {
                        current: () => week,
                        localWeek: () => week,
                        resolve: async () => week,
                    },
                },
                {
                    provide: PartySessionService,
                    useValue: { isActive: () => false, peers: () => [] },
                },
            ],
        }).compileComponents();
    });

    async function render(): Promise<HTMLElement> {
        const fixture = TestBed.createComponent(DungeonSelectDialogComponent);
        fixture.detectChanges();
        await fixture.whenStable(); // constructor loads (party, raid claim…)
        fixture.detectChanges();
        return fixture.nativeElement as HTMLElement;
    }

    it('shows the raid level wall derived from raid-config, not literals', async () => {
        const el = await render();
        const raidRow = el.querySelector('.raid-row');
        expect(raidRow).not.toBeNull();
        // Expected values come from the SAME config functions the component
        // must use — move RAID_DUNGEON_LEVEL and this stays green only if
        // the label tracks it.
        const expected = lookup('dungeon_select.level_range')
            .replace('{{min}}', String(raidEnemyLevel(1)))
            .replace('{{max}}', String(raidEnemyLevel(RAID_FLOORS)))
            .replace('{{boss}}', String(raidBossLevel()));
        expect(raidRow!.textContent).toContain(expected);
    });

    it('shows each dungeon row’s floor ramp and boss level from the registry curve', async () => {
        const el = await render();
        const firstRow = el.querySelector('.dungeon-list .dungeon-row');
        expect(firstRow).not.toBeNull();
        const def = DUNGEON_REGISTRY[0];
        const dl = dungeonLevel(def.index);
        const expected = lookup('dungeon_select.level_range')
            .replace('{{min}}', String(enemyLevelForFloor(dl, 1, def.floors)))
            .replace('{{max}}', String(enemyLevelForFloor(dl, def.floors, def.floors)))
            .replace('{{boss}}', String(bossLevel(dl)));
        expect(firstRow!.textContent).toContain(expected);
    });

    it('warns in text (not colour alone) when the party is far under the raid', async () => {
        const el = await render();
        const chip = el.querySelector('.raid-row .readiness');
        expect(chip).not.toBeNull();
        expect(chip!.classList.contains('under')).toBe(true);
        // The warning must survive with colour stripped: visible text…
        expect(chip!.textContent).toContain(lookup('dungeon_select.under_leveled'));
        // …and an accessible name carrying the numbers a SR should announce.
        const aria = chip!.getAttribute('aria-label') ?? '';
        expect(aria).toContain(String(PARTY_LEVEL));
        expect(aria).toContain(String(raidEnemyLevel(1)));
    });

    it('marks an on-level dungeon as in range', async () => {
        const el = await render();
        // Dungeon 1 opens at dungeonLevel(1) ≈ 3 — a level-20 party is fine.
        const chip = el.querySelector('.dungeon-list .dungeon-row .readiness');
        expect(chip).not.toBeNull();
        expect(chip!.classList.contains('under')).toBe(false);
        expect(chip!.textContent).toContain(lookup('dungeon_select.in_range'));
    });

    /**
     * The retro-list retrofit (doc 29). 104 dungeons behind a scrollbar is a
     * thumb ~4% tall; behind a cursor window it is a page number.
     */
    describe('cursor windowing', () => {
        const PAGES = Math.ceil(DUNGEON_REGISTRY.length / BALANCE.cursorListWindow);

        it('renders one window of rows, numbered against all 104 dungeons', async () => {
            const el = await render();
            const items = el.querySelectorAll('.dungeon-list li');
            expect(items).toHaveLength(BALANCE.cursorListWindow);
            expect(items[0].getAttribute('aria-posinset')).toBe('1');
            expect(items[0].getAttribute('aria-setsize')).toBe(String(DUNGEON_REGISTRY.length));
        });

        it('replaces the scrollbar with a page counter over the whole registry', async () => {
            const el = await render();
            const counter = el.querySelector('.counter');
            expect(counter).not.toBeNull();
            expect(counter!.textContent!.trim()).toBe(
                lookup('list_nav.page')
                    .replace('{{page}}', '1')
                    .replace('{{pages}}', String(PAGES)),
            );
        });

        it('keeps a locked row focusable so the cursor index stays the row index', async () => {
            const el = await render();
            // The stub unlocks only DUNGEON_REGISTRY[0]; row 2 is locked.
            const locked = el.querySelectorAll<HTMLButtonElement>('.dungeon-row.locked');
            expect(locked.length).toBeGreaterThan(0);
            expect(locked[0].disabled).toBe(false);
            expect(locked[0].getAttribute('aria-disabled')).toBe('true');
            // …and says so in words, not colour alone (1.4.1).
            expect(locked[0].textContent).toContain('Locked');
        });

        it('is one tab stop, on the cursor row', async () => {
            const el = await render();
            const tabbable = Array.from(
                el.querySelectorAll('.dungeon-list .dungeon-row'),
            ).filter(b => b.getAttribute('tabindex') === '0');
            expect(tabbable).toHaveLength(1);
            expect(tabbable[0].getAttribute('aria-current')).toBe('true');
        });
    });
});
