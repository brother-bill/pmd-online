import { LiveAnnouncer } from '@angular/cdk/a11y';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { RescueCodeDialogComponent } from './rescue-code-dialog.component';
import type { RescueCodeDialogData } from './rescue-code-dialog.component';
import { RescueCodeService } from '../../../services/rescue-code.service';
import { DatabaseService } from '../../../../../core/services/database/database.service';
import type { PmdRunState } from '../../../../../core/services/database/database.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { DungeonRunService } from '../../../services/dungeon-run.service';
import { ProgressService } from '../../../../../core/services/progress/progress.service';
import { SceneService } from '../../../../../core/services/scene/scene.service';
import { PmdAuthService } from '../../../../../core/services/auth/pmd-auth.service';
import { RescueOfferEscrowService } from '../../../../../core/services/save/rescue-offer-escrow.service';
import { RescueService } from '../../../services/rescue.service';
import { DUNGEON_REGISTRY, getDungeonById } from '../../../../../shared/config/dungeon-registry';
import {
    RESCUE_CODE_ALPHABET,
    RESCUE_CODE_LENGTH,
    decodeRescueCode,
    encodeRescueCode,
    formatRescueCode,
    normalizeRescueCode,
} from '../../../lib/rescue-code/rescue-code';
import type { Mission } from '@singularity/pmd-contracts';
import { LayoutSeedService, type LayoutSeedRefusal } from '../../../services/layout-seed.service';
import { offlineSeeds, saltedSeeds, type RunSeeds } from '../../../../../shared/lib/run-seeds/run-seeds';

/** The stand-in server's layout seed for a public seed. */
const layoutFor = (publicSeed: number) => (publicSeed ^ 0x5a5a5a5a) | 0;
import { enText } from '../../../../../../testing/en-pack';

/**
 * The code window, from the three input worlds' point of view (doc 05 §7):
 * a field for keyboard and touch, a glyph pad for the controller, and every
 * control a real focusable button so the dialog bridge's roving cursor and
 * the pad's A button reach all of them.
 */

const MT_THUNDER = getDungeonById('mt-thunder')!;
const SOS = encodeRescueCode({
    kind: 'sos',
    dungeonIndex: MT_THUNDER.index,
    floor: 4,
    seed: 0x13572468,
    species: 448,
});

/**
 * Rendered against the REAL en.json (like the wiki's specs), so the mission
 * copy asserted below is the sentence a player reads and a dropped key fails
 * here as well as in `i18n-keys.spec`.
 */
function en(key: string, params?: Record<string, unknown>): string {
    return enText(key).replace(/\{\{(\w+)\}\}/g, (_m, name: string) => String(params?.[name] ?? `{{${name}}}`));
}

afterEach(() => TestBed.resetTestingModule());

interface MountOptions {
    /** Highest registry index this save has open (default: all of them). */
    unlocked?: number;
    /** Runs parked on this save (default: none). */
    states?: PmdRunState[];
    /** The save's answer to the mission (default: accepted). */
    accept?: 'accepted' | 'expedition';
    /** What the server says about a salted code (default: its layout seed). */
    layout?: 'answers' | LayoutSeedRefusal;
}

