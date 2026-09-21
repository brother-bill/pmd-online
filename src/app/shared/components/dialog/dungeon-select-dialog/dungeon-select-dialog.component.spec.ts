import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DungeonSelectDialogComponent } from './dungeon-select-dialog.component';
import { ProgressService } from '../../../../core/services/progress/progress.service';
import { ProgressionService } from '../../../../core/services/progression/progression.service';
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
import { REGIONS, placementFor, threadsInRegion } from '../../../config/regions.config';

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
    /**
     * At the raid's entry floor, so the default stub is a team that may
     * enter it — the gate has its own describe block below, which lowers
     * this per test rather than leaving every other assertion to run
     * against a shut raid row.
     */
    const PARTY_LEVEL = BALANCE.raidMinLevel;

    const week = {
        weekKey: '2026-W37',
        raid: { boss: 'Kyogre', dexNo: 382, sourceDungeonId: DUNGEON_REGISTRY[0].id },
        source: 'local' as const,
    };

    /** A save whose active party is exactly these levels, leader first. */
    function saveStub(levels: number[]) {
        return {
            getParty: async () =>
                levels.map((level, slot) => ({
                    id: `member-${slot}`,
                    species: slot === 0 ? 'Piplup' : 'Turtwig',
                    level,
                    partySlot: slot,
                })),
            getBag: async () => [],
            getBagCap: async () => 24,
            getMissions: async () => [],
            hasClaimedRaid: async () => false,
        };
    }

    /** The dialog's own close spy, so a refused row can be shown to close nothing. */
    let dialogRef: { close: ReturnType<typeof vi.fn> };

    beforeEach(async () => {
        dialogRef = { close: vi.fn() };
        await TestBed.configureTestingModule({
            imports: [DungeonSelectDialogComponent],
            providers: [
                { provide: DialogRef, useValue: dialogRef },
                { provide: TranslationService, useValue: transStub },
                {
                    provide: ProgressService,
                    useValue: {
                        // Doc 21 §3.3: the question is asked by ID now. The
                        // stub is the shape of a fresh save — one door open,
                        // in the one region you start in.
                        isUnlocked: (id: string) => id === DUNGEON_REGISTRY[0].id,
                        isRegionArrived: (id: string) => id === 'the-hometown-wilds',
                        isCleared: () => true,
                    },
                },
                {
                    provide: ProgressionService,
                    useValue: {
                        refresh: async () => ({
                            regions: new Set(['the-hometown-wilds']),
                            threads: new Set<string>(),
                            dungeons: new Set([DUNGEON_REGISTRY[0].id]),
                        }),
                        whyDungeonLocked: () => ({
                            kind: 'cleared' as const,
                            dungeonId: DUNGEON_REGISTRY[0].id,
                            times: 1,
                        }),
                        whyRegionLocked: () => ({ kind: 'rank' as const, tier: 2 }),
                        whyThreadLocked: () => ({ kind: 'rank' as const, tier: 2 }),
                    },
                },
                { provide: SaveService, useValue: saveStub([PARTY_LEVEL, PARTY_LEVEL]) },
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

    /** A dungeon row: never a special, never a region / route header. */
    const GATE_ROW = '.dungeon-list .dungeon-row:not(.special-row):not(.group-row)';

    /**
     * How many rows the list has with the stub's save (doc 21 §2): the two
     * specials, one header per region, and — because only the Hometown Wilds
     * is arrived at, and an OPEN group is expanded by default — that region's
     * spine dungeons plus a header for each of its lateral routes. The routes
     * themselves are shut for this save, so they stay folded.
     *
     * Derived from the config rather than written down, so re-banding a
     * region is a data edit and not a spec edit.
     */
    const OPEN_REGION = 'the-hometown-wilds';
    const ENTRIES =
        2 +
        REGIONS.length +
        DUNGEON_REGISTRY.filter(d => {
            const p = placementFor(d.id);
            return p?.regionId === OPEN_REGION && !p.threadId;
        }).length +
        threadsInRegion(OPEN_REGION).length;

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
     * The raid's entry gate (owner decision 2026-09-21): a flat
     * `BALANCE.raidMinLevel` floor on every member of the party that would
     * walk in. The Summit's Boon — the design that raised the whole team to
     * the fight's level instead — is reverted (#207/#239), so this number is
     * the only thing between a level-10 team and a level-78 boss.
     *
     * The row stays VISIBLE below the floor on purpose: a mode nobody can
     * see is a mode nobody knows to level for.
     */
    describe('the raid asks the whole team for Lv50', () => {
        const REASON = lookup('dungeon_select.raid_lock_level').replace(
            '{{level}}',
            String(BALANCE.raidMinLevel),
        );

        async function renderWithParty(levels: number[]): Promise<HTMLElement> {
            TestBed.overrideProvider(SaveService, { useValue: saveStub(levels) });
            return render();
        }

        it('opens the row when every member is at the floor', async () => {
            const el = await renderWithParty([BALANCE.raidMinLevel, BALANCE.raidMinLevel]);
            const raid = el.querySelector('.raid-row')!;
            expect(raid.getAttribute('aria-disabled')).toBeNull();
            expect(raid.classList.contains('locked')).toBe(false);
            expect(raid.textContent).not.toContain(REASON);
        });

        it('opens it for a team above the floor', async () => {
            const el = await renderWithParty([BALANCE.raidMinLevel + 30, 100]);
            expect(el.querySelector('.raid-row')!.getAttribute('aria-disabled')).toBeNull();
        });

        it('shuts it one level under, and says why in words', async () => {
            const el = await renderWithParty([
                BALANCE.raidMinLevel - 1,
                BALANCE.raidMinLevel - 1,
            ]);
            const raid = el.querySelector('.raid-row')!;
            expect(raid.getAttribute('aria-disabled')).toBe('true');
            // The reason is TEXT, not a dimmed colour (1.4.1) — and it names
            // the number, so "level up" is an actionable next thing.
            expect(raid.querySelector('.lock-reason')!.textContent).toContain(REASON);
            expect(REASON).toContain(String(BALANCE.raidMinLevel));
        });

        /**
         * The whole PARTY enters, so the whole party is asked: a level-100
         * leader does not carry a level-9 partner past the door (they can
         * still carry them through the fight).
         */
        it('shuts it when one partner is under, however strong the leader is', async () => {
            const el = await renderWithParty([100, 9]);
            const raid = el.querySelector('.raid-row')!;
            expect(raid.getAttribute('aria-disabled')).toBe('true');
            expect(raid.querySelector('.lock-reason')!.textContent).toContain(REASON);
        });

        it('keeps the shut row in the list, focusable, and refuses to enter it', async () => {
            const el = await renderWithParty([10, 10]);
            const raid = el.querySelector<HTMLButtonElement>('.raid-row')!;
            // Still a row of the list, so index n stays row n — the reason
            // `aria-disabled` is used rather than the button's `disabled`.
            expect(raid.closest('.dungeon-list')).not.toBeNull();
            expect(raid.disabled).toBe(false);
            expect(raid.getAttribute('tabindex')).not.toBeNull();
            // …and it still names the mode, so the player knows what to
            // level FOR (the row is the only place the raid is advertised).
            expect(raid.textContent).toContain(lookup('dungeon_select.raid_band'));
            raid.click();
            expect(dialogRef.close).not.toHaveBeenCalled();
        });

        /** The pit clamps its entrants, so the level floor is the raid's alone. */
        it('leaves the pit row open to an under-levelled team', async () => {
            const el = await renderWithParty([5, 5]);
            const pit = el.querySelector<HTMLButtonElement>('.pit-row')!;
            expect(pit.getAttribute('aria-disabled')).toBeNull();
            pit.click();
            expect(dialogRef.close).toHaveBeenCalled();
        });

        it('has an en/es/ja string for the reason it shows', () => {
            for (const pack of ['en', 'es', 'ja']) {
                const path = ['public/i18n', 'apps/pmd-online/public/i18n']
                    .map(p => join(process.cwd(), p, `${pack}.json`))
                    .find(existsSync)!;
                const json = JSON.parse(readFileSync(path, 'utf-8')) as {
                    dungeon_select: Record<string, string>;
                };
                const line = json.dungeon_select['raid_lock_level'];
                expect(typeof line, pack).toBe('string');
                expect(line, pack).toContain('{{level}}');
            }
        });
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
            expect(items[1].getAttribute('aria-setsize')).toBe(String(ENTRIES));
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
        const PAGES = Math.ceil(ENTRIES / BALANCE.cursorListWindow);

        it('renders one window of rows, numbered against every entry', async () => {
            const el = await render();
            const items = el.querySelectorAll('.dungeon-list li');
            expect(items).toHaveLength(BALANCE.cursorListWindow);
            expect(items[0].getAttribute('aria-posinset')).toBe('1');
            expect(items[0].getAttribute('aria-setsize')).toBe(String(ENTRIES));
        });

        it('replaces the scrollbar with a page counter over the whole list', async () => {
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

    /**
     * The progression web (doc 21 §2.2 / §2.3 / §4.3). The gate stopped
     * being 104 rows with one actionable: it is regions, each holding a
     * handful of doors and its own lateral routes, and a locked entry says
     * in WORDS why it is locked.
     */
    describe('regions, routes and reasons', () => {
        /**
         * The rows currently ON SCREEN. The list is windowed
         * (`cursorListWindow` rows), so anything below the fold is asserted
         * through `aria-setsize` instead.
         */
        function renderedRows(el: HTMLElement): string[] {
            return Array.from(el.querySelectorAll('.dungeon-list .dungeon-row')).map(
                r => r.textContent!.replace(/\s+/g, ' ').trim(),
            );
        }

        it('opens with a region header, not with dungeon 1', async () => {
            const el = await render();
            const items = el.querySelectorAll('.dungeon-list li');
            // Pit, raid, then the first region — the dungeons live under it.
            expect(items[2].querySelector('.region-row')).not.toBeNull();
            expect(items[3].querySelector('.dungeon-row')!.textContent).toContain(
                DUNGEON_REGISTRY[0].displayName,
            );
        });

        it('names the region from i18n and says how much of it is open', async () => {
            const el = await render();
            const header = el.querySelector('.region-row')!;
            expect(header.textContent).toContain(
                lookup('dungeon_select.region.the-hometown-wilds.name'),
            );
            expect(header.textContent).toContain(lookup('dungeon_select.region_band'));
        });

        /**
         * Doc 21 §4.3: a group header is a real control, and its state is
         * announced rather than drawn — `aria-expanded` on a button, not a
         * rotated glyph and nothing else.
         */
        it('exposes its fold state to a screen reader', async () => {
            const el = await render();
            const header = el.querySelector('.region-row')!;
            expect(header.getAttribute('aria-expanded')).toBe('true');
            expect(header.tagName).toBe('BUTTON');
            // Keyboard and pad reach it like any other row of the list.
            expect(header.getAttribute('tabindex')).not.toBeNull();
        });

        it('folds a region away and puts every other region within reach', async () => {
            const fixture = TestBed.createComponent(DungeonSelectDialogComponent);
            fixture.detectChanges();
            await fixture.whenStable();
            fixture.detectChanges();
            const el = fixture.nativeElement as HTMLElement;

            const dungeonsBefore = el.querySelectorAll(GATE_ROW).length;
            expect(dungeonsBefore).toBeGreaterThan(0);

            el.querySelector<HTMLButtonElement>('.region-row')!.click();
            fixture.detectChanges();

            const collapsed = el.querySelector<HTMLButtonElement>('.region-row')!;
            expect(collapsed.getAttribute('aria-expanded')).toBe('false');
            // The window renders a fixed number of rows, so what folding
            // changes is WHICH rows: no dungeon of the folded region is on
            // screen, and the regions behind it have come up the list.
            expect(el.querySelectorAll(GATE_ROW)).toHaveLength(0);
            expect(el.querySelectorAll('.dungeon-list .region-row').length).toBeGreaterThan(1);
        });

        it('shows the lateral route as its own row, named and stated', async () => {
            const fixture = TestBed.createComponent(DungeonSelectDialogComponent);
            fixture.detectChanges();
            await fixture.whenStable();
            fixture.detectChanges();
            const el = fixture.nativeElement as HTMLElement;

            const route = threadsInRegion(OPEN_REGION)[0];
            const label = lookup(`${route.keyBase}.name`);
            expect(Number(el.querySelector('.dungeon-list li')!.getAttribute('aria-setsize')))
                .toBe(ENTRIES);

            // The route header sits after the region's spine dungeons, so on
            // the default six-row window it starts below the fold. Page down
            // with the rail's own control until it is on screen — which is
            // also the claim: a lateral route is reachable by the same
            // keyboard/pad walk as everything else, not buried in a submenu.
            const nextPage = Array.from(el.querySelectorAll<HTMLButtonElement>('.chev')).at(-1)!;
            let listed = renderedRows(el).some(text => text.includes(label));
            for (let page = 0; page < Math.ceil(ENTRIES / BALANCE.cursorListWindow); page++) {
                if (listed) break;
                nextPage.click();
                fixture.detectChanges();
                listed = renderedRows(el).some(text => text.includes(label));
            }
            expect(listed).toBe(true);
            const routeRow = Array.from(el.querySelectorAll('.route-row')).find(r =>
                r.textContent!.includes(label),
            )!;
            expect(routeRow).toBeDefined();
            expect(routeRow.textContent).toContain(lookup(`${route.keyBase}.blurb`));
            // Shut, and it says so in a word rather than by being dim (1.4.1).
            expect(routeRow.textContent).toContain(lookup('dungeon_select.route_band_shut'));
            expect(routeRow.getAttribute('aria-expanded')).toBe('false');
        });

        /**
         * The whole point of §4.3's "locked regions expose their state as
         * text": a shut door that only greys out tells a stuck player
         * nothing, and doc 21 §1's consequence 7 is that being stuck is the
         * failure mode the web exists to fix.
         */
        it('says WHY a locked dungeon is locked, in words', async () => {
            const el = await render();
            const locked = el.querySelector('.dungeon-row.locked')!;
            expect(locked.textContent).toContain('Locked');
            const reason = locked.querySelector('.lock-reason')!;
            expect(reason.textContent!.trim().length).toBeGreaterThan(0);
            expect(reason.textContent).toContain(
                lookup('dungeon_select.lock.cleared').replace(
                    '{{dungeon}}',
                    DUNGEON_REGISTRY[0].displayName,
                ),
            );
        });

        it('has an en.json string for every region and route it can name', () => {
            for (const region of REGIONS) {
                expect(lookup(`${region.keyBase}.name`).length).toBeGreaterThan(0);
                expect(lookup(`${region.keyBase}.rumour`).length).toBeGreaterThan(0);
            }
            for (const region of REGIONS) {
                for (const route of threadsInRegion(region.id)) {
                    expect(lookup(`${route.keyBase}.name`).length).toBeGreaterThan(0);
                    expect(lookup(`${route.keyBase}.blurb`).length).toBeGreaterThan(0);
                }
            }
            for (const key of [
                'region_band',
                'region_band_shut',
                'route_band',
                'route_band_shut',
                'group_open',
                'tier_range',
                'lock.cleared',
                'lock.cleared_times',
                'lock.region',
                'lock.rank',
                'lock.token',
                'lock.key',
                'lock.beat',
                'lock.choice',
                'lock.unknown',
                'lock.or_other',
            ]) {
                expect(lookup(`dungeon_select.${key}`).length).toBeGreaterThan(0);
            }
        });
    });
});
