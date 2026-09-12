import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { MakeRoomDialogComponent, type MakeRoomData } from './make-room-dialog.component';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { DatabaseService } from '../../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../../core/services/database/database.testing';
import { rankForRp } from '../../../lib/dungeon/progression';

/**
 * The make-room panel, rendered against the REAL en.json — so a dropped
 * `story.grant.*` key fails here as well as in validate:story-keys.
 *
 * What it is guarding is the owner's requirement verbatim (2026-09-12):
 * "the player must get an option to discard or manage items before
 * proceeding to accept the reward if they want to take it." Which means two
 * exits have to exist at all times, and one of them must not depend on
 * space that cannot be made — otherwise an unskippable cutscene sits on a
 * panel with nothing pressable.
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

const transStub = {
    instant: (key: string, params?: Record<string, unknown>) =>
        lookup(key).replace(/\{\{(\w+)\}\}/g, (_m, name: string) =>
            String(params?.[name] ?? `{{${name}}}`),
        ),
};

/** Rank 1: 16 bag stacks, 64 storage — both filled to the brim below. */
const TIER1 = rankForRp(0);

function render(data: MakeRoomData = { itemId: 'reviver_seed', qty: 1, source: 'mission' }) {
    const fake = fakeDatabaseService({
        profile: [{ id: 'main', rankPoints: 0, money: 0, storyFlags: {}, updatedAt: '' }],
        // Every stack slot taken, and the first stack four deep so the
        // whole-stack discard has something to be tested against.
        bag: Array.from({ length: TIER1.bagSlots }, (_, i) => ({
            itemId: `filler_${i}`,
            qty: i === 0 ? 4 : 1,
        })),
        storage: [{ itemId: 'stone', qty: TIER1.storageCap }],
    });
    const closed: unknown[] = [];

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [MakeRoomDialogComponent],
        providers: [
            { provide: DIALOG_DATA, useValue: data },
            { provide: DialogRef, useValue: { close: (v: unknown) => closed.push(v) } },
            { provide: DatabaseService, useValue: fake.service },
            { provide: SyncService, useValue: { markDirty: () => undefined } },
            { provide: TranslationService, useValue: transStub },
        ],
    });
    const fixture = TestBed.createComponent(MakeRoomDialogComponent);
    fixture.detectChanges();
    return { fixture, closed, save: TestBed.inject(SaveService), collections: fake.collections };
}

async function flush(fixture: { detectChanges(): void }): Promise<void> {
    for (let i = 0; i < 4; i++) {
        await new Promise(resolve => setTimeout(resolve, 0));
        fixture.detectChanges();
    }
}

function buttons(fixture: { nativeElement: HTMLElement }): HTMLButtonElement[] {
    return [...fixture.nativeElement.querySelectorAll<HTMLButtonElement>('button')];
}

function byText(fixture: { nativeElement: HTMLElement }, label: string): HTMLButtonElement | null {
    return buttons(fixture).find(b => b.textContent?.trim() === label) ?? null;
}

describe('MakeRoomDialogComponent (owner playtest 2026-09-12)', () => {
    it('opens with Take refused and Leave-it-behind always available', async () => {
        const { fixture } = render();
        await flush(fixture);

        const take = byText(fixture, transStub.instant('story.grant.take', { item: 'Reviver Seed' }));
        const leave = byText(
            fixture,
            transStub.instant('story.grant.decline', { item: 'Reviver Seed' }),
        );
        expect(take!.disabled, 'nothing fits yet').toBe(true);
        // The anti-soft-lock guarantee: this exit never depends on space.
        expect(leave!.disabled).toBe(false);
        expect(fixture.nativeElement.querySelector('.state')!.textContent).toContain(
            lookup('story.grant.noRoom'),
        );
    });

    it('a bag discard is two-press, and frees the slot the whole stack occupied', async () => {
        const { fixture, collections } = render();
        await flush(fixture);

        // The bag cap counts STACKS, so the button throws the whole stack —
        // dropping one of four would free nothing and read as a bug.
        const throwAway = byText(fixture, transStub.instant('story.grant.throwAway', { n: 4 }));
        expect(throwAway, 'the four-deep stack offers to go in one press').not.toBeNull();
        throwAway!.click();
        await flush(fixture);

        // Still there — the first press only asks.
        expect(collections.pmdBag.rows).toHaveLength(TIER1.bagSlots);
        byText(fixture, lookup('story.grant.confirmYes'))!.click();
        await flush(fixture);

        expect(collections.pmdBag.rows).toHaveLength(TIER1.bagSlots - 1);
        expect(
            byText(fixture, transStub.instant('story.grant.take', { item: 'Reviver Seed' }))!
                .disabled,
            'and now the reward fits',
        ).toBe(false);
    });

    it('"Keep it" backs out of a discard without destroying anything', async () => {
        const { fixture, collections } = render();
        await flush(fixture);

        byText(fixture, transStub.instant('story.grant.throwAway', { n: 4 }))!.click();
        await flush(fixture);
        byText(fixture, lookup('story.grant.confirmNo'))!.click();
        await flush(fixture);

        expect(collections.pmdBag.rows).toHaveLength(TIER1.bagSlots);
    });

    it('closes with the player\'s choice, not a silent dismissal', async () => {
        const { fixture, closed } = render();
        await flush(fixture);

        byText(fixture, transStub.instant('story.grant.decline', { item: 'Reviver Seed' }))!.click();
        expect(closed).toEqual(['decline']);
    });

    it('names who is handing the item over', async () => {
        const { fixture } = render({ itemId: 'reviver_seed', qty: 2, source: 'coin' });
        await flush(fixture);

        expect(fixture.nativeElement.querySelector('.body')!.textContent).toContain(
            lookup('story.grant.from.coin'),
        );
    });
});
