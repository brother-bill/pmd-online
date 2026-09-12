import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TeamLogDialogComponent } from './team-log-dialog.component';
import { FeatureGateService } from '../../../../core/services/town/feature-gate.service';
import { TOWN_FEATURES } from '../../../config/town-features';
import type { TownFeatureId } from '../../../config/town-features';
import { HubChatterService } from '../../../../core/services/story/hub-chatter.service';
import type { OverheardLine } from '../../../../core/services/story/hub-chatter.service';

/**
 * The real en.json, so the Charter page also fails when a feature's
 * `.name` / `.hint` / `.open` subtree goes missing.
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

/** ngx-translate stand-in over the real en.json; unknown keys echo back. */
const transStub = {
    instant: (key: string) => {
        try {
            return lookup(key);
        } catch {
            return key;
        }
    },
};

/** Stub FeatureGateService: every feature evaluated to one fixed state. */
function gatesStub(rememberedIds: TownFeatureId[]) {
    const rows = TOWN_FEATURES.map(def => ({
        def,
        remembered: rememberedIds.includes(def.id),
    }));
    return { snapshot: async () => rows };
}

async function render(rememberedIds: TownFeatureId[], overheard: OverheardLine[] = []) {
    await TestBed.configureTestingModule({
        imports: [TeamLogDialogComponent],
        providers: [
            { provide: DialogRef, useValue: { close: vi.fn() } },
            { provide: TranslationService, useValue: transStub },
            { provide: FeatureGateService, useValue: gatesStub(rememberedIds) },
            { provide: HubChatterService, useValue: { overheard: signal(overheard) } },
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(TeamLogDialogComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
}

describe('TeamLogDialogComponent', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('renders every registry feature as a row, from config alone', async () => {
        const { el } = await render([]);
        const rows = el.querySelectorAll('.feature-row');
        expect(rows.length).toBe(TOWN_FEATURES.length);
        for (const feature of TOWN_FEATURES) {
            expect(el.textContent).toContain(lookup(`${feature.keyBase}.name`));
        }
    });

    it('a forgotten feature shows the state as text plus its keeper hint', async () => {
        const { el } = await render([]);
        const first = el.querySelector('.feature-row')!;
        expect(first.textContent).toContain(lookup('story.square.log.state.forgotten'));
        expect(first.textContent).toContain(lookup(`${TOWN_FEATURES[0].keyBase}.hint`));
        expect(first.textContent).not.toContain(
            lookup(`${TOWN_FEATURES[0].keyBase}.open`),
        );
    });

    it('a remembered feature shows Remembered and its standing line', async () => {
        const { el } = await render(['chat']);
        const first = el.querySelector('.feature-row')!;
        expect(first.textContent).toContain(lookup('story.square.log.state.remembered'));
        expect(first.textContent).toContain(lookup('story.square.chat.open'));
        expect(first.textContent).not.toContain(lookup('story.square.chat.hint'));
        // Mixed board: the others still read Forgotten
        expect(el.textContent).toContain(lookup('story.square.log.state.forgotten'));
    });

    it('has a Charter/Town tablist; the Town tab shows the keyed placeholder', async () => {
        const { fixture, el } = await render([]);
        const tabs = el.querySelectorAll('[role="tablist"] [role="tab"]');
        expect(tabs.length).toBe(2);
        expect(el.querySelector('.town-placeholder')).toBeNull();
        (tabs[1] as HTMLButtonElement).click();
        fixture.detectChanges();
        expect(el.querySelector('.town-placeholder')?.textContent).toContain(
            lookup('story.square.log.town.placeholder'),
        );
        expect(el.querySelector('.feature-row')).toBeNull();
    });

    it('the Town tab reprints overheard chatter as text (the a11y copy)', async () => {
        const { fixture, el } = await render([], [
            { speaker: 'shop', speakerName: 'Kecleon (Provisions)', text: "It's eighty." },
            { speaker: 'tmshop', speakerName: 'Kecleon (TMs)', text: 'It is seventy-five.' },
        ]);
        const tabs = el.querySelectorAll('[role="tablist"] [role="tab"]');
        (tabs[1] as HTMLButtonElement).click();
        fixture.detectChanges();
        // The timed bubbles are gone; the words are still readable here.
        expect(el.querySelector('.town-placeholder')).toBeNull();
        const log = el.querySelector('.overheard');
        expect(log?.getAttribute('role')).toBe('log');
        expect(log?.querySelectorAll('li').length).toBe(2);
        expect(log?.textContent).toContain('Kecleon (Provisions)');
        expect(log?.textContent).toContain('It is seventy-five.');
    });

    it('rows are focusable buttons (keyboard/pad walkable, touch tappable)', async () => {
        const { el } = await render([]);
        const row = el.querySelector('.feature-row');
        expect(row?.tagName).toBe('BUTTON');
    });
});
