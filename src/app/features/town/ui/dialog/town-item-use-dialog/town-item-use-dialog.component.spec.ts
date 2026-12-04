import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { TownItemUseDialogComponent, type TownItemUseData } from './town-item-use-dialog.component';
import { SaveService } from '../../../../../core/services/save/save.service';
import type { PmdRosterEntry } from '../../../../../core/services/database/database.service';
import { TownItemUseService, type TownUseOutcome } from '../../../services/item-use/town-item-use.service';
import { tmItemId } from '../../../../../shared/config/item-registry';
import { enText } from '../../../../../../testing/en-pack';

/**
 * "Use the Gummi on…" in town, at the component level, against the REAL
 * en.json: a row is the words a player picks by, so a stub dictionary would
 * pass with the copy deleted. The service is a stand-in here; its rules are
 * `town-item-use.service.spec.ts`'s, over the real save.
 */

const transStub = {
    instant: (key: string, params?: Record<string, unknown>) => {
        let value: string;
        try {
            value = enText(key);
        } catch {
            return key;
        }
        return value.replace(/\{\{(\w+)\}\}/g, (_m, name: string) => String(params?.[name] ?? `{{${name}}}`));
    },
};

const member = (id: string, species: string, partySlot: number, extra: Partial<PmdRosterEntry> = {}): PmdRosterEntry => ({
    id,
    species,
    dexNo: 1,
    level: 12,
    xp: 0,
    moves: ['Tackle'],
    partySlot,
    isBossRecruit: false,
    recruitedAt: '2026-12-04T00:00:00.000Z',
    ...extra,
});

interface Internals {
    options(): { label: string; value?: string; disabled?: boolean; refused?: boolean; description?: string }[];
    notice(): string;
    onSelected(event: { index: number; option: { label: string; value?: string; disabled?: boolean; refused?: boolean } }): void;
    useOn(memberId: string): Promise<TownUseOutcome | undefined>;
    loaded: Promise<void>;
}

function open(data: TownItemUseData, opts: { roster: PmdRosterEntry[]; left: number; outcome?: TownUseOutcome; learnable?: Record<string, boolean> }) {
    const state = { left: opts.left };
    const use = {
        gainFor: vi.fn((entry: PmdRosterEntry) => (entry.species === 'Bulbasaur' ? 5 : 2)),
        available: vi.fn(async () => state.left),
        learnability: vi.fn(async () => opts.learnable ?? {}),
        use: vi.fn(async () => {
            state.left -= 1;
            return opts.outcome ?? ({ kind: 'refused', reason: 'missing' } as const);
        }),
    };
    const close = vi.fn();
    TestBed.configureTestingModule({
        providers: [
            { provide: SaveService, useValue: { getRoster: async () => opts.roster.map(entry => ({ ...entry })) } },
            { provide: TownItemUseService, useValue: use },
            { provide: TranslationService, useValue: transStub },
            { provide: DialogRef, useValue: { close } },
            { provide: DIALOG_DATA, useValue: data },
        ],
    });
    const fixture = TestBed.createComponent(TownItemUseDialogComponent);
    const component = fixture.componentInstance as unknown as Internals;
    return {
        fixture,
        component,
        use,
        close,
        async ready() {
            await component.loaded;
            await fixture.whenStable();
            fixture.detectChanges();
        },
    };
}

afterEach(() => TestBed.resetTestingModule());

describe('town item use dialog — a Gummi', () => {
    const roster = [member('boxed', 'Abra', -1), member('partner', 'Bulbasaur', 1, { iq: 40 }), member('leader', 'Charmander', 0)];

    it('lists every roster member, party first, each with the IQ this Gummi adds', async () => {
        const ui = open({ itemId: 'grass_gummi', source: 'bag' }, { roster, left: 2 });
        await ui.ready();
        const options = ui.component.options();
        expect(options.map(option => option.value)).toEqual(['leader', 'partner', 'boxed']);
        expect(options[0].label).toBe('Charmander  Lv 12 (you)');
        expect(options[1].label).toBe('Bulbasaur  Lv 12 (party)');
        expect(options[1].description).toBe('IQ 40, +5');
        const text = (ui.fixture.nativeElement as HTMLElement).textContent ?? '';
        expect(text).toContain('Use the Grass Gummi on…');
        expect(text).toContain('Usable in your bag: 2');
        expect(text).toContain('Bulbasaur');
    });

    it('a pick uses one copy, says so, and empties the menu with the last one', async () => {
        const ui = open(
            { itemId: 'grass_gummi', source: 'storage' },
            { roster, left: 1, outcome: { kind: 'iq', name: 'Bulbasaur', gain: 5, iq: 45 } },
        );
        await ui.ready();
        const partner = ui.component.options().find(option => option.value === 'partner');
        if (!partner) throw new Error('no partner row');
        await ui.component.useOn('partner');
        ui.fixture.detectChanges();
        expect(ui.use.use).toHaveBeenCalledWith('grass_gummi', 'storage', 'partner');
        expect(ui.component.notice()).toBe('Bulbasaur ate the Grass Gummi. IQ +5 (now 45). That was the last Grass Gummi.');
        expect(ui.component.options().every(option => option.disabled)).toBe(true);
        const status = (ui.fixture.nativeElement as HTMLElement).querySelector('[role="status"]');
        expect(status?.textContent).toContain('IQ +5');
    });
});

describe('town item use dialog — a TM', () => {
    const TM = tmItemId('Energy Ball');
    const roster = [member('leader', 'Charmander', 0), member('partner', 'Bulbasaur', 1)];

    it("a row that can't apply is refused, and pressing it says why without using anything", async () => {
        const ui = open({ itemId: TM, source: 'bag' }, { roster, left: 1, learnable: { leader: false, partner: true } });
        await ui.ready();
        const [leader, partner] = ui.component.options();
        expect(leader).toMatchObject({ refused: true, description: "can't learn Energy Ball" });
        expect(partner).toMatchObject({ refused: false, description: 'can learn Energy Ball' });
        ui.component.onSelected({ index: 0, option: leader });
        expect(ui.component.notice()).toBe("Charmander: can't learn Energy Ball.");
        expect(ui.use.use).not.toHaveBeenCalled();
    });

    it('a learned move is said with what was forgotten', async () => {
        const ui = open(
            { itemId: TM, source: 'bag' },
            { roster, left: 2, learnable: { partner: true }, outcome: { kind: 'learned', name: 'Bulbasaur', move: 'Energy Ball', forgot: 'Growl' } },
        );
        await ui.ready();
        await ui.component.useOn('partner');
        expect(ui.component.notice()).toBe('Bulbasaur forgot Growl and learned Energy Ball!');
    });

    it('keeping the moveset says the disc was not used', async () => {
        const ui = open({ itemId: TM, source: 'bag' }, { roster, left: 1, learnable: { partner: true }, outcome: { kind: 'refused', reason: 'kept' } });
        await ui.ready();
        await ui.component.useOn('partner');
        expect(ui.component.notice()).toBe("It kept its moves. The TM Energy Ball wasn't used.");
    });
});
