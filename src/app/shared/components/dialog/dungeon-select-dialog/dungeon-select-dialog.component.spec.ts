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

/** Same two-candidate route as en.json, for the source-level assertions. */
const COMPONENT_SOURCE = readFileSync(
    [
        'src/app/shared/components/dialog/dungeon-select-dialog',
        'apps/pmd-online/src/app/shared/components/dialog/dungeon-select-dialog',
    ]
        .map(p => join(process.cwd(), p, 'dungeon-select-dialog.component.ts'))
        .find(existsSync)!,
    'utf-8',
);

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

    /** A dungeon row, never one of the two specials that precede them. */
    const GATE_ROW = '.dungeon-list .dungeon-row:not(.special-row)';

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
        const firstRow = el.querySelector(GATE_ROW);
        expect(firstRow).not.toBeNull();
        const def = DUNGEON_REGISTRY[0];
        const dl = dungeonLevel(def.index);
        const expected = lookup('dungeon_select.level_range')
            .replace('{{min}}', String(enemyLevelForFloor(dl, 1, def.floors)))
            .replace('{{max}}', String(enemyLevelForFloor(dl, def.floors, def.floors)))
            .replace('{{boss}}', String(bossLevel(dl)));
        expect(firstRow!.textContent).toContain(expected);
    });

    /**
     * The under-level warning is the level range itself (playtest
     * 2026-09-14). The row used to add a derived "In range"/"Under-levelled"
     * chip on a third stacked line; it gated nothing, it overflowed the row,
     * and its aria-label REPLACED the button's visible text in the computed
     * accessible name. Both halves are asserted here so neither comes back
     * by accident.
     */
    it('says how hard a dungeon is with its levels, not a derived chip', async () => {
        const el = await render();
        expect(el.querySelector('.readiness')).toBeNull();
        const row = el.querySelector(GATE_ROW)!;
        expect(row.querySelector('.level')).not.toBeNull();
    });

    it('names every row by its own visible text (2.5.3)', async () => {
        const el = await render();
        const rows = el.querySelectorAll('.dungeon-row');
        expect(rows.length).toBeGreaterThan(0);
        for (const row of rows) {
            // Neither the button nor anything inside it may carry a name of
            // its own: a labelled descendant is what the accessible-name
            // algorithm uses INSTEAD of that descendant's text.
            expect(row.getAttribute('aria-label')).toBeNull();
            expect(row.querySelector('[aria-label]')).toBeNull();
            expect(row.textContent!.trim().length).toBeGreaterThan(0);
        }
    });

    /**
     * Job 607. The pit and the raid used to be banners PINNED above the
     * list, which cost the window a row each — on a landscape phone
     * (844×390) that left the gate showing ONE dungeon. They are two more
     * things you can choose, so they are two more rows of the list that
     * chooses things, and the window's arithmetic gets them back.
     */
    describe('the pit and the raid are rows, not pinned banners', () => {
        it('puts them first in the cursor list, reachable like any other row', async () => {
            const el = await render();
            const items = el.querySelectorAll('.dungeon-list li');
            expect(items[0].querySelector('.pit-row')).not.toBeNull();
            expect(items[1].querySelector('.raid-row')).not.toBeNull();
            // Set position counts them, so "1 of 106" is the truth.
            expect(items[0].getAttribute('aria-posinset')).toBe('1');
            expect(items[1].getAttribute('aria-posinset')).toBe('2');
            expect(items[1].getAttribute('aria-setsize')).toBe(
                String(DUNGEON_REGISTRY.length + 2),
            );
            // Rows, so the roving tabindex and the cursor reach them.
            for (const row of ['.pit-row', '.raid-row']) {
                expect(el.querySelector(row)!.getAttribute('tabindex')).not.toBeNull();
            }
        });

        it('leaves nothing pinned outside the list', async () => {
            const el = await render();
            for (const row of el.querySelectorAll('.pit-row, .raid-row')) {
                expect(row.closest('.dungeon-list')).not.toBeNull();
            }
        });

        /**
         * 1.4.1: the gold frame is decoration. A special row says what it is
         * in its name and in its band word, both of which survive with
         * colour off.
         */
        it('tells a special row apart in words, not colour alone', async () => {
            const el = await render();
            expect(el.querySelector('.pit-row')!.textContent).toContain(
                lookup('dungeon_select.pit_band'),
            );
            expect(el.querySelector('.raid-row')!.textContent).toContain(
                lookup('dungeon_select.raid_band'),
            );
        });

        /**
         * Folding them in is row-NEUTRAL on its own — the window simply
         * reclaims the two rows the banners took and then spends them on
         * the two rows that replaced them. The landscape gain comes from
         * the short-viewport row (844×390: 168 layout px of list, so a
         * 44px stride is three rows and a 31px stride is five). jsdom has
         * neither media queries nor layout, so this is source-level, in the
         * same idiom as dialog-chrome-budget.spec.ts — the probe scripts
         * measure the pixels.
         */
        it('shrinks the row on a short viewport rather than hiding any of it', () => {
            expect(COMPONENT_SOURCE).toMatch(/@media \(max-height: \d+px\)/);
            // Not one `display: none` in the whole stylesheet: the compact
            // row re-flows its two lines onto one and keeps every fact,
            // including the "Locked" word a locked row carries for 1.4.1.
            expect(COMPONENT_SOURCE).not.toMatch(/display:\s*none/);
        });

        /** The one thing pinning bought: visible from page 13, and not a control. */
        it('keeps a compact status caption in the header that is not a control', async () => {
            const el = await render();
            const status = el.querySelector('.gate-status')!;
            expect(status.textContent).toContain(lookup('dungeon_select.status_pit'));
            expect(status.textContent).toContain(lookup('dungeon_select.status_raid'));
            expect(status.querySelector('button, a, [tabindex]')).toBeNull();
            expect(status.matches('button, a, [tabindex]')).toBe(false);
        });
    });

    /**
     * The retro-list retrofit (doc 29). 104 dungeons behind a scrollbar is a
     * thumb ~4% tall; behind a cursor window it is a page number.
     */
    describe('cursor windowing', () => {
        /** Every dungeon plus the pit and the raid — see the block above. */
        const ENTRIES = DUNGEON_REGISTRY.length + 2;
        const PAGES = Math.ceil(ENTRIES / BALANCE.cursorListWindow);

        it('renders one window of rows, numbered against every entry', async () => {
            const el = await render();
            const items = el.querySelectorAll('.dungeon-list li');
            expect(items).toHaveLength(BALANCE.cursorListWindow);
            expect(items[0].getAttribute('aria-posinset')).toBe('1');
            expect(items[0].getAttribute('aria-setsize')).toBe(String(ENTRIES));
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
