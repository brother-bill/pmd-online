import { TestBed } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { EN_PACK } from '../../../../../testing/en-pack';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { SAVE_SCHEMA_VERSION } from '@singularity/pmd-contracts';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import type { SaveConflict } from '../../../../core/services/sync/sync.service';
import { GAME_CLOCK, type GameClock } from '../../../../core/services/clock/game-clock';
import { SaveConflictDialogComponent, formatLastPlayed } from './save-conflict-dialog.component';

/**
 * The prompt has one job, and it is not "ask a question": it is to let a
 * player tell the two saves APART. "Keep this device's save" on a stale
 * device destroys the good save deliberately, so these assertions are about
 * the facts a player needs on screen to answer correctly.
 */

function blob(overrides: {
    teamName?: string;
    money?: number;
    bankMoney?: number;
    rankPoints?: number;
    party?: number;
    benched?: number;
    cleared?: string[];
    savedAt?: string;
    updatedAt?: string;
}): PmdSaveBlob {
    const roster = [
        ...Array.from({ length: overrides.party ?? 0 }, (_unused, slot) => ({ partySlot: slot })),
        ...Array.from({ length: overrides.benched ?? 0 }, () => ({ partySlot: -1 })),
    ].map((entry, index) => ({
        id: `mon-${index}`,
        species: 'Charmander',
        dexNo: 4,
        level: 10,
        xp: 0,
        moves: ['Ember'],
        partySlot: entry.partySlot,
        isBossRecruit: false,
        recruitedAt: '2026-09-01T00:00:00.000Z',
    }));

    return {
        profile: {
            id: 'profile',
            teamName: overrides.teamName ?? 'Team Test',
            money: overrides.money ?? 0,
            bankMoney: overrides.bankMoney,
            rankPoints: overrides.rankPoints ?? 0,
            storyFlags: {},
            updatedAt: overrides.updatedAt ?? '2026-09-19T10:00:00.000Z',
        },
        roster,
        bag: [],
        storage: [],
        progress: {
            id: 'main',
            highestUnlockedIndex: 1,
            clearedIds: overrides.cleared ?? [],
            updatedAt: overrides.updatedAt ?? '2026-09-19T10:00:00.000Z',
        },
        missions: [],
        savedAt: overrides.savedAt ?? '2026-09-19T10:00:00.000Z',
        schemaVersion: SAVE_SCHEMA_VERSION,
    } as PmdSaveBlob;
}

/** A conflict as `SyncService` raises it: the device save put aside, dated by its profile unless a spec says otherwise. */
async function render(
    input: Pick<SaveConflict, 'server' | 'local'> & Partial<SaveConflict>,
    /** Server minus device, ms (`GameClock.deviceOffsetMs`); null: the server has not answered. */
    deviceOffsetMs: number | null = null,
) {
    const clock: Partial<GameClock> = { deviceOffsetMs: () => deviceOffsetMs, ensureSynced: () => Promise.resolve(true) };
    const conflict: SaveConflict = { deviceKept: true, localPlayedAt: input.local.profile.updatedAt, ...input };
    const close = vi.fn();
    await TestBed.configureTestingModule({
        imports: [SaveConflictDialogComponent, TranslateModule.forRoot()],
        providers: [
            // As SaveConflictHostService opens it: disableClose, so no X.
            { provide: DialogRef, useValue: { close, config: { disableClose: true } } },
            { provide: DIALOG_DATA, useValue: conflict },
            { provide: GAME_CLOCK, useValue: clock },
        ],
    }).compileComponents();
    // The real English pack: the dialog's words are the ones that ship.
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', EN_PACK as Record<string, string>);
    translate.use('en');
    const fixture = TestBed.createComponent(SaveConflictDialogComponent);
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement, close };
}