async function mount(data: RescueCodeDialogData = {}, options: MountOptions = {}) {
    const missions: Mission[] = [];
    const close = vi.fn();
    const unlocked = options.unlocked ?? 104;
    let pinned: number | RunSeeds | null = null;
    const launches: { dungeonId: string; seed: number | RunSeeds | null }[] = [];
    const square = {
        openDebugRun: async (dungeonId: string) => {
            launches.push({ dungeonId, seed: pinned });
            return true;
        },
    };
    const closeAll = vi.fn();
    await TestBed.configureTestingModule({
        imports: [RescueCodeDialogComponent],
        providers: [
            RescueCodeService,
            { provide: DialogRef, useValue: { close, config: {} } },
            { provide: DIALOG_DATA, useValue: data },
            {
                provide: DatabaseService,
                useValue: {
                    listRunStates: async () => (options.states ?? []).map(state => ({ ...state })),
                    getProgress: async () => ({ highestUnlockedIndex: 104 }),
                    saveRunState: async () => undefined,
                },
            },
            {
                provide: SaveService,
                useValue: {
                    acceptMission: async (mission: Mission) => {
                        const answer = options.accept ?? 'accepted';
                        if (answer === 'accepted') missions.push(mission);
                        return answer;
                    },
                    getMissions: async () => [],
                    holdSosWallets: async () => {},
                },
            },
            { provide: TranslationService, useValue: { instant: en } },
            {
                provide: ProgressService,
                useValue: {
                    whenLoaded: async () => undefined,
                    isUnlocked: (id: string) => (getDungeonById(id)?.index ?? Infinity) <= unlocked,
                },
            },
            {
                provide: DungeonRunService,
                useValue: {
                    isActive: () => false,
                    pinNextRunSeed: (seed: number | RunSeeds | null) => (pinned = seed),
                },
            },
            { provide: SceneService, useValue: { getCurrentScene: () => square } },
            { provide: DialogService, useValue: { closeAll } },
            // An all-clear for a board SOS asks the board first; none here.
            { provide: RescueService, useValue: { cancel: async () => null } },
            { provide: RescueOfferEscrowService, useValue: { setOffer: async () => 'no-sos' } },
            { provide: PmdAuthService, useValue: { accountVersion: 1 } },
            {
                provide: LayoutSeedService,
                useValue: {
                    salts: () => true,
                    resolveCode: async (code: { seed: number; offline: boolean }) => {
                        if (code.offline) return offlineSeeds(code.seed);
                        const layout = options.layout ?? 'answers';
                        return layout === 'answers' ? saltedSeeds(code.seed, layoutFor(code.seed)) : layout;
                    },
                },
            },
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(RescueCodeDialogComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    return { fixture, host, close, missions, launches, closeAll };
}

const keys = (host: HTMLElement) =>
    [...host.querySelectorAll<HTMLButtonElement>('.keypad button')];

const glyphKey = (host: HTMLElement, glyph: string) =>
    keys(host).find(button => button.getAttribute('aria-label') === `Add ${glyph}`)!;

const field = (host: HTMLElement) =>
    host.querySelector<HTMLInputElement>('#pmd-rescue-in')!;

const status = (host: HTMLElement) => host.querySelector('#pmd-rescue-status')!.textContent ?? '';

function stubClipboard(writeText: (text: string) => Promise<void>): () => void {
    const previous = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    return () => {
        if (previous) Object.defineProperty(navigator, 'clipboard', previous);
        else Reflect.deleteProperty(navigator, 'clipboard');
    };
}

describe('typing a code', () => {
    it('offers every glyph of the alphabet on the pad, and nothing else', async () => {
        const { host } = await mount();
        const glyphs = keys(host)
            .map(b => b.getAttribute('aria-label'))
            .filter((label): label is string => !!label?.startsWith('Add '))
            .map(label => label.slice(4));
        expect(glyphs.join('')).toBe(RESCUE_CODE_ALPHABET);
        // Every key is a real button, so keyboard Tab/Enter, touch and the
        // dialog bridge's pad handling all reach it with nothing extra.
        for (const key of keys(host)) expect(key.tagName).toBe('BUTTON');
    });

    it('is a grid, so the d-pad walks it in two dimensions', async () => {
        const { host } = await mount();
        const keypad = host.querySelector('.keypad')!;
        // DialogService treats role="grid" as owning the arrows; without the
        // role the pad would walk 32 keys in a single line.
        expect(keypad.getAttribute('role')).toBe('grid');
        expect(keypad.getAttribute('aria-label')).toBeTruthy();
        expect(keypad.querySelectorAll('[role="row"]').length).toBe(5);
        // …and the row of actions lives INSIDE it, or a pad that entered the
        // grid could never act or leave.
        const actions = keys(host).map(b => b.textContent?.trim());
        expect(actions).toContain('Back');
        expect(actions).toContain('Clear');
        expect(actions).toContain('Use');
        expect(actions).toContain('Done');
    });

    it('builds a code one glyph at a time, grouped as it goes', async () => {
        const { fixture, host } = await mount();
        for (const glyph of SOS.slice(0, 7)) {
            glyphKey(host, glyph).click();
            fixture.detectChanges();
        }
        expect(field(host).value).toBe(formatRescueCode(SOS.slice(0, 7)));
        expect(status(host)).toContain(`7 of ${RESCUE_CODE_LENGTH}`);

        const back = keys(host).find(b => b.textContent?.trim() === 'Back')!;
        back.click();
        fixture.detectChanges();
        expect(field(host).value).toBe(formatRescueCode(SOS.slice(0, 6)));

        const clear = keys(host).find(b => b.textContent?.trim() === 'Clear')!;
        clear.click();
        fixture.detectChanges();
        expect(field(host).value).toBe('');
    });

    it('takes a pasted code, dashes, spaces, lowercase and all', async () => {
        const { fixture, host } = await mount();
        type(fixture, host, `  ${formatRescueCode(SOS).toLowerCase()} `);
        expect(field(host).value).toBe(formatRescueCode(SOS));
        expect(status(host)).toContain(MT_THUNDER.displayName);
        expect(status(host)).toContain('Lucario');
        expect(status(host)).toContain('floor 4');
    });

    it('says what is wrong with a code that is not one', async () => {
        const { fixture, host } = await mount();
        type(fixture, host, 'Z'.repeat(RESCUE_CODE_LENGTH));
        expect(status(host)).toMatch(/didn't check out|newer|not in this game/i);
        // Keyed, so it is never the raw key and never a colour alone
        expect(status(host)).not.toContain('story.');

        type(fixture, host, '');
        expect(status(host)).toContain(`${RESCUE_CODE_LENGTH} letters`);
    });

    it('keeps Use out of reach until the code is complete', async () => {
        const { fixture, host } = await mount();
        const use = () => host.querySelector<HTMLButtonElement>('.entry .field-row button')!;
        expect(use().disabled).toBe(true);
        type(fixture, host, SOS);
        expect(use().disabled).toBe(false);
    });
});

describe('acting on a code', () => {
    it.each([
        ['a team of the player\'s own is waiting for a rescue', { id: 'tiny-woods', dungeonId: 'tiny-woods', status: 'awaiting-rescue' as const }, 'accepted' as const,
            "Your team is still down in a dungeon waiting for a rescue. No new expeditions until they're home."],
        ['a run is saved in its dungeon', { id: MT_THUNDER.id, dungeonId: MT_THUNDER.id, status: 'active' as const }, 'expedition' as const,
            `You have a saved expedition in ${MT_THUNDER.displayName}. Finish or abandon it before taking jobs there.`],
    ])('refuses an SOS and says why while %s', async (_why, run, accept, line) => {
        const state = { ...run, runSeed: 7, floorNumber: 2, belly: 60, inventory: [], updatedAt: '2026-12-27T00:00:00.000Z' } as PmdRunState;
        const { fixture, host, close, missions } = await mount({}, { states: [state], accept });
        type(fixture, host, SOS);
        host.querySelector<HTMLButtonElement>('.entry .field-row button')!.click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(status(host)).toContain(line);
        expect(missions).toHaveLength(0);
        expect(close).not.toHaveBeenCalled();
    });

    it('takes on an SOS and closes with where to go', async () => {
        const { fixture, host, close, missions } = await mount();
        type(fixture, host, SOS);
        host.querySelector<HTMLButtonElement>('.entry .field-row button')!.click();
        await fixture.whenStable();
        expect(missions).toHaveLength(1);
        expect(missions[0].dungeonId).toBe(MT_THUNDER.id);
        expect(close).toHaveBeenCalledWith({
            action: 'accepted',
            dungeonId: MT_THUNDER.id,
            dungeonName: MT_THUNDER.displayName,
        });
    });

    it('explains a refusal in place instead of closing', async () => {
        const { fixture, host, close } = await mount();
        // An all-clear code with no frozen run behind it
        type(
            fixture,
            host,
            encodeRescueCode({
                kind: 'a-ok',
                dungeonIndex: MT_THUNDER.index,
                floor: 4,
                seed: 7,
            }),
        );
        host.querySelector<HTMLButtonElement>('.entry .field-row button')!.click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(close).not.toHaveBeenCalled();
        expect(status(host)).toContain('No frozen run');
    });

    it('says so when an all-clear for a board SOS cannot take the board job down', async () => {
        const frozen: PmdRunState = {
            id: MT_THUNDER.id,
            dungeonId: MT_THUNDER.id,
            runSeed: 7,
            floorNumber: 4,
            belly: 60,
            inventory: [],
            status: 'awaiting-rescue',
            rescueJobId: 42,
            updatedAt: '2026-12-06T00:00:00.000Z',
        };
        const { fixture, host, close } = await mount({}, { states: [frozen] });
        // The frozen run played offline, so its SOS, and the reply, say so.
        type(fixture, host, encodeRescueCode({ kind: 'a-ok', dungeonIndex: MT_THUNDER.index, floor: 4, seed: 7, offline: true }));
        host.querySelector<HTMLButtonElement>('.entry .field-row button')!.click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(close).not.toHaveBeenCalled();
        expect(status(host)).toContain(en('story.rescue_code.redeem.board_unreachable'));
    });
});

describe('mission codes', () => {
    const MISSION = encodeRescueCode({
        kind: 'mission',
        dungeonIndex: MT_THUNDER.index,
        floor: 1,
        seed: 0x2c0ffee,
    });
    const useButton = (host: HTMLElement) =>
        host.querySelector<HTMLButtonElement>('.entry .field-row button')!;
    const shareOut = (host: HTMLElement) =>
        host.querySelector<HTMLInputElement>('#pmd-rescue-share-out')!;
    const shareButton = (host: HTMLElement, text: string) =>
        [...host.querySelectorAll<HTMLButtonElement>('.share button')].find(
            b => b.textContent?.trim() === text,
        )!;
    const shareStatus = (host: HTMLElement) =>
        host.querySelector('#pmd-rescue-share-status')!.textContent ?? '';

    it('offers "Start run on this seed" for a typed mission code, and says what it is', async () => {
        const { fixture, host } = await mount();
        type(fixture, host, formatRescueCode(MISSION));
        expect(useButton(host).textContent?.trim()).toBe(en('story.rescue_code.mission.start'));
        expect(status(host)).toBe(
            en('story.rescue_code.mission.reading', { dungeon: MT_THUNDER.displayName }),
        );
    });

    it('starts the run on the code’s seed through the square', async () => {
        const { fixture, host, launches, closeAll } = await mount();
        type(fixture, host, MISSION);
        useButton(host).click();
        await fixture.whenStable();
        expect(launches).toEqual([{ dungeonId: MT_THUNDER.id, seed: saltedSeeds(0x2c0ffee, layoutFor(0x2c0ffee)) }]);
        expect(closeAll).toHaveBeenCalled();
    });

    it('says a salted seed needs the server when it gave no answer, and starts nothing (doc 87 §9.2.3)', async () => {
        for (const [layout, key] of [
            ['seed-unreachable', 'story.rescue_code.mission.refusal.seed_unreachable'],
            ['seed-retired', 'story.rescue_code.mission.refusal.seed_retired'],
        ] as const) {
            const { fixture, host, launches, closeAll } = await mount({}, { layout });
            type(fixture, host, MISSION);
            useButton(host).click();
            await fixture.whenStable();
            fixture.detectChanges();
            expect(launches).toHaveLength(0);
            expect(closeAll).not.toHaveBeenCalled();
            expect(status(host)).toBe(en(key, { dungeon: MT_THUNDER.displayName }));
            TestBed.resetTestingModule();
        }
    });

    it('says a locked dungeon is locked instead of starting', async () => {
        const { fixture, host, launches } = await mount({}, { unlocked: MT_THUNDER.index - 1 });
        type(fixture, host, MISSION);
        useButton(host).click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(launches).toHaveLength(0);
        expect(status(host)).toBe(
            en('story.rescue_code.mission.refusal.locked', { dungeon: MT_THUNDER.displayName }),
        );
    });

    it('rejects a corrupted mission code in words, and offers nothing to start', async () => {
        const { fixture, host, launches } = await mount();
        const typo = MISSION.slice(0, 11) + (MISSION[11] === 'Z' ? 'Y' : 'Z') + MISSION.slice(12);
        type(fixture, host, typo);
        expect(status(host)).toBe(en('story.rescue_code.error.checksum'));
        expect(useButton(host).textContent?.trim()).not.toBe(en('story.rescue_code.mission.start'));
        useButton(host).click();
        await fixture.whenStable();
        expect(launches).toHaveLength(0);
    });

    it('hands out a readable, selectable code for an open dungeon', async () => {
        const { host } = await mount();
        const out = shareOut(host);
        expect(out.readOnly).toBe(true);
        expect(host.querySelector('label[for="pmd-rescue-share-out"]')?.textContent).toContain(
            DUNGEON_REGISTRY[0].displayName,
        );
        const read = decodeRescueCode(out.value);
        expect(read.ok).toBe(true);
        if (!read.ok) return;
        expect(read.code.kind).toBe('mission');
        expect(read.code.dungeonIndex).toBe(DUNGEON_REGISTRY[0].index);
        expect(read.code.floor).toBe(1);
    });

    it('steps through open dungeons only, wrapping, and keeps the seed', async () => {
        const { fixture, host } = await mount({}, { unlocked: 3 });
        const before = decodeRescueCode(shareOut(host).value);
        const prev = shareButton(host, en('story.rescue_code.mission.prev'));
        // Real buttons with a name that contains what they show (WCAG 2.5.3)
        expect(prev.getAttribute('aria-label')).toContain(en('story.rescue_code.mission.prev'));
        prev.click();
        fixture.detectChanges();
        const after = decodeRescueCode(shareOut(host).value);
        if (!before.ok || !after.ok) throw new Error('unreadable');
        const open = DUNGEON_REGISTRY.filter(d => d.index <= 3);
        expect(after.code.dungeonIndex).toBe(open[open.length - 1].index);
        expect(after.code.seed).toBe(before.code.seed);
        expect(host.querySelector('.share .pick-value')?.textContent).toContain(
            `${open.length} of ${open.length}`,
        );
    });

    it('rolls a new seed on request, same dungeon', async () => {
        const { fixture, host } = await mount();
        const before = shareOut(host).value;
        const random = vi.spyOn(Math, 'random').mockReturnValue(0.123);
        shareButton(host, en('story.rescue_code.mission.reroll')).click();
        random.mockRestore();
        fixture.detectChanges();
        const after = shareOut(host).value;
        expect(after).not.toBe(before);
        const a = decodeRescueCode(before);
        const b = decodeRescueCode(after);
        if (!a.ok || !b.ok) throw new Error('unreadable');
        expect(b.code.dungeonIndex).toBe(a.code.dungeonIndex);
        expect(shareStatus(host)).toContain(DUNGEON_REGISTRY[0].displayName);
    });

    it('lets the issuer start on their own code’s seed', async () => {
        const { fixture, host, launches } = await mount();
        const seed = decodeRescueCode(shareOut(host).value);
        if (!seed.ok) throw new Error('unreadable');
        shareButton(host, en('story.rescue_code.mission.start')).click();
        await fixture.whenStable();
        expect(launches).toEqual([
            { dungeonId: DUNGEON_REGISTRY[0].id, seed: saltedSeeds(seed.code.seed, layoutFor(seed.code.seed)) },
        ]);
    });

    it('says so when there is nothing open to share', async () => {
        const { host } = await mount({}, { unlocked: 0 });
        expect(shareOut(host)).toBeNull();
        expect(host.querySelector('.share')?.textContent).toContain(
            en('story.rescue_code.mission.none_open'),
        );
    });

    it('prints the code in the grouped form the entry field reads back', async () => {
        const { fixture, host } = await mount();
        const shared = shareOut(host).value;
        type(fixture, host, shared);
        expect(field(host).value).toBe(formatRescueCode(normalizeRescueCode(shared)));
        expect(useButton(host).textContent?.trim()).toBe(en('story.rescue_code.mission.start'));
    });
});

describe('handing a code out', () => {
    it('shows it read-only, labelled, with a copy button', async () => {
        const { host } = await mount({
            show: { code: SOS, title: 'Your team’s SOS code', body: 'Give this to anyone.' },
        });
        const out = host.querySelector<HTMLInputElement>('#pmd-rescue-out')!;
        expect(out.value).toBe(formatRescueCode(SOS));
        expect(out.readOnly).toBe(true);
        // A label element, not a placeholder — the field has to have a name
        expect(host.querySelector('label[for="pmd-rescue-out"]')?.textContent).toBeTruthy();
        expect(host.querySelector('.handout button')?.textContent).toContain('Copy');
    });

    it('copies the grouped code, says so once, and shows it beside the field', async () => {
        const written: string[] = [];
        const restore = stubClipboard(async text => {
            written.push(text);
        });
        try {
            const { fixture, host } = await mount({
                show: { code: SOS, title: 'Your team’s SOS code', body: 'Give this to anyone.' },
            });
            const announce = vi.spyOn(TestBed.inject(LiveAnnouncer), 'announce').mockResolvedValue();
            const line = host.querySelector('.handout .copy-status')!;
            expect(line.textContent).toBe('');

            host.querySelector<HTMLButtonElement>('.copy-handout')!.click();
            await fixture.whenStable();
            fixture.detectChanges();

            expect(written).toEqual([formatRescueCode(SOS)]);
            expect(line.textContent).toBe(en('story.rescue_code.copied'));
            // Announced through LiveAnnouncer, so the line is no live region of its own.
            expect(line.hasAttribute('role')).toBe(false);
            expect(line.hasAttribute('aria-live')).toBe(false);
            expect(announce).toHaveBeenCalledExactlyOnceWith(en('story.rescue_code.copied'), 'polite');
            // The entry status is the typed code's, not the copy's.
            expect(status(host)).not.toContain(en('story.rescue_code.copied'));
        } finally {
            restore();
        }
    });

    it('prints the code to copy by hand when the clipboard refuses', async () => {
        const restore = stubClipboard(() => Promise.reject(new Error('denied')));
        try {
            const { fixture, host } = await mount({
                show: { code: SOS, title: 'Your team’s SOS code', body: 'Give this to anyone.' },
            });
            host.querySelector<HTMLButtonElement>('.copy-handout')!.click();
            await fixture.whenStable();
            fixture.detectChanges();
            expect(host.querySelector('.handout .copy-status')!.textContent).toBe(
                en('story.rescue_code.copy_failed', { code: formatRescueCode(SOS) }),
            );
        } finally {
            restore();
        }
    });

    it('shows nothing to hand out when there is nothing', async () => {
        const { host } = await mount();
        expect(host.querySelector('#pmd-rescue-out')).toBeNull();
    });
});

/** Type into the entry field the way a keyboard or a paste does. */
function type(
    fixture: { detectChanges: () => void },
    host: HTMLElement,
    text: string,
): void {
    const input = field(host);
    input.value = text;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
}

describe('RescueCodeDialogComponent — codes to send back', () => {
    it('words each row, and its buttons, from the pack, named or not', async () => {
        localStorage.setItem(
            'pmd.rescueCode.outbox',
            JSON.stringify([
                { code: 'AAAAAAAAAAAA', dungeonId: 'tiny-woods', floor: 3, rescued: 'Lucario' },
                { code: 'BBBBBBBBBBBB', dungeonId: 'mt-thunder', floor: 5, rescued: null },
            ]),
        );
        const { host } = await mount();
        const section = host.querySelector('.outbox')!;
        expect(section.querySelector('h3')?.textContent?.trim()).toBe(en('story.rescue_code.outbox.title'));
        const rows = [...section.querySelectorAll('.row')];
        expect(rows.map(row => row.querySelector('.where')?.textContent?.trim())).toEqual([
            'Lucario: tiny-woods F3',
            'A team: mt-thunder F5',
        ]);
        const labels = (row: Element) =>
            [...row.querySelectorAll('button')].map(b => [b.textContent?.trim(), b.getAttribute('aria-label')]);
        expect(labels(rows[0])).toEqual([
            ['Copy', 'Copy the code for Lucario'],
            ['Sent', 'Mark the code for Lucario as sent'],
        ]);
        expect(labels(rows[1])).toEqual([
            ['Copy', 'Copy the code for a team'],
            ['Sent', 'Mark the code for a team as sent'],
        ]);
    });

    // #chat 2026-12-06: the all-clear code sat at the very bottom of the
    // screen, under the pad and the mission share, and was not found.
    it('comes first on the screen, above a handout, the entry and the mission share, each with its Copy', async () => {
        localStorage.setItem(
            'pmd.rescueCode.outbox',
            JSON.stringify([{ code: 'AAAAAAAAAAAA', dungeonId: 'tiny-woods', floor: 3, rescued: 'Lucario' }]),
        );
        const { host } = await mount({ show: { code: SOS, title: 'Your SOS', body: 'Hand it out.' } });
        const sections = [...host.querySelectorAll('section')].map(section => section.className);
        expect(sections[0]).toBe('outbox');
        expect(sections.indexOf('handout')).toBeGreaterThan(0);
        expect(sections.indexOf('entry')).toBeGreaterThan(sections.indexOf('handout'));
        expect(host.querySelector('.outbox .copy-outbox')?.textContent?.trim()).toBe(en('story.rescue_code.copy'));
    });
});
