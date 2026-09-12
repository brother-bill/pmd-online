import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LevelSyncDialogComponent } from './level-sync-dialog.component';
import type { LevelSyncBriefRow, LevelSyncData } from './level-sync-dialog.component';

/**
 * The brief has one job: a player must be able to read, BEFORE the bout,
 * what the mat is going to do to their team — which levels are capped, that
 * their moves come with them, and (on the open mat) that the win pays
 * nothing. So these assertions are about the text a player actually sees.
 */

/** The real en.json, so a missing/renamed key fails here too. */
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

/** ngx-translate stand-in: real en.json copy, with {{param}} filled in. */
const transStub = {
    instant: (key: string, params?: Record<string, string | number>) => {
        let text: string;
        try {
            text = lookup(key);
        } catch {
            return key;
        }
        for (const [name, value] of Object.entries(params ?? {})) {
            text = text.split(`{{${name}}}`).join(String(value));
        }
        return text;
    },
};

function row(overrides: Partial<LevelSyncBriefRow> = {}): LevelSyncBriefRow {
    return {
        rosterId: 'a',
        name: 'Charmander',
        species: 'Charmander',
        dexNo: 4,
        ownLevel: 12,
        fightLevel: 12,
        moves: ['Ember', 'Slash'],
        levelSynced: false,
        ...overrides,
    };
}

async function render(data: LevelSyncData) {
    const close = vi.fn();
    await TestBed.configureTestingModule({
        imports: [LevelSyncDialogComponent],
        providers: [
            { provide: DialogRef, useValue: { close } },
            { provide: TranslationService, useValue: transStub },
            { provide: DIALOG_DATA, useValue: data },
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(LevelSyncDialogComponent);
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement, close };
}

describe('LevelSyncDialogComponent', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('names the level being applied and the bout it applies to', async () => {
        const { el } = await render({
            levelCap: 15,
            boutName: 'Marowak, the first lesson',
            rows: [row()],
        });

        expect(el.textContent).toContain('Lv. 15');
        expect(el.textContent).toContain('Marowak, the first lesson');
    });

    it('states that only the level is capped, and lists the player’s own moves', async () => {
        const { el } = await render({
            levelCap: 15,
            boutName: 'bout',
            rows: [
                row({
                    ownLevel: 40,
                    fightLevel: 15,
                    moves: ['Flamethrower', 'Dragon Claw'],
                    levelSynced: true,
                }),
            ],
        });
        const text = el.textContent ?? '';

        expect(text).toContain(lookup('story.dojo.sync.moves-note'));
        expect(text).toContain('Flamethrower, Dragon Claw');
        expect(text).toContain('40');
        expect(text).toContain('15');
    });

    it('says plainly when nothing about the team is capped', async () => {
        const { el } = await render({ levelCap: 55, boutName: 'bout', rows: [row()] });
        const text = el.textContent ?? '';

        expect(text).toContain(lookup('story.dojo.sync.none'));
        expect(text).toContain('Moves: Ember, Slash');
    });

    describe('open mat (no cap)', () => {
        it('says there is no sync, and that the win pays nothing', async () => {
            const { el } = await render({
                levelCap: null,
                boutName: 'bout',
                rows: [row({ ownLevel: 80, fightLevel: 80 })],
            });
            const text = el.textContent ?? '';

            expect(text).toContain(lookup('story.dojo.sync.open-title'));
            expect(text).toContain(lookup('story.dojo.sync.open-lede'));
            // The terms a player is agreeing to, up front and in words
            expect(text).toContain(lookup('story.dojo.sync.open-cost'));
            // …and no cap sentence, which would contradict all of that
            expect(text).not.toContain(lookup('story.dojo.sync.moves-note'));
            expect(text).not.toContain(lookup('story.dojo.sync.none'));
        });
    });

    it('renders one row per party member', async () => {
        const { el } = await render({
            levelCap: 15,
            boutName: 'bout',
            rows: [row(), row({ rosterId: 'b', name: 'Pikachu', species: 'Pikachu', dexNo: 25 })],
        });

        expect(el.querySelectorAll('.row').length).toBe(2);
        expect(el.textContent).toContain('Pikachu');
    });

    it('closes true to fight and false to walk away, from real buttons', async () => {
        const { el, close } = await render({
            levelCap: 15,
            boutName: 'bout',
            rows: [row()],
        });
        const buttons = [...el.querySelectorAll<HTMLButtonElement>('.actions button')];

        // Keyboard/gamepad reachability is the shared .pmd-button contract
        expect(buttons.length).toBe(2);
        expect(buttons.every(b => b.classList.contains('pmd-button'))).toBe(true);

        buttons[0].click();
        expect(close).toHaveBeenCalledWith(true);
        buttons[1].click();
        expect(close).toHaveBeenCalledWith(false);
    });
});