describe('SaveConflictDialogComponent', () => {
    afterEach(() => TestBed.resetTestingModule());

    describe('a parked run on the device (Discord report 2026-12-09: Rest and leave, then the prompt)', () => {
        const saves = { server: blob({ teamName: 'Team Desktop' }), local: blob({ teamName: 'Team Phone' }) };
        const lines = (el: HTMLElement) =>
            [...el.querySelectorAll('.suspended-runs li')].map(li => li.textContent?.replace(/\s+/g, ' ').trim());

        it('says it stays whichever save is chosen, with its dungeon, floor and bag', async () => {
            const { el } = await render({
                ...saves,
                suspendedRuns: [{ dungeonId: 'sky-tower', floor: 12, items: 9, keptOnCloudChoice: true }],
            });
            expect(lines(el)).toEqual([
                'Your expedition in Sky Tower (B12F, items in its bag: 9) stays on this device whichever save you choose, and you can rejoin it from town.',
            ]);
        });

        it('says plainly when "Use the cloud save" ends it and loses its items', async () => {
            const { el } = await render({
                ...saves,
                suspendedRuns: [
                    { dungeonId: 'the-pit', floor: 30, items: 4, keptOnCloudChoice: false },
                    { dungeonId: 'not-a-dungeon', floor: 2, items: 0, keptOnCloudChoice: false },
                ],
            });
            expect(lines(el)).toEqual([
                "This device's save has an expedition in the Pit of 104 Trials (B30F, items in its bag: 4). Using the cloud save ends it, and those items are lost. Keeping this device's save keeps it.",
                "This device's save has an expedition in a dungeon (B2F, items in its bag: 0). Using the cloud save ends it, and those items are lost. Keeping this device's save keeps it.",
            ]);
        });

        it('says when the cloud save shows the run already ended on another device (job 9023)', async () => {
            const { el } = await render({
                ...saves,
                suspendedRuns: [{ dungeonId: 'sky-tower', floor: 12, items: 9, keptOnCloudChoice: false, endedElsewhere: true }],
            });
            expect(lines(el)).toEqual([
                "This device's save has an expedition in Sky Tower (B12F) that has already ended on another device, as your cloud save shows. Using the cloud save ends it here too. Keeping this device's save keeps it.",
            ]);
        });

        it.each([
            ['magma-cavern', 'Magma Cavern'],
            ['weekly-raid', 'the weekly raid'],
        ])('names a run that sent an SOS in one sentence, also when only the cloud save is offered (%s)', async (dungeonId, place) => {
            const suspendedRuns = [{ dungeonId, floor: 7, items: 9, keptOnCloudChoice: false, sos: true as const }];
            const line = `If you use the cloud save, your SOS expedition in ${place} and its bag will be gone.`;
            const { el } = await render({ ...saves, suspendedRuns });
            expect(lines(el)).toEqual([line]);
            expect(el.querySelectorAll('.choices button'), 'it never takes a choice away').toHaveLength(2);
            TestBed.resetTestingModule();

            const fresh = await render({ ...saves, suspendedRuns, freshOverProgress: true });
            expect(lines(fresh.el)).toEqual([line]);
        });

        it('says nothing more with no parked run', async () => {
            const { el } = await render(saves);
            expect(el.querySelector('.suspended-runs')).toBeNull();
        });
    });

    it.each([false, true])('titles itself in the frame’s header, so a phone’s header band does not hide it (new game here: %s)', async freshOverProgress => {
        const { el } = await render({ server: blob({ teamName: 'Team Desktop' }), local: blob({ teamName: 'Team Phone' }), freshOverProgress });
        expect([...el.querySelectorAll('h2')].map(h => h.textContent?.trim())).toEqual(['Which save do you want?']);
        expect(el.querySelector('.frame-head h2.title')).not.toBeNull();
    });

    it('shows what is in each save, not just that they differ', async () => {
        const { el } = await render({
            server: blob({
                teamName: 'Team Desktop',
                money: 4200,
                bankMoney: 9000,
                rankPoints: 350,
                party: 2,
                benched: 6,
                cleared: ['tiny-woods', 'thunderwave-cave', 'mt-steel'],
            }),
            local: blob({ teamName: 'Team Phone', money: 30, party: 1, cleared: [] }),
        });
        const text = el.textContent ?? '';

        expect(text).toContain('Team Desktop');
        expect(text).toContain('2 in the party, 8 recruited');
        expect(text).toContain('4200 on hand, 9000 banked');
        expect(text).toContain('350');
        expect(text).toContain('3 dungeons cleared');

        expect(text).toContain('Team Phone');
        expect(text).toContain('1 in the party, 1 recruited');
        expect(text).toContain('0 dungeons cleared');
    });

    it("says a device clock that is off, why the times may not match it, and how to fix it (owner 2026-12-06)", async () => {
        const saves = { server: blob({ teamName: 'Team Desktop' }), local: blob({ teamName: 'Team Phone' }) };
        const right = await render(saves, 30_000);
        expect(right.el.querySelector('.device-clock-notice')).toBeNull();
        TestBed.resetTestingModule();

        const { el } = await render(saves, 47 * 60_000);
        const note = el.querySelector('.device-clock-notice[role="note"]');
        const text = note?.textContent?.replace(/\s+/g, ' ') ?? '';
        expect(text).toContain("Your device's clock is 47 min behind.");
        expect(text).toContain("The times above are on the game's clock");
        expect(text).toContain('setting the time automatically');
        // Under the comparison it explains, above the two answers.
        expect(note?.closest('table')).toBeNull();
        expect(el.querySelector('table')!.compareDocumentPosition(note!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(note!.compareDocumentPosition(el.querySelector('.choices')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('dates the local save by when it was PLAYED, not when the blob was built', async () => {
        // `savedAt` is stamped by buildSaveBlob() as the snapshot is
        // assembled, so it always reads "just now" — dating the card by it
        // would tell every player their stale device is the fresh one.
        const playedAt = '2026-09-12T08:30:00.000Z';
        const { el } = await render({
            server: blob({ teamName: 'Team Desktop', savedAt: '2026-09-20T10:00:00.000Z' }),
            local: blob({
                teamName: 'Team Phone',
                updatedAt: playedAt,
                savedAt: '2026-09-21T19:00:00.000Z',
            }),
        });
        const text = el.textContent ?? '';

        expect(text).toContain(formatLastPlayed(playedAt));
        expect(text).not.toContain(formatLastPlayed('2026-09-21T19:00:00.000Z'));
        expect(text).toContain(formatLastPlayed('2026-09-20T10:00:00.000Z'));
    });

    it('lays each fact out on one row, cloud then device, under named columns', async () => {
        // Owner, 2026-11-06, on an iPhone: two cards one above the other
        // meant scrolling between the two copies of a fact to compare them.
        const { el } = await render({
            server: blob({ teamName: 'Team Desktop', rankPoints: 350, cleared: ['a', 'b', 'c'] }),
            local: blob({ teamName: 'Team Phone', rankPoints: 0, cleared: [] }),
        });
        const columns = [...el.querySelectorAll('thead th[scope="col"]')].map(th => th.textContent?.trim());
        expect(columns).toEqual(['Cloud save', 'This device']);

        const row = (label: string) =>
            [...el.querySelectorAll('tbody tr')]
                .find(tr => tr.querySelector('th[scope="row"]')?.textContent?.trim() === label)
                ?.querySelectorAll('td');
        expect([...row('Team')!].map(td => td.textContent?.trim())).toEqual(['Team Desktop', 'Team Phone']);
        expect([...row('Progress')!].map(td => td.textContent?.trim())).toEqual([
            '3 dungeons cleared',
            '0 dungeons cleared',
        ]);
        // The rank by name, the points beside it.
        expect(row('Rank')![0].textContent).toMatch(/^\s*\w+, 350 points\s*$/);

        // The answers come in the columns' order, so each sits under its own.
        const answers = [...el.querySelectorAll('.choices button')].map(b => b.textContent ?? '');
        expect(answers[0]).toMatch(/cloud save/i);
        expect(answers[1]).toMatch(/this device/i);
    });

    it('closes with the save the player picked', async () => {
        const { el, close } = await render({
            server: blob({ teamName: 'Team Desktop' }),
            local: blob({ teamName: 'Team Phone' }),
        });
        const buttons = [...el.querySelectorAll('button')];

        buttons.find(b => /cloud save/i.test(b.textContent ?? ''))?.click();
        expect(close).toHaveBeenCalledWith('server');

        buttons.find(b => /this device/i.test(b.textContent ?? ''))?.click();
        expect(close).toHaveBeenCalledWith('local');
    });

    it('offers no way out but a choice — both answers, and nothing else', async () => {
        const { el } = await render({
            server: blob({ teamName: 'Team Desktop' }),
            local: blob({ teamName: 'Team Phone' }),
        });

        // A "later"/"close" escape here is a session that silently cannot
        // push (SyncService.pushSnapshot), which is worse than the question.
        expect([...el.querySelectorAll('button')]).toHaveLength(2);
    });

    describe('says only what is true about the save not chosen (Discord report, 2026-12-04)', () => {
        const pack = EN_PACK as unknown as { save_recovery: { conflict: Record<string, string> } };
        const lines = pack.save_recovery.conflict;

        it('never promises a backup "you can ask about" for the device save', async () => {
            const { el } = await render({ server: blob({}), local: blob({}) });
            const text = el.textContent ?? '';

            expect(lines['body']).not.toMatch(/backup|kept/i);
            expect(text).toContain(lines['body']);
        });

        it('says this device puts its own save aside, and where to get it back, when it did', async () => {
            const { el } = await render({ server: blob({}), local: blob({}), deviceKept: true });
            const text = el.textContent ?? '';

            expect(text).toContain(lines['kept_device']);
            expect(lines['kept_device']).toContain('Download set-aside save');
            expect(text).not.toContain(lines['not_kept_device']);
            // The fork's side: the cloud copy is in the server's history, which the Guild reads.
            expect(text).toContain(lines['kept_cloud']);
        });

        it('says first when the device save holds progress the cloud never received (Discord, owner 2026-12-09)', async () => {
            const { el } = await render({ server: blob({}), local: blob({}), unsentOnDevice: true });
            const items = [...el.querySelectorAll('.outcomes li')].map(li => li.textContent?.trim());

            expect(lines['unsent_device']).toContain('never reached the cloud save');
            expect(items[0]).toBe(lines['unsent_device']);
            expect(items).toContain(lines['kept_device']);
        });

        it('says nothing of unsent progress when the device has none', async () => {
            const { el } = await render({ server: blob({}), local: blob({}) });
            expect(el.textContent ?? '').not.toContain(lines['unsent_device']);
        });

        it('says the device save is lost by "Use the cloud save" when it could not be put aside', async () => {
            const { el } = await render({ server: blob({}), local: blob({}), deviceKept: false });
            const text = el.textContent ?? '';

            expect(text).toContain(lines['not_kept_device']);
            expect(text).not.toContain(lines['kept_device']);
        });
    });

    describe("api-time refused a new game over a save with progress (409 save.freshOverProgress)", () => {
        const pack = EN_PACK as unknown as { save_recovery: { conflict: Record<string, string> & { fresh: Record<string, string> } } };
        const lines = pack.save_recovery.conflict;
        const conflict = {
            server: blob({ teamName: 'Team Mature', party: 2, benched: 31, cleared: ['tiny-woods'] }),
            local: blob({ teamName: 'Team Fresh', party: 2 }),
            freshOverProgress: true,
        };

        it('offers the cloud save only: keeping the new game would be refused again', async () => {
            const { el, close } = await render({ ...conflict, deviceKept: true });
            const buttons = [...el.querySelectorAll('button')];

            expect(buttons).toHaveLength(1);
            expect(buttons[0].textContent).toContain(lines['use_cloud']);
            expect(el.textContent).not.toContain(lines['keep_device']);
            buttons[0].click();
            expect(close).toHaveBeenCalledWith('server');
        });

        it('says why, where the new game went, and how to start over on purpose', async () => {
            const { el } = await render({ ...conflict, deviceKept: true });
            const text = el.textContent ?? '';

            // Still both saves side by side, so the player sees what they keep.
            expect(text).toContain('Team Mature');
            expect(text).toContain('Team Fresh');
            expect(text).toContain(lines.fresh['body']);
            expect(text).not.toContain(lines['body']);
            expect(text).toContain(lines.fresh['kept_device']);
            expect(lines.fresh['kept_device']).toContain('Download set-aside save');
            expect(text).toContain(lines.fresh['start_over']);
            expect(lines.fresh['start_over']).toContain('Reset this save');
            // No fork happens, so nothing is promised about the server's history.
            expect(text).not.toContain(lines['kept_cloud']);
        });

        it('says the new game is replaced when it could not be put aside', async () => {
            const { el } = await render({ ...conflict, deviceKept: false });
            const text = el.textContent ?? '';

            expect(text).toContain(lines.fresh['not_kept_device']);
            expect(text).not.toContain(lines.fresh['kept_device']);
        });
    });

    it('dates the device save on the server clock when SyncService corrected it (a 47-minute-slow device)', async () => {
        // The profile was stamped by the device's own clock, 47 minutes slow;
        // `localPlayedAt` is that stamp on the server's clock, as the cloud
        // column is. Dated by the raw stamp, the device save would look 47
        // minutes older than the one it is being weighed against.
        const deviceStamp = '2026-12-03T20:13:00.000Z';
        const onServerClock = '2026-12-03T21:00:00.000Z';
        const { el } = await render({
            server: blob({ savedAt: '2026-12-03T20:30:00.000Z' }),
            local: blob({ updatedAt: deviceStamp }),
            localPlayedAt: onServerClock,
        });
        const text = el.textContent ?? '';

        expect(text).toContain(formatLastPlayed(onServerClock));
        expect(text).not.toContain(formatLastPlayed(deviceStamp));
    });
});
