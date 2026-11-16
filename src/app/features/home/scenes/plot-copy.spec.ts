import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { EMPTY } from 'rxjs';
import { LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import {
    ConfirmDialogComponent,
    type ConfirmData,
} from '../../../shared/components/dialog/confirm-dialog/confirm-dialog.component';
import {
    StoryTextDialogComponent,
    type StoryTextData,
} from '../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import { PortraitLoaderService } from '../../../shared/lib/dungeon/dungeon-player/portrait-loader.service';
import { getTownFeature } from '../../../shared/config/town-features';
import { CAMPS, HOME_ZONES, TERRAINS } from '../../../shared/config/terrain-registry';
import { readDistrictMap } from '../../../core/scenes/district/district-map';
import { terrainMapJson } from '../../../../testing/home-zone-maps';

/**
 * Playtest 2026-09-12, the owner's own session: "What is the overgrown
 * plot?" — quoting the copy he had just been handed, which was in-world,
 * charming, and told him nothing he could act on.
 *
 * The plot answers that question on exactly two surfaces, and this spec
 * renders both through the real components:
 *
 * 1. The square's signpost — `openTownStation()` builds a `ConfirmData`
 *    from the feature's `keyBase`, so the assertions below build the same
 *    object from `getTownFeature('plot')` rather than from a copy of the
 *    strings. (The hub scene itself is under a lease for #239 and is not
 *    touched by this ticket.)
 * 2. The tent on the plot — the scene speaks `story.home.plot.inside.tent`
 *    through the story text box on entry, because a tier-0 interior has no
 *    editor, no residents and nothing else to read.
 *
 * The content assertions are deliberate. A "the key exists" test passes on
 * a riddle; what the playtest asked for is that the copy names the place
 * you have to walk to and the thing that gates the next step, so those are
 * the two facts pinned here.
 */

const EN_JSON = ['public/i18n/en.json', 'apps/pmd-online/public/i18n/en.json']
    .map(path => join(process.cwd(), path))
    .find(existsSync);
const LOCALES = ['en', 'es', 'ja'] as const;

function dictionary(locale: string): Record<string, unknown> {
    const path = EN_JSON!.replace(/[a-z]+\.json$/, `${locale}.json`);
    return JSON.parse(readFileSync(path, 'utf-8')) as Record<string, unknown>;
}

function lookup(key: string, locale: (typeof LOCALES)[number] = 'en'): string {
    let node: unknown = dictionary(locale);
    for (const part of key.split('.')) {
        node = (node as Record<string, unknown> | undefined)?.[part];
    }
    if (typeof node !== 'string') throw new Error(`missing ${locale}.json key: ${key}`);
    return node;
}

/** The station keys the hub scene reads, in the order it reads them. */
const PLOT = getTownFeature('plot');

afterEach(() => TestBed.resetTestingModule());

describe('the west-road plot explains itself (playtest 2026-09-12)', () => {
    it('the square signpost renders the plot copy the hub scene builds', () => {
        // Exactly the ConfirmData `openTownStation()` assembles.
        const data: ConfirmData = {
            title: lookup(`${PLOT.keyBase}.name`),
            body: lookup(`${PLOT.keyBase}.soon`),
            confirmLabel: lookup('story.square.soon.ok'),
            notice: true,
        };
        const close = vi.fn();
        TestBed.configureTestingModule({
            imports: [ConfirmDialogComponent],
            providers: [
                { provide: DIALOG_DATA, useValue: data },
                // As `openSimpleDialog` opens it: closable, so the frame draws its X.
                { provide: DialogRef, useValue: { close, config: { disableClose: false } } },
                // The frame's X reads its name through the translation service.
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
            ],
        });
        const fixture = TestBed.createComponent(ConfirmDialogComponent);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const text = host.textContent ?? '';

        expect(text).toContain(data.title);
        expect(text).toContain(data.body);
        // Owner, 2026-11-04: the X and OK, and no footer Close beside them.
        expect(host.querySelector('[data-pmd-frame-close]')).not.toBeNull();
        const footer = [...host.querySelectorAll<HTMLButtonElement>('.actions button')];
        expect(footer.map(button => button.textContent?.trim())).toEqual([lookup('story.square.soon.ok')]);
        // OK is the first tabbable in DOM order (the X renders last), so the
        // CDK's first-tabbable autofocus lands on it.
        const tabbable = [...host.querySelectorAll<HTMLButtonElement>('button')];
        expect(tabbable[0]).toBe(footer[0]);
        footer[0]!.click();
        expect(close).toHaveBeenCalledWith(true);
    });

    it('that copy says where the plot is and what gates the next step', () => {
        const body = lookup(`${PLOT.keyBase}.soon`).toLowerCase();
        // Where to go — the plot is not the signpost; it is up the road.
        expect(body).toContain('west road');
        // What opens indoor decorating, and where the money comes from.
        expect(body).toContain('persian');
        expect(body).toContain('deed');
    });

    it('the shut plot names its gate instead of trailing off', () => {
        // "…awaiting… the rest has faded" was the whole of it before.
        const closed = lookup(`${PLOT.keyBase}.closed`).toLowerCase();
        expect(closed).toContain('persian');
        expect(closed).toContain('induction');
        // The road itself, walked up to before the grant, says the same.
        const road = lookup('story.home.closed.1').toLowerCase();
        expect(road).toContain('deed');
        expect(road).toContain('induction');
    });

    it('the camp water says where the fishing actually is', () => {
        // W5a (doc 33 §3) put the base on a real camp, and two of the seven
        // have real water on them — so this line stopped being "a dip in the
        // ground that is not a pond yet" and became "water, and the rods are
        // somewhere else". The playtest's rule is unchanged: name the place
        // you have to walk to, rather than leave a feature quietly missing.
        const water = lookup('story.home.plot.pond.1').toLowerCase();
        expect(water).toContain('landing');
        expect(water).toContain('whiscash');
    });

    it('every camp the picker offers names itself and what standing there is like', () => {
        // The pick is permanent-ish (re-picking is a Wares row at a price),
        // so each row has to be a decision the player can actually make: a
        // name, a sentence about the ground, and — on the five with no water
        // — where the pond went. Rendered in all three locales, because a
        // picker with one missing blurb is a camp nobody picks.
        for (const locale of LOCALES) {
            for (const terrain of TERRAINS) {
                // A ja name is two characters ('雪原'), so the floor is a
                // pair rather than a word count.
                expect(lookup(terrain.nameKey, locale).length).toBeGreaterThan(1);
                expect(lookup(terrain.blurbKey, locale).length).toBeGreaterThan(20);
            }
            expect(lookup('story.home.terrain.pond-elsewhere', locale).length).toBeGreaterThan(10);
        }
        // Five dry camps and two with water, and a home zone is wet exactly
        // where its map authors a `pond` point: the pond note is not
        // decoration, it is the only place a player is told the station moved.
        expect(CAMPS.filter(terrain => terrain.water).map(terrain => terrain.id)).toEqual([
            'canyon',
            'spring',
        ]);
        expect(HOME_ZONES.filter(terrain => terrain.water).map(terrain => terrain.id)).toEqual(
            HOME_ZONES.filter(terrain => readDistrictMap(terrainMapJson(terrain.id)).anchors.has('pond'))
                .map(terrain => terrain.id),
        );
        expect(HOME_ZONES.some(terrain => terrain.water)).toBe(true);
        expect(HOME_ZONES.some(terrain => !terrain.water)).toBe(true);
        expect(lookup('story.home.terrain.pond-elsewhere').toLowerCase()).toContain('landing');
    });

    it('the tent line renders in the story box the scene speaks it through', async () => {
        const line = lookup('story.home.plot.inside.tent');
        const data: StoryTextData = { lines: [line] };
        TestBed.configureTestingModule({
            imports: [StoryTextDialogComponent],
            providers: [
                { provide: DIALOG_DATA, useValue: data },
                { provide: DialogRef, useValue: { close: vi.fn(), keydownEvents: EMPTY } },
                { provide: LibSoundFxService, useValue: { play: () => undefined } },
                { provide: PortraitLoaderService, useValue: { getPortraitUrl: async () => null } },
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
            ],
        });
        const fixture = TestBed.createComponent(StoryTextDialogComponent);
        fixture.detectChanges();

        // The box types its line out; one advance force-completes it, which
        // is what a player pressing Space does.
        (fixture.nativeElement as HTMLElement)
            .querySelector<HTMLElement>('.story-box')!
            .click();
        fixture.detectChanges();

        const text = ((fixture.nativeElement as HTMLElement).textContent ?? '').replace(/\s+/g, ' ');
        expect(text).toContain(line);
    });

    it('every new plot key exists in all three locales', () => {
        const keys = [
            `${PLOT.keyBase}.soon`,
            `${PLOT.keyBase}.closed`,
            `${PLOT.keyBase}.open`,
            `${PLOT.keyBase}.hint`,
            'story.home.closed.1',
            'story.home.plot.inside.tent',
            'story.home.plot.pond.1',
        ];
        for (const locale of LOCALES) {
            for (const key of keys) expect(lookup(key, locale).length).toBeGreaterThan(0);
        }
    });
});
