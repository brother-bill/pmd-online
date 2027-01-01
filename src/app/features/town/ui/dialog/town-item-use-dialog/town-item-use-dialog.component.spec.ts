import { boostLimit } from '../../../../../shared/lib/permanent-boosts/boost-limits';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { Subject } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { TownItemUseDialogComponent, type TownItemUseData } from './town-item-use-dialog.component';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { esInstant } from '../../../../../../testing/es-pack';
import type { PmdRosterEntry } from '../../../../../core/services/database/database.service';
import { HANDBOOK } from '../../../../../core/services/handbook/handbook';
import { TownItemUseService, type TownUseOutcome } from '../../../services/item-use/town-item-use.service';
import { MIRROR_RIBBON_ID, tmItemId } from '../../../../../shared/config/item-registry';
import { GENDER_REFUSAL_LINES, type GenderBlocks, type GenderRefusal } from '../../../services/item-use/gender-use';
import { fusionTeam } from '../../../../dungeon/services/fusion/fusion-use';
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
    qty: { (): number; set(value: number): void };
    options(): { label: string; value?: string; disabled?: boolean; refused?: boolean; description?: string }[];
    notice(): string;
    onCursor(index: number): void;
    onSelected(event: { index: number; option: { label: string; value?: string; disabled?: boolean; refused?: boolean } }): void;
    useOn(memberId: string): Promise<TownUseOutcome | undefined>;
    loaded: Promise<void>;
}

