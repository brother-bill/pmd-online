import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { SAVE_SCHEMA_VERSION } from '@singularity/pmd-contracts';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import type { SaveConflict } from '../../../../core/services/sync/sync.service';
import { SaveConflictDialogComponent } from './save-conflict-dialog.component';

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

async function render(conflict: SaveConflict) {
    const close = vi.fn();
    await TestBed.configureTestingModule({
        imports: [SaveConflictDialogComponent],
        providers: [
            // As SaveConflictHostService opens it: disableClose, so no X.
            { provide: DialogRef, useValue: { close, config: { disableClose: true } } },
            { provide: DIALOG_DATA, useValue: conflict },
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(SaveConflictDialogComponent);
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement, close };
}

describe('SaveConflictDialogComponent', () => {
    afterEach(() => TestBed.resetTestingModule());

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

        expect(text).toContain(new Date(playedAt).toLocaleString());
        expect(text).not.toContain(new Date('2026-09-21T19:00:00.000Z').toLocaleString());
        expect(text).toContain(new Date('2026-09-20T10:00:00.000Z').toLocaleString());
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
});
