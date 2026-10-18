import { TestBed } from '@angular/core/testing';
import type { DialogRef } from '@angular/cdk/dialog';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { PartySessionService } from '../../../../core/services/party/party-session.service';
import { ProgressService } from '../../../../core/services/progress/progress.service';
import { ProgressionService } from '../../../../core/services/progression/progression.service';
import { RaidScheduleService } from '../../../../core/services/raid/raid-schedule.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { StoryQuestService } from '../../../../core/services/story/story-quest.service';
import { BALANCE } from '../../../config/balance.config';
import type { DungeonDef } from '../../../config/dungeon-registry';
import { DUNGEON_REGISTRY, dungeonLevel } from '../../../config/dungeon-registry';
import { PIT_ID } from '../../../config/pit-config';
import { RAID_DUNGEON_LEVEL, RAID_ID, raidBossLevel } from '../../../config/raid-config';
import { placementFor } from '../../../config/regions.config';
import type { DungeonSelectDialogData } from './dungeon-select-dialog.component';
import { DungeonSelectDialogComponent } from './dungeon-select-dialog.component';
import { bossMatchup, isUnderLevel, teamTopLevel } from './dungeon-entry-info';
import { enInstant, enText } from '../../../../../testing/en-pack';

/**
 * Entering a dungeon is two steps, on every input (player feedback relayed
 * 2026-09-24: "you can't check the level, and you can misclick and
 * accidentally send your team into a level that's too strong").
 *
 * Selecting opens the entry's info pane; Enter is a second, separate press.
 * Under the recommended level the pane says so, both buttons are described
 * by the warning, and focus opens on Cancel. And the press that OPENED the
 * pane cannot be the one that confirms it: the pane holds the dialog
 * bridge to the Reviver Seed prompt's rule (`ConfirmGrace`).
 *
 * Through the REAL `DialogService` and the real CDK dialog, because the pad
 * path is the bridge's and a stub of it would be testing the stub. Pad
 * actions are the bridge's own names; emitting them is what
 * `LibGamepadService`'s poll does, auto-repeat included — a held button
 * re-emits "down", which is exactly the press being refused.
 */

const transStub = { instant: (key: string, params?: Record<string, unknown>) => enInstant(key, params) };

const CONFIRM = 'pmdDialogConfirm';
const CANCEL = 'pmdDialogCancel';
const GRACE = BALANCE.confirmGraceMs;
const OPENED = 80_000;
const TINY_WOODS = DUNGEON_REGISTRY[0];
/**
 * Only a dungeon recommended for `BALANCE.firstClearCapMinRecommendedLevel`
 * (70) or higher caps a first clear (owner, 2026-10-06). The gate's list is
 * windowed, so each dungeon here is one its region's scoped gate (as the
 * world map opens it) shows on the first page: the first of the Sunless Span
 * (Chasm Cave, Lv 72), which caps, and the one just under the threshold
 * (Murky Cave, Lv 69), which does not. The exact-70 boundary is pinned in
 * `progression/first-clear-cap.spec.ts`.
 */
const CAP_MIN = BALANCE.firstClearCapMinRecommendedLevel;
const CAPPING = DUNGEON_REGISTRY.find(def => placementFor(def.id)?.regionId === 'the-sunless-span')!;
const CAPPING_ROW = new RegExp(CAPPING.displayName, 'i');
const CAPPING_SCOPE = { regionId: placementFor(CAPPING.id)!.regionId };
const JUST_UNDER = DUNGEON_REGISTRY.find(def => dungeonLevel(def.index) === CAP_MIN - 1)!;
const JUST_UNDER_ROW = new RegExp(JUST_UNDER.displayName, 'i');
const JUST_UNDER_SCOPE = { regionId: placementFor(JUST_UNDER.id)!.regionId };
const UNLOCKED = new Set([TINY_WOODS.id, CAPPING.id, JUST_UNDER.id]);