function open(data: TownItemUseData, opts: { roster: PmdRosterEntry[]; left: number; outcome?: TownUseOutcome; learnable?: Record<string, boolean>; blocks?: GenderBlocks; instant?: typeof esInstant }) {
    const state = { left: opts.left };
    const use = {
        gainFor: vi.fn((entry: PmdRosterEntry) => (entry.species === 'Bulbasaur' ? 5 : 2)),
        available: vi.fn(async () => state.left),
        learnability: vi.fn(async () => opts.learnable ?? {}),
        genderBlocks: vi.fn(async () => opts.blocks ?? {}),
        fusionTeam: vi.fn(async (_def: unknown, roster: PmdRosterEntry[]) => fusionTeam(roster, [], new Set())),
        fuse: vi.fn(async (): Promise<TownUseOutcome> => opts.outcome ?? { kind: 'refused', reason: 'missing' }),
        asking: signal(false),
        use: vi.fn(async (_item: string, _source: string, _member: string, _forget?: unknown, qty = 1) => {
            state.left -= qty;
            return opts.outcome ?? ({ kind: 'refused', reason: 'missing' } as const);
        }),
    };
    const close = vi.fn();
    TestBed.configureTestingModule({
        providers: [
            { provide: SaveService, useValue: { getRoster: async () => opts.roster.map(entry => ({ ...entry })) } },
            { provide: TownItemUseService, useValue: use },
            { provide: TranslationService, useValue: opts.instant ? { instant: opts.instant } : transStub },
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
            { roster, left: 1, outcome: { kind: 'fed', name: 'Bulbasaur', eaten: 1, asked: 1, gain: 5, iq: 45, atCap: false, skills: [] } },
        );
        await ui.ready();
        const partner = ui.component.options().find(option => option.value === 'partner');
        if (!partner) throw new Error('no partner row');
        await ui.component.useOn('partner');
        ui.fixture.detectChanges();
        expect(ui.use.use).toHaveBeenCalledWith('grass_gummi', 'storage', 'partner', undefined, 1);
        expect(ui.component.notice()).toBe('Bulbasaur ate the Grass Gummi. IQ +5 (now 45). That was the last Grass Gummi.');
        expect(ui.component.options().every(option => option.disabled)).toBe(true);
        const status = (ui.fixture.nativeElement as HTMLElement).querySelector('[role="status"]');
        expect(status?.textContent).toContain('IQ +5');
        // One copy: nothing to count, so no stepper.
        expect((ui.fixture.nativeElement as HTMLElement).querySelector('app-pmd-qty')).toBeNull();
    });

    /**
     * Gummis by the handful (owner, 2026-12-06: "having to eat hundreds of
     * gummies… just takes too long"): a count, an All, one feed and one line.
     */
    it("feeds the stepper's count in one press, and says it in one line with the IQ skills learned", async () => {
        const ui = open(
            { itemId: 'grass_gummi', source: 'bag' },
            {
                roster,
                left: 30,
                outcome: {
                    kind: 'fed',
                    name: 'Bulbasaur',
                    eaten: 12,
                    asked: 12,
                    gain: 60,
                    iq: 100,
                    atCap: false,
                    skills: ['Item Catcher', 'Course Checker'],
                },
            },
        );
        await ui.ready();
        const el = ui.fixture.nativeElement as HTMLElement;
        const stepper = el.querySelector('app-pmd-qty');
        expect(stepper).not.toBeNull();
        expect(stepper?.querySelector('[role="spinbutton"]')?.getAttribute('aria-valuemax')).toBe('30');

        // All is every copy on hand.
        el.querySelector<HTMLButtonElement>('app-pmd-qty button.all')!.click();
        expect(ui.component.qty()).toBe(30);

        ui.component.qty.set(12);
        ui.fixture.detectChanges();
        const partner = ui.component.options().find(option => option.value === 'partner');
        expect(partner?.description).toBe('IQ 40, +5 each: 100 after 12');

        await ui.component.useOn('partner');
        expect(ui.use.use).toHaveBeenCalledTimes(1);
        expect(ui.use.use).toHaveBeenCalledWith('grass_gummi', 'bag', 'partner', undefined, 12);
        expect(ui.component.notice()).toBe(
            'Bulbasaur ate 12 × Grass Gummi. IQ +60 (now 100). New IQ skills: Item Catcher, Course Checker.',
        );
    });

    it('asks before a pick feeds several, and one is fed without asking', async () => {
        const ui = open(
            { itemId: 'grass_gummi', source: 'bag' },
            { roster, left: 13, outcome: { kind: 'fed', name: 'Bulbasaur', eaten: 1, asked: 1, gain: 5, iq: 45, atCap: false, skills: [] } },
        );
        await ui.ready();
        const confirm = vi.spyOn(TestBed.inject(DialogService), 'confirm').mockResolvedValueOnce(false).mockResolvedValue(true);
        const pick = async () => {
            const index = ui.component.options().findIndex(option => option.value === 'partner');
            ui.component.onSelected({ index, option: ui.component.options()[index] });
            await ui.fixture.whenStable();
        };
        ui.component.qty.set(12);
        await pick();
        expect(confirm).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ body: "Give Bulbasaur Grass Gummi ×12? You can't take it back.", defaultTo: 'cancel' }));
        expect(ui.use.use).not.toHaveBeenCalled();
        await pick();
        await vi.waitFor(() => expect(ui.use.use).toHaveBeenCalledExactlyOnceWith('grass_gummi', 'bag', 'partner', undefined, 12));

        ui.component.qty.set(1);
        await vi.waitFor(async () => { await pick(); expect(ui.use.use).toHaveBeenCalledTimes(2); });
        expect(confirm).toHaveBeenCalledTimes(2);
    });

    it('says where a feed stopped short at the IQ cap, and holds the count to what is left', async () => {
        const ui = open(
            { itemId: 'grass_gummi', source: 'bag' },
            {
                roster,
                left: 20,
                outcome: { kind: 'fed', name: 'Bulbasaur', eaten: 3, asked: 20, gain: 15, iq: 999, atCap: true, skills: [] },
            },
        );
        await ui.ready();
        ui.component.qty.set(20);
        await ui.component.useOn('partner');
        expect(ui.component.notice()).toBe(
            "Bulbasaur ate 3 × Grass Gummi. IQ +15 (now 999). It stopped after 3: its IQ can't go any higher. That was the last Grass Gummi.",
        );
    });
});

describe('town item use dialog — a vitamin (owner, 2026-12-22)', () => {
    const roster = [member('leader', 'Charmander', 0), member('partner', 'Bulbasaur', 1, { statBoosts: { spDef: 2 } })];

    it('says the stat and its boost so far, feeds a handful, and says what rose', async () => {
        const ui = open(
            { itemId: 'zinc', source: 'bag' },
            {
                roster,
                left: 5,
                outcome: { kind: 'boosted', name: 'Bulbasaur', itemId: 'zinc', stat: 'spDef', asked: 3, eaten: 3, amount: 3 },
            },
        );
        await ui.ready();
        const el = ui.fixture.nativeElement as HTMLElement;
        expect(el.textContent).toContain('It raises Sp. Def for good, just as it would in a dungeon.');
        expect(ui.component.options().map(option => option.description)).toEqual([
            `Sp. Def boost: 0 of ${boostLimit('Charmander', 'spDef')}`,
            `Sp. Def boost: 2 of ${boostLimit('Bulbasaur', 'spDef')}`,
        ]);
        expect(el.querySelector('app-pmd-qty')).not.toBeNull();

        ui.component.qty.set(3);
        await ui.component.useOn('partner');
        expect(ui.use.use).toHaveBeenCalledWith('zinc', 'bag', 'partner', undefined, 3);
        expect(ui.component.notice()).toMatch(/^Bulbasaur drank the Zinc.*! Its Sp\. Def rose by 3!$/);
    });

    it('says a handful that reached the limit stopped there, and refuses at it by name', async () => {
        const ui = open(
            { itemId: 'zinc', source: 'bag' },
            { roster, left: 5, outcome: { kind: 'boosted', name: 'Bulbasaur', itemId: 'zinc', stat: 'spDef', asked: 5, eaten: 2, amount: 2 } },
        );
        await ui.ready();
        await ui.component.useOn('partner');
        expect(ui.component.notice()).toContain("It stopped after 2: Sp. Def can't go any higher.");
        ui.use.use.mockResolvedValueOnce({ kind: 'refused', reason: 'stat-max', name: 'Bulbasaur' });
        await ui.component.useOn('partner');
        expect(ui.component.notice()).toBe('Bulbasaur is at its limit for Sp. Def, so the Zinc would do nothing. Nothing was used.');
    });
});