describe('the dungeon gate: info first, then an explicit confirm', () => {
    const buttons = new Subject<{ action: string; type: 'down' | 'up' }>();
    let service: DialogService;
    let now = OPENED;
    let partyLevel = 20;
    let cleared = true;
    /** The tutorial rescue is recorded (finished or skipped) on this save. */
    let rescued = true;
    /** Connected teammates; any at all makes this an online expedition. */
    let peers: { peerId: string; species: string; level: number; name: string }[] = [];
    let acceptStory: ReturnType<typeof vi.fn>;
    /** The saved bag rows the info pane counts. */
    let bag: { itemId: string; qty: number; stickyQty?: number }[] = [];

    beforeEach(() => {
        now = OPENED;
        bag = [{ itemId: 'oran_berry', qty: 3 }];
        partyLevel = 20;
        cleared = true;
        rescued = true;
        peers = [];
        acceptStory = vi.fn().mockResolvedValue('accepted');
        vi.spyOn(Date, 'now').mockImplementation(() => now);
        const week = {
            weekKey: '2026-W39',
            raid: { boss: 'Kyogre', dexNo: 382, sourceDungeonId: TINY_WOODS.id },
            source: 'local' as const,
        };
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: LibGamepadService,
                    useValue: {
                        registerAction: () => undefined,
                        unregisterAction: () => undefined,
                        buttonEvents: () => buttons.asObservable(),
                    },
                },
                { provide: LibSoundFxService, useValue: { play: () => undefined } },
                { provide: TranslationService, useValue: transStub },
                {
                    provide: ProgressService,
                    useValue: {
                        isUnlocked: (id: string) => UNLOCKED.has(id),
                        isRegionArrived: (id: string) => id === 'the-hometown-wilds',
                        isCleared: () => cleared,
                    },
                },
                {
                    provide: ProgressionService,
                    useValue: {
                        refresh: async () => undefined,
                        whyDungeonLocked: () => ({ kind: 'rank' as const, tier: 2 }),
                        whyRegionLocked: () => ({ kind: 'rank' as const, tier: 2 }),
                        whyThreadLocked: () => ({ kind: 'rank' as const, tier: 2 }),
                    },
                },
                {
                    provide: SaveService,
                    useValue: {
                        getProfile: async () => ({
                            rankPoints: 0,
                            storyFlags: {},
                            story: { v: 3, beats: rescued ? { 'spine.act1.tutorial': true } : {} },
                        }),
                        getParty: async () => [
                            { id: 'a', species: 'Piplup', level: partyLevel, partySlot: 0, moves: ['Bubble'] },
                            { id: 'b', species: 'Turtwig', level: 2, partySlot: 1, moves: ['Tackle'] },
                        ],
                        getBag: async () => bag,
                        getBagCap: async () => 24,
                        getMissions: async () => [],
                        hasClaimedRaid: async () => false,
                    },
                },
                {
                    provide: StoryQuestService,
                    useValue: {
                        accept: acceptStory,
                        notice: () => 'Quest accepted',
                    },
                },
                {
                    provide: RaidScheduleService,
                    useValue: { current: () => week, localWeek: () => week, resolve: async () => week },
                },
                {
                    provide: PartySessionService,
                    useValue: { isActive: () => peers.length > 0, peers: () => peers },
                },
            ],
        });
        service = TestBed.inject(DialogService);
    });

    afterEach(() => {
        service.closeAll();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        TestBed.resetTestingModule();
        vi.restoreAllMocks();
    });

    async function settle(): Promise<void> {
        for (let i = 0; i < 3; i++) {
            TestBed.tick();
            await new Promise(resolve => setTimeout(resolve, 0));
        }
        TestBed.tick();
    }

    interface Opened {
        ref: DialogRef<unknown, DungeonSelectDialogComponent>;
        closed: ReturnType<typeof vi.fn>;
    }

    async function open(data: DungeonSelectDialogData = {}): Promise<Opened> {
        const ref = service.open<DungeonSelectDialogComponent, DungeonSelectDialogData>(
            DungeonSelectDialogComponent,
            { data },
        );
        const closed = vi.fn();
        ref.closed.subscribe(closed);
        await settle();
        return { ref, closed };
    }

    const pane = () => document.querySelector<HTMLElement>('app-dungeon-select-dialog')!;
    const info = () => pane().querySelector<HTMLElement>('.entry-info');
    const warning = () => pane().querySelector<HTMLElement>('.under-level');
    const actionButtons = () =>
        [...pane().querySelectorAll<HTMLButtonElement>('.entry-confirm .confirm-actions button')];
    const cancelButton = () => actionButtons()[0];
    const enterButton = () => actionButtons()[1];

    function row(pattern: RegExp): HTMLButtonElement {
        const found = [...pane().querySelectorAll<HTMLButtonElement>('.dungeon-list button')].find(b =>
            pattern.test(b.textContent ?? ''),
        );
        if (!found) throw new Error(`no row matching ${pattern}`);
        return found;
    }

    function factValue(label: string): string | undefined {
        const facts = [...pane().querySelectorAll('.fact')];
        const fact = facts.find(f => f.querySelector('dt')?.textContent?.trim() === enText(label));
        return fact?.querySelector('dd')?.textContent?.trim();
    }

    function pad(action: string, type: 'down' | 'up'): void {
        buttons.next({ action, type });
    }

    function key(type: 'keydown' | 'keyup', k: string, repeat = false): KeyboardEvent {
        const event = new KeyboardEvent(type, {
            key: k,
            repeat,
            bubbles: true,
            cancelable: true,
            keyCode: k === 'Escape' ? 27 : k === 'Enter' ? 13 : 0,
        } as KeyboardEventInit);
        (document.activeElement ?? document.body).dispatchEvent(event);
        return event;
    }

    describe('touch and pointer', () => {
        it('selecting a dungeon opens its info — nothing is entered on that press', async () => {
            const { closed } = await open();
            row(/tiny woods/i).click();
            await settle();

            expect(closed).not.toHaveBeenCalled();
            expect(info()).not.toBeNull();
            expect(info()!.querySelector('h2')!.textContent).toContain(TINY_WOODS.displayName);
            const dl = dungeonLevel(TINY_WOODS.index);
            expect(factValue('dungeon_select.info.label.recommended')).toBe(
                enInstant('dungeon_select.info.value.recommended', { level: dl }),
            );
            expect(factValue('dungeon_select.info.label.floors')).toBe(
                enInstant('dungeon_select.info.value.floors', { floors: TINY_WOODS.floors }),
            );
            // The team's own levels, beside the dungeon's.
            expect(info()!.textContent).toContain('Piplup');
            expect(info()!.textContent).toContain(enInstant('dungeon_select.info.member_level', { level: 20 }));

            enterButton().click();
            expect(closed).toHaveBeenCalledWith(TINY_WOODS);
        });

        it('Cancel goes back to the list, on the row that was chosen', async () => {
            const { closed } = await open();
            row(/tiny woods/i).click();
            await settle();
            cancelButton().click();
            await settle();
            expect(closed).not.toHaveBeenCalled();
            expect(info()).toBeNull();
            expect(document.activeElement).toBe(row(/tiny woods/i));
        });

        it('the Pit and the Raid rows open their panes too, rather than entering', async () => {
            const { closed } = await open();
            row(/pit of/i).click();
            await settle();
            expect(closed).not.toHaveBeenCalled();
            expect(info()!.textContent).toContain(
                enInstant('dungeon_select.info.pit_rule.copies', { level: 5 }),
            );
            enterButton().click();
            expect((closed.mock.calls[0][0] as DungeonDef).id).toBe(PIT_ID);
        });

        it('counts the bag in slots, not saved rows', async () => {
            // Two rows, five slots: 120 Oran Berries stack 99 + 21, and three
            // Power Bands are three, since a held item never stacks.
            bag = [
                { itemId: 'oran_berry', qty: 120 },
                { itemId: 'power_band', qty: 3 },
            ];
            await open();
            row(/tiny woods/i).click();
            await settle();
            expect(info()!.textContent).toContain(
                enInstant('dungeon_select.info.bag_summary', { used: 5, cap: 24, items: 123 }),
            );
        });

        it('keeps the boss — and its types — a silhouette until the first clear', async () => {
            cleared = false;
            await open();
            row(/tiny woods/i).click();
            await settle();
            expect(factValue('dungeon_select.info.label.boss')).toContain('???');
            expect(factValue('dungeon_select.info.label.boss_type')).toBeUndefined();
            expect(info()!.textContent).not.toContain(TINY_WOODS.boss.species);
        });
    });

    describe('the first-clear cap (doc 02 §3.1)', () => {
        const rules = () => [...pane().querySelectorAll('.rules li')].map(li => li.textContent?.trim());
        const partyRows = () => [...pane().querySelectorAll('.rows .row')].map(li => li.textContent ?? '');
        const terms = () => enInstant('dungeon_select.info.first_clear.terms', { min: CAP_MIN });
        const cap = dungeonLevel(CAPPING.index);

        it('found a dungeon that caps and one just under the threshold', () => {
            expect(CAP_MIN).toBe(70);
            expect(cap).toBeGreaterThanOrEqual(CAP_MIN);
            expect(cap).toBeLessThan(80);
            expect(dungeonLevel(JUST_UNDER.index)).toBe(CAP_MIN - 1);
        });

        it('before the first clear, states the cap and who it touches, in words', async () => {
            cleared = false;
            partyLevel = 80;
            await open(CAPPING_SCOPE);
            row(CAPPING_ROW).click();
            await settle();

            expect(rules()).toEqual([
                enInstant('dungeon_select.info.first_clear.rule', { level: cap }),
                enInstant('dungeon_select.info.first_clear.affects', {
                    level: cap,
                    names: enInstant('dungeon_select.info.first_clear.member', {
                        species: 'Piplup',
                        level: 80,
                    }),
                }),
                terms(),
            ]);
            expect(rules()[0]).toBe(`First clear: party capped to Lv ${cap}`);
            expect(rules()[2]).toContain(`Only dungeons recommended for Lv ${CAP_MIN}+ cap a first clear.`);
            // The party list says it per member: Piplup capped, Turtwig (Lv 2) not
            const [piplup, turtwig] = partyRows();
            expect(piplup).toContain(
                enInstant('dungeon_select.info.member_level_capped', { level: 80, cap }),
            );
            expect(turtwig).toContain(enInstant('dungeon_select.info.member_level', { level: 2 }));
            expect(turtwig).not.toContain('capped');
        });

        it('says so when nobody in the party is over the cap', async () => {
            cleared = false;
            partyLevel = 1;
            await open(CAPPING_SCOPE);
            row(CAPPING_ROW).click();
            await settle();

            expect(rules()).toContain(enInstant('dungeon_select.info.first_clear.affects_none'));
        });

        it('once cleared, says nothing about a cap', async () => {
            partyLevel = 80;
            await open(CAPPING_SCOPE);
            row(CAPPING_ROW).click();
            await settle();

            expect(pane().querySelector('.rules')).toBeNull();
            expect(info()!.textContent).not.toContain('capped');
        });

        it('a dungeon recommended below Lv 70 shows no cap line at all, even before the first clear', async () => {
            cleared = false;
            partyLevel = 80;
            for (const [scope, pattern] of [
                [{}, /tiny woods/i],
                [JUST_UNDER_SCOPE, JUST_UNDER_ROW],
            ] as const) {
                const { ref } = await open(scope);
                row(pattern).click();
                await settle();

                expect(pane().querySelector('.rules'), String(pattern)).toBeNull();
                expect(info()!.textContent, String(pattern)).not.toContain('capped');
                const [piplup] = partyRows();
                expect(piplup).toContain(enInstant('dungeon_select.info.member_level', { level: 80 }));
                ref.close();
                await settle();
            }
        });

        /**
         * Online, the run has ONE cap (owner, 2026-10-05; doc 55 §4.7): any
         * entrant's first clear caps every entrant, a teammate who has
         * cleared it too. The viewer's own record is the only one this gate
         * can read before the run starts.
         */
        describe('online, where any member’s first clear caps the party', () => {
            const VETERAN = { peerId: 'peer-vet', species: 'Lucario', level: 90, name: 'Vet' };
            const ROOKIE = { peerId: 'peer-new', species: 'Pichu', level: 1, name: 'New' };
            const selfNote = () => enInstant('dungeon_select.info.first_clear.party_self', { level: cap });
            const anyNote = () => enInstant('dungeon_select.info.first_clear.party_any', { level: cap });

            it('a first clear for you caps every entrant over it, and the note says why', async () => {
                cleared = false;
                partyLevel = 80;
                peers = [VETERAN, ROOKIE];
                await open(CAPPING_SCOPE);
                row(CAPPING_ROW).click();
                await settle();

                const [you, veteran, rookie] = partyRows();
                expect(you).toContain('Piplup');
                expect(you).toContain(enInstant('dungeon_select.info.member_level_capped', { level: 80, cap }));
                expect(veteran).toContain('Lucario');
                expect(veteran).toContain(enInstant('dungeon_select.info.member_level_capped', { level: 90, cap }));
                // Under the cap is untouched, online as solo.
                expect(rookie).toContain(enInstant('dungeon_select.info.member_level', { level: 1 }));
                expect(rookie).not.toContain('capped');
                expect(partyRows().some(text => text.includes(selfNote()))).toBe(true);
                expect(partyRows().some(text => text.includes(anyNote()))).toBe(false);
                // The rules name everyone it touches, teammates included.
                expect(rules()).toContain(
                    enInstant('dungeon_select.info.first_clear.affects', {
                        level: cap,
                        names: [
                            enInstant('dungeon_select.info.first_clear.member', { species: 'Piplup', level: 80 }),
                            enInstant('dungeon_select.info.first_clear.member', { species: 'Lucario', level: 90 }),
                        ].join(', '),
                    }),
                );
            });

            it('once you have cleared it, says a teammate’s first clear may still cap the party', async () => {
                partyLevel = 80;
                peers = [VETERAN];
                await open(CAPPING_SCOPE);
                row(CAPPING_ROW).click();
                await settle();

                // No verdict on any row: this client cannot read the
                // teammate's record until the run starts.
                const [you, veteran] = partyRows();
                expect(you).toContain(enInstant('dungeon_select.info.member_level', { level: 80 }));
                expect(veteran).toContain(enInstant('dungeon_select.info.member_level', { level: 90 }));
                expect(partyRows().some(text => text.includes(anyNote()))).toBe(true);
                expect(partyRows().some(text => text.includes(selfNote()))).toBe(false);
                expect(rules()).toEqual([
                    enInstant('dungeon_select.info.first_clear.rule_party', { level: cap }),
                    enInstant('dungeon_select.info.first_clear.affects_party', {
                        level: cap,
                        names: [
                            enInstant('dungeon_select.info.first_clear.member', { species: 'Piplup', level: 80 }),
                            enInstant('dungeon_select.info.first_clear.member', { species: 'Lucario', level: 90 }),
                        ].join(', '),
                    }),
                    terms(),
                ]);
            });

            it('below Lv 70 no member’s first clear caps anyone, so there is no note and no cap line', async () => {
                cleared = false;
                partyLevel = 80;
                peers = [VETERAN, ROOKIE];
                await open(JUST_UNDER_SCOPE);
                row(JUST_UNDER_ROW).click();
                await settle();

                expect(pane().querySelector('.rules')).toBeNull();
                expect(info()!.textContent).not.toContain('capped');
                expect(info()!.textContent).not.toContain(
                    enText('dungeon_select.info.first_clear.party_self').split('{{')[0],
                );
                expect(info()!.textContent).not.toContain(
                    enText('dungeon_select.info.first_clear.party_any').split('{{')[0],
                );
            });
        });
    });

    describe('the under-level warning', () => {
        it('says it in words, describes both buttons with it, and opens on Cancel', async () => {
            partyLevel = 1;
            const recommended = dungeonLevel(TINY_WOODS.index);
            await open();
            row(/tiny woods/i).click();
            await settle();

            // The HIGHEST level on the team (Turtwig is Lv 2), not the leader's.
            const expected = enInstant('dungeon_select.info.under_level', { team: 2, recommended });
            expect(warning()!.textContent).toContain(expected);
            const id = warning()!.id;
            expect(id).not.toBe('');
            // Announced with the confirm: focus lands on a button the
            // warning describes, and Enter is described by it too.
            expect(document.activeElement).toBe(cancelButton());
            expect(cancelButton().getAttribute('aria-describedby')).toBe(id);
            expect(enterButton().getAttribute('aria-describedby')).toBe(id);
        });

        it('stays out of the way of a team at or over the level, which opens on Enter', async () => {
            await open();
            row(/tiny woods/i).click();
            await settle();
            expect(warning()).toBeNull();
            expect(enterButton().hasAttribute('aria-describedby')).toBe(false);
            expect(document.activeElement).toBe(enterButton());
        });

        it('warns a Lv 20 team off the raid, with the raid’s own words', async () => {
            await open();
            row(/kyogre raid/i).click();
            await settle();
            expect(warning()!.textContent).toContain(
                enInstant('dungeon_select.info.under_level_raid', {
                    team: 20,
                    recommended: RAID_DUNGEON_LEVEL,
                }),
            );
            expect(document.activeElement).toBe(cancelButton());
        });
    });

    describe('the pad: A selects, A again confirms, B backs out', () => {
        it('a held A from the selecting press never enters — a fresh press does', async () => {
            const { closed } = await open();
            row(/tiny woods/i).focus();
            pad(CONFIRM, 'down'); // the bridge clicks the focused row
            await settle();
            expect(info()).not.toBeNull();
            expect(document.activeElement).toBe(enterButton());

            // Still held: LibGamepadService auto-repeats "down".
            now = OPENED + GRACE * 4;
            pad(CONFIRM, 'down');
            pad(CONFIRM, 'down');
            await settle();
            expect(closed).not.toHaveBeenCalled();

            pad(CONFIRM, 'up');
            pad(CONFIRM, 'down');
            expect(closed).toHaveBeenCalledWith(TINY_WOODS);
        });

        it('a fresh A inside the grace window is refused too', async () => {
            const { closed } = await open();
            row(/tiny woods/i).focus();
            pad(CONFIRM, 'down');
            pad(CONFIRM, 'up');
            await settle();
            now = OPENED + GRACE - 1;
            pad(CONFIRM, 'down');
            pad(CONFIRM, 'up');
            expect(closed).not.toHaveBeenCalled();
            now = OPENED + GRACE;
            pad(CONFIRM, 'down');
            expect(closed).toHaveBeenCalledWith(TINY_WOODS);
        });

        it('under-levelled, the first real A lands on Cancel and returns to the list', async () => {
            const { closed } = await open();
            row(/kyogre raid/i).focus();
            pad(CONFIRM, 'down');
            pad(CONFIRM, 'up');
            await settle();
            now = OPENED + GRACE;
            pad(CONFIRM, 'down');
            pad(CONFIRM, 'up');
            await settle();
            expect(closed).not.toHaveBeenCalled();
            expect(info()).toBeNull();
            expect(document.activeElement).toBe(row(/kyogre raid/i));
        });

        it('B steps back to the list rather than closing the gate; B there closes it', async () => {
            const { closed } = await open();
            row(/tiny woods/i).focus();
            pad(CONFIRM, 'down');
            pad(CONFIRM, 'up');
            await settle();
            pad(CANCEL, 'down');
            await settle();
            expect(info()).toBeNull();
            expect(closed).not.toHaveBeenCalled();
            pad(CANCEL, 'down');
            expect(closed).toHaveBeenCalledWith(undefined);
        });
    });

    describe('the keyboard', () => {
        it('an auto-repeated Enter from the selecting press does not confirm', async () => {
            const { closed } = await open();
            row(/tiny woods/i).focus();
            row(/tiny woods/i).click(); // what Enter's keydown does to a button
            await settle();
            now = OPENED + GRACE * 4;
            const repeat = key('keydown', 'Enter', true);
            expect(repeat.defaultPrevented).toBe(true);
            expect(closed).not.toHaveBeenCalled();
        });

        it('Escape steps back to the list and leaves the gate open', async () => {
            const { closed } = await open();
            row(/tiny woods/i).click();
            await settle();
            key('keydown', 'Escape');
            await settle();
            expect(info()).toBeNull();
            expect(closed).not.toHaveBeenCalled();
        });
    });

    it('offers the dungeon story quest before the dungeon has been cleared', async () => {
        cleared = false;
        await open();
        row(/tiny woods/i).click();
        await settle();

        expect(info()!.querySelector('.story-quests')).not.toBeNull();
        const action = pane().querySelector<HTMLButtonElement>('.story-action');
        expect(action).not.toBeNull();
        expect(info()!.querySelector('.story-quests')!.textContent).toContain(
            'A Cry from Tiny Woods',
        );

        action!.click();
        action!.click();
        await settle();
        expect(acceptStory).toHaveBeenCalledOnce();
    });

    it('offers no story quest before the tutorial rescue is finished or skipped', async () => {
        // A save that still owes the plea (with a party, or after a plea that
        // could not be asked) must not be handed the Whismur arc's Tiny Woods
        // rescue in place of the tutorial (owner playtest, 2026-10-17).
        rescued = false;
        cleared = false;
        await open();
        row(/tiny woods/i).click();
        await settle();

        expect(info()).not.toBeNull();
        expect(info()!.querySelector('.story-quests')).toBeNull();
        expect(pane().querySelector('.story-action')).toBeNull();
    });

    describe('opened by the map straight onto the Raid', () => {
        it('states the raid’s level, boss, matchups and rules — from config', async () => {
            await open({ entry: 'raid' });
            expect(info()).not.toBeNull();
            expect(pane().querySelector('.dungeon-list')).toBeNull();
            expect(factValue('dungeon_select.info.label.recommended')).toBe(
                enInstant('dungeon_select.info.value.recommended', { level: RAID_DUNGEON_LEVEL }),
            );
            expect(factValue('dungeon_select.info.label.boss')).toBe(
                enInstant('dungeon_select.info.value.boss_shiny', {
                    species: 'Kyogre',
                    level: raidBossLevel(),
                }),
            );
            expect(factValue('dungeon_select.info.label.boss_type')).toBe('Water');
            expect(factValue('dungeon_select.info.label.weak_to')).toBe('Electric, Grass');
            expect(info()!.textContent).toContain(
                enInstant('dungeon_select.info.raid_rule.enrage', {
                    percent: Math.round(BALANCE.raidBossEnrageAtHpFraction * 100),
                }),
            );
        });

        it('Cancel closes the dialog, with nothing chosen', async () => {
            const { closed } = await open({ entry: 'raid' });
            cancelButton().click();
            expect(closed).toHaveBeenCalledWith(undefined);
        });

        it('Enter closes it with the raid sentinel the hub routes', async () => {
            partyLevel = 70;
            const { closed } = await open({ entry: 'raid' });
            expect(warning()).toBeNull();
            enterButton().click();
            expect((closed.mock.calls[0][0] as DungeonDef).id).toBe(RAID_ID);
        });
    });
});

describe('dungeon-entry-info', () => {
    it('compares the team’s strongest member, and says nothing without a team', () => {
        expect(teamTopLevel([4, 31, 12])).toBe(31);
        expect(teamTopLevel([])).toBeNull();
        expect(isUnderLevel(29, 30)).toBe(true);
        expect(isUnderLevel(30, 30)).toBe(false);
        expect(isUnderLevel(null, 30)).toBe(false);
        expect(isUnderLevel(5, null)).toBe(false);
    });

    it('reads weaknesses off PMD’s own multipliers, strongest first', () => {
        // Fire/Flying: Rock is doubly super-effective. Ground is NOT here —
        // Flying's mainline immunity is PMD's 0.5x, so 1.4 x 0.5 resists.
        expect(bossMatchup('Ho-Oh')).toEqual({
            types: ['Fire', 'Flying'],
            weakTo: ['Rock', 'Electric', 'Water'],
        });
        expect(bossMatchup('Not A Pokemon')).toBeNull();
    });
});