describe('town item use dialog — a held item (Give, owner 2026-12-06)', () => {
    const roster = [
        member('leader', 'Charmander', 0),
        member('partner', 'Bulbasaur', 1, { heldItem: 'power_band' }),
        member('stuck', 'Geodude', -1, { heldItem: 'oran_berry', heldItemSticky: true }),
        member('same', 'Abra', -1, { heldItem: 'special_band' }),
    ];

    it('lists what each Pokémon holds, and refuses a stuck one or one already holding it', async () => {
        const ui = open({ itemId: 'special_band', source: 'bag' }, { roster, left: 2 });
        await ui.ready();
        const el = ui.fixture.nativeElement as HTMLElement;
        expect(el.textContent).toContain('Give the Special Band to…');
        expect(el.textContent).toContain('Whatever it holds now goes back into the bag.');
        expect(el.querySelector('app-pmd-qty')).toBeNull();
        const byId = new Map(ui.component.options().map(option => [option.value, option]));
        expect(byId.get('leader')).toMatchObject({ description: 'holding nothing', refused: false });
        expect(byId.get('partner')).toMatchObject({ description: 'holding the Power Band', refused: false });
        expect(byId.get('stuck')).toMatchObject({ description: 'its Oran Berry is stuck fast', refused: true });
        expect(byId.get('same')).toMatchObject({ description: 'already holding the Special Band', refused: true });
        ui.component.onSelected({ index: 2, option: byId.get('stuck')! });
        expect(ui.component.notice()).toBe('Geodude: its Oran Berry is stuck fast.');
        expect(ui.use.use).not.toHaveBeenCalled();
    });

    it('a give says what it swapped back into the bag', async () => {
        const ui = open(
            { itemId: 'special_band', source: 'storage' },
            { roster, left: 2, outcome: { kind: 'given', name: 'Bulbasaur', itemId: 'special_band', swapped: 'power_band' } },
        );
        await ui.ready();
        await ui.component.useOn('partner');
        expect(ui.use.use).toHaveBeenCalledWith('special_band', 'storage', 'partner', undefined, 1);
        expect(ui.component.notice()).toBe(
            'Bulbasaur is now holding the Special Band. The Power Band went back into the bag.',
        );
    });

    it('a give with no bag slot for the swapped item says so', async () => {
        const ui = open(
            { itemId: 'special_band', source: 'bag' },
            { roster, left: 2, outcome: { kind: 'refused', reason: 'no-room', name: 'Bulbasaur', held: 'power_band' } },
        );
        await ui.ready();
        await ui.component.useOn('partner');
        expect(ui.component.notice()).toBe('No bag slot for the Power Band it is already holding. Make room first.');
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

    // Doc 101 §8, ticket 13.
    it('opens the wiki on the move the disc teaches; an item that teaches nothing has no such button', async () => {
        const ui = open({ itemId: TM, source: 'bag' }, { roster, left: 1, learnable: { partner: true } });
        await ui.ready();
        const openMove = vi.spyOn(TestBed.inject(HANDBOOK), 'openMove');
        const button = (ui.fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('app-wiki-move-button button')!;
        expect(button.textContent!.trim()).toBe('Read more in the Wiki');
        button.click();
        expect(openMove).toHaveBeenCalledExactlyOnceWith('Energy Ball');
        expect(ui.close).not.toHaveBeenCalled();
        TestBed.resetTestingModule();

        const gummi = open({ itemId: 'grass_gummi', source: 'bag' }, { roster, left: 1 });
        await gummi.ready();
        expect((gummi.fixture.nativeElement as HTMLElement).querySelector('app-wiki-move-button')).toBeNull();
    });

    it('Up and Down are the list\'s; Left and Right leave it for the wiki button', async () => {
        const ui = open({ itemId: TM, source: 'bag' }, { roster, left: 1, learnable: { partner: true } });
        await ui.ready();
        const walk = vi.spyOn(TestBed.inject(DialogService), 'walkFocus').mockReturnValue();
        const row = (ui.fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('[data-pmd-arrow-owner] .lib-game-menu-item')!;
        for (const key of ['ArrowDown', 'ArrowRight', 'ArrowLeft']) {
            row.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
        }
        expect(walk.mock.calls).toEqual([[1], [-1]]);
    });

    it('keeping the moveset says the disc was not used', async () => {
        const ui = open({ itemId: TM, source: 'bag' }, { roster, left: 1, learnable: { partner: true }, outcome: { kind: 'refused', reason: 'kept' } });
        await ui.ready();
        await ui.component.useOn('partner');
        expect(ui.component.notice()).toBe("It kept its moves. The TM Energy Ball wasn't used.");
    });
});

describe('town item use dialog: a Mirror Ribbon (doc 111)', () => {
    const roster = [
        member('leader', 'Combee', 0, { gender: 'M' }),
        member('stone', 'Magnemite', -1),
        member('out', 'Eevee', -1, { gender: 'F' }),
    ];
    const data: TownItemUseData = { itemId: MIRROR_RIBBON_ID, source: 'bag' };

    it('says what it does for each Pokémon, and why it does nothing for the rest', async () => {
        const ui = open(data, { roster, left: 1, blocks: { out: 'waiting' } });
        await ui.ready();
        const options = ui.component.options();
        expect(options.map(({ value, refused, description }) => [value, refused, description])).toEqual([
            ['leader', false, 'male, becomes female'],
            ['out', true, 'its registration with the Guild is still waiting'],
            ['stone', true, 'its species has no gender'],
        ]);
        expect((ui.fixture.nativeElement as HTMLElement).textContent).toContain('Use the Mirror Ribbon on…');
        ui.component.onSelected({ index: 2, option: options[2] });
        expect(ui.component.notice()).toBe('Magnemite: its species has no gender.');
        expect(ui.use.use).not.toHaveBeenCalled();
    });

    it('shows the reason of the row the cursor is on, and the answer to a press until it moves', async () => {
        const ui = open(data, { roster, left: 1, blocks: { out: 'waiting' } });
        await ui.ready();
        const root = ui.fixture.nativeElement as HTMLElement;
        const shown = () => { ui.fixture.detectChanges(); return root.querySelector('.fact, .notice')?.textContent; };
        expect(shown()).toBe('male, becomes female');
        ui.component.onCursor(2);
        expect(shown()).toBe('its species has no gender');
        ui.component.onSelected({ index: 2, option: ui.component.options()[2] });
        expect(shown()).toBe('Magnemite: its species has no gender.');
        ui.component.onCursor(2);
        expect(root.querySelector('[role="status"]')).not.toBeNull();
        ui.component.onCursor(1);
        expect(shown()).toBe('its registration with the Guild is still waiting');
    });

    it('says what changed, and that it was the last one', async () => {
        const ui = open(data, { roster, left: 1, outcome: { kind: 'gender-changed', name: 'Combee', gender: 'F' } });
        await ui.ready();
        await ui.component.useOn('leader');
        expect(ui.component.notice()).toBe('Combee is now female. The Mirror Ribbon was used up. That was the last Mirror Ribbon.');
    });

    it.each(Object.keys(GENDER_REFUSAL_LINES) as GenderRefusal[])('says why not, and that the ribbon was not used: %s', async why => {
        const ui = open(data, { roster, left: 1, outcome: { kind: 'gender-refused', name: 'Combee', why } });
        await ui.ready();
        await ui.component.useOn('leader');
        expect(ui.component.notice()).toBe(`Combee: ${enText(GENDER_REFUSAL_LINES[why].key)}. The Mirror Ribbon wasn't used.`);
    });

    it('says nothing after a no', async () => {
        const ui = open(data, { roster, left: 1, outcome: { kind: 'declined' } });
        await ui.ready();
        await ui.component.useOn('leader');
        expect(ui.component.notice()).toBe('');
    });

    it('says so while the Guild is asked', async () => {
        const ui = open(data, { roster, left: 1 });
        await ui.ready();
        const status = () => (ui.fixture.nativeElement as HTMLElement).querySelector('[role="status"]')?.textContent;
        expect(status()).toBeUndefined();
        ui.use.asking.set(true);
        ui.fixture.detectChanges();
        expect(status()).toBe('Asking the Guild…');
    });
});

describe('town item use dialog — a fusion tool (doc 113 §3)', () => {
    const data = { itemId: 'dna_splicers', source: 'bag' } as const;
    const fusedWith = { id: 'zekrom', species: 'Zekrom' };
    const roster = (fused = false) => [
        member('leader', 'Charmander', 0),
        member('kyurem', 'Kyurem', 1, fused ? { fusedWith } : {}),
        member('zekrom', 'Zekrom', -1),
        member('reshiram', 'Reshiram', 2),
    ];
    const press = (ui: ReturnType<typeof open>, id: string) => {
        const index = ui.component.options().findIndex(option => option.value === id);
        ui.component.onSelected({ index, option: ui.component.options()[index] });
    };
    const text = (ui: ReturnType<typeof open>) => { ui.fixture.detectChanges(); return (ui.fixture.nativeElement as HTMLElement).textContent ?? ''; };

    it('lists who can use it first, everyone else with why not, and says it is kept', async () => {
        const ui = open(data, { roster: roster(), left: 1 });
        await ui.ready();
        expect(text(ui)).toContain('Use the DNA Splicers on…');
        expect(text(ui)).toContain('Never used up.');
        expect(text(ui)).not.toContain('Usable in your bag');
        expect(ui.component.options().map(({ value, refused, description }) => [value, refused, description])).toEqual([
            ['kyurem', false, 'can fuse with: Zekrom, Reshiram'],
            ['leader', true, 'only Kyurem can use it'],
            ['reshiram', true, 'only Kyurem can use it'],
            ['zekrom', true, 'only Kyurem can use it'],
        ]);
        press(ui, 'leader');
        expect(ui.component.notice()).toBe('Charmander: only Kyurem can use it.');
        expect(ui.use.use).not.toHaveBeenCalled();
    });

    it('a pick opens the second list over this one, and what came of it is said here', async () => {
        const ui = open(data, { roster: roster(), left: 1 });
        await ui.ready();
        const closed = new Subject<TownUseOutcome | undefined>();
        const openDialog = vi.spyOn(TestBed.inject(DialogService), 'open').mockReturnValue({ closed } as never);
        press(ui, 'kyurem');
        expect(openDialog).toHaveBeenCalledExactlyOnceWith(TownItemUseDialogComponent, { data: { ...data, fuseWith: 'kyurem' } });
        expect(ui.use.use).not.toHaveBeenCalled();
        closed.next({ kind: 'fused', name: 'Kyurem', partner: 'Zekrom', form: 'Black Kyurem' });
        await vi.waitFor(() => expect(ui.component.notice()).toBe('Kyurem and Zekrom fused into Black Kyurem!'));
    });

    it('the second list names both, closes with the pair it fused, and stays for a no or a refusal', async () => {
        const fused = { kind: 'fused', name: 'Kyurem', partner: 'Zekrom', form: 'Black Kyurem' } as const;
        const ui = open({ ...data, fuseWith: 'kyurem' }, { roster: roster(), left: 1, outcome: fused });
        await ui.ready();
        expect(text(ui)).toContain('Fuse Kyurem with…');
        expect(text(ui)).toContain('It has to be resting in the box, not in your party.');
        expect(ui.component.options().map(({ value, refused, description }) => [value, refused, description])).toEqual([
            ['reshiram', true, 'it\'s in your party, so send it to rest at Chansey\'s desk first'],
            ['zekrom', false, 'together they are Black Kyurem'],
        ]);
        ui.use.fuse.mockResolvedValueOnce({ kind: 'declined' });
        await ui.component.useOn('zekrom');
        expect(ui.close).not.toHaveBeenCalled();
        ui.use.fuse.mockResolvedValueOnce({ kind: 'fusion-refused', name: 'Zekrom', why: { key: 'story.fusion.refused.changed' } });
        await ui.component.useOn('zekrom');
        expect(ui.component.notice()).toBe('Zekrom: something changed while you were choosing, so try again.');
        await ui.component.useOn('zekrom');
        expect(ui.use.fuse).toHaveBeenLastCalledWith('dna_splicers', 'bag', 'kyurem', 'zekrom');
        expect(ui.close).toHaveBeenCalledExactlyOnceWith(fused);
    });

    it('a pick of a fused one separates it, and never says the item ran out', async () => {
        const ui = open(data, { roster: roster(true), left: 1, outcome: { kind: 'separated', name: 'Kyurem', partner: 'Zekrom' } });
        await ui.ready();
        expect(ui.component.options()[0]).toMatchObject({ value: 'kyurem', refused: false, description: 'fused with Zekrom, pick it to separate them' });
        press(ui, 'kyurem');
        await vi.waitFor(() => expect(ui.component.notice()).toBe('Kyurem and Zekrom are two Pokémon again.'));
        expect(ui.use.use).toHaveBeenCalledWith('dna_splicers', 'bag', 'kyurem', undefined, 1);
    });

    it('has every line in Spanish, with the item’s own name', async () => {
        const ui = open(data, { roster: roster(), left: 1, instant: esInstant });
        await ui.ready();
        expect(text(ui)).toContain('Usar Punta ADN en…');
        expect(ui.component.options().map(({ description }) => description)).toEqual(
            ['puede fusionarse con: Zekrom, Reshiram', ...Array(3).fill('solo Kyurem puede usarlo')]);
    });

    it('a held item is refused for the partner inside a fusion, by name', async () => {
        const ui = open({ itemId: 'power_band', source: 'bag' }, { roster: roster(true), left: 1, outcome: { kind: 'refused', reason: 'fused', name: 'Zekrom', into: 'Kyurem' } });
        await ui.ready();
        expect(ui.component.options().find(({ value }) => value === 'zekrom')).toMatchObject({ refused: true, description: 'it is already fused with Kyurem' });
        await ui.component.useOn('zekrom');
        expect(ui.component.notice()).toBe('Zekrom is fused with Kyurem. Separate them first.');
    });
});

describe('town item use dialog — the item in Spanish, with its picture', () => {
    const root = (ui: ReturnType<typeof open>) => ui.fixture.nativeElement as HTMLElement;

    it('names the item, and the items an evolution takes instead, in Spanish', async () => {
        const ui = open({ itemId: 'luminous_ribbon', source: 'bag' }, { roster: [member('g', 'Gligar', 0)], left: 1, instant: esInstant });
        await ui.ready();
        const ribbon = esInstant('item_names.id.luminous_ribbon');
        const fang = esInstant('item_names.id.razor_fang');
        expect(ribbon).not.toBe('Luminous Ribbon');
        expect(fang).not.toBe('Razor Fang');
        expect(root(ui).querySelector('h2')!.textContent).toContain(ribbon);
        expect(ui.component.options()[0].description).toContain(fang);
    });

    it('draws the item in the title, decoratively, until its picture fails to load', async () => {
        const ui = open({ itemId: 'grass_gummi', source: 'bag' }, { roster: [member('a', 'Abra', 0)], left: 1 });
        await ui.ready();
        const title = root(ui).querySelector('h2')!;
        const icon = title.querySelector('app-item-icon img')!;
        expect(title.querySelector<HTMLElement>('app-item-icon')!.style.display).toBe('');
        expect(icon.getAttribute('alt')).toBe('');
        icon.dispatchEvent(new Event('error'));
        ui.fixture.detectChanges();
        // No box left where it was: the title stands alone.
        expect(title.querySelector<HTMLElement>('app-item-icon')!.style.display).toBe('contents');
        expect(title.querySelector('img')).toBeNull();
        expect(title.textContent).toBe('Use the Grass Gummi on…');
    });
});
