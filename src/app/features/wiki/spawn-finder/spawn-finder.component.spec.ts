import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { enTranslation } from '../../../../testing/fakes/translation';
import type { SpawnIndex } from '../lib/spawn-index';
import { DUNGEON_SPAWN_TABLES } from '../../dungeon/config/dungeon-spawn-tables.generated';
import { TRAVEL_ONLY_SHORT } from '../lib/spawn-index';
import { DEX_GENERATIONS, evolutionShort } from '../lib/spawn-words';
import { STARTER_HOUSED_NOTE, friendAreaPriceText } from '../lib/friend-area-words';
import { liveSpawnIndex } from './spawn-finder-data';
import { FINDER_RESULT_LIMIT, WikiSpawnFinderComponent } from './spawn-finder.component';
import { WikiSpawnIndexService } from './spawn-index.service';

/**
 * The finder over the REAL index (the module this spec imports statically,
 * so no lazy load is left running), with the loader stubbed so a test says
 * when the data arrives or that it fails.
 */
const index = liveSpawnIndex(DUNGEON_SPAWN_TABLES);

function loaderStub(result: () => Promise<SpawnIndex> = async () => index) {
    return { load: vi.fn(result) };
}

async function render(loader = loaderStub()) {
    TestBed.configureTestingModule({
        imports: [WikiSpawnFinderComponent],
        providers: [
            { provide: WikiSpawnIndexService, useValue: loader },
            { provide: TranslationService, useValue: enTranslation() },
        ],
    });
    const fixture = TestBed.createComponent(WikiSpawnFinderComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    return { fixture, root: fixture.nativeElement as HTMLElement, loader };
}

async function loaded(fixture: ComponentFixture<WikiSpawnFinderComponent>) {
    await fixture.componentInstance.requestData();
    fixture.detectChanges();
    await fixture.whenStable();
}

async function type(fixture: ComponentFixture<WikiSpawnFinderComponent>, text: string) {
    const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('input[type="search"]')!;
    input.value = text;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    await fixture.whenStable();
}

const text = (node: Element | null | undefined) => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();

describe('WikiSpawnFinderComponent', () => {
    it('finds Galarian Linoone, names its form and says where it comes from', async () => {
        const { fixture, root } = await render();
        await loaded(fixture);
        await type(fixture, 'Galarian Linoone');
        const card = root.querySelector('article')!;
        expect(root.querySelectorAll('article')).toHaveLength(1);
        expect(text(card.querySelector('.card-title'))).toContain('Linoone-Galar');
        expect(text(card.querySelector('.card-title'))).toContain('Galarian Linoone');
        // In the wild since doc 109; it still arrives from Minecraft too.
        expect(text(card)).toContain('Final Maze');
        expect(text(card)).not.toContain('Not found in dungeons.');
        expect(text(card)).toContain('Also travels here from the Minecraft server');
        expect(text(card)).not.toContain('only from the Minecraft server');
        expect(text(card)).toContain('Zigzagoon-Galar → Linoone-Galar at level 20');
        expect(text(card)).not.toContain('The Hollow Crown');
        expect(text(card)).toContain('Linoone-Galar → Obstagoon at level 35');

        // Owner 2026-12-10 (#6340): a regional form evolves along its own line at any Spring.
        await type(fixture, 'Galarian Zigzagoon');
        expect(text(root.querySelector('article'))).toContain('Zigzagoon-Galar → Linoone-Galar at level 20');
        expect(text(root.querySelector('article'))).not.toContain('Luminous Spring in');
        expect(text(root.querySelector('article'))).not.toContain('here yet');
    });

    it('fetches nothing until it is near the screen or touched, then once', async () => {
        const { fixture, root, loader } = await render();
        // jsdom has no IntersectionObserver: only a touch fetches.
        expect(loader.load).not.toHaveBeenCalled();
        expect(text(root.querySelector('[role="status"]'))).toBe('Loading the spawn tables…');
        root.querySelector('input')!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
        await loaded(fixture);
        root.querySelector('input')!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
        expect(loader.load).toHaveBeenCalledTimes(1);
        expect(text(root.querySelector('[role="status"]'))).toBe('Type a Pokémon’s name, or pick a type.');
    });

    it('lists every dungeon Gabite lives in, how common it is there and how to get there, and its family', async () => {
        const { fixture, root } = await render();
        await loaded(fixture);
        await type(fixture, 'Gabite');
        const card = root.querySelector('article')!;
        expect(text(card.querySelector('.card-title'))).toContain('Gabite');
        expect(text(card.querySelector('.card-title'))).toContain('ガバイト');
        expect(card.getAttribute('aria-labelledby')).toBe(card.querySelector('.card-title')!.id);
        const gabite = index.speciesByName.get('Gabite')!;
        const rows = [...card.querySelectorAll('tbody tr')];
        expect(rows).toHaveLength(gabite.foundIn.length);
        expect(text(card.querySelector('caption'))).toBe('Where Gabite lives');
        const first = gabite.foundIn[0];
        const dungeon = index.dungeonById.get(first.dungeonId)!;
        expect(text(rows[0].querySelector('th'))).toContain(dungeon.name);
        expect(text(rows[0].querySelector('th'))).toContain(dungeon.reach);
        expect(rows[0].querySelector('th')!.getAttribute('scope')).toBe('row');
        expect(text(card)).toContain('Recruiting:');
        // The family: where Gible and Garchomp live too.
        expect(text(card.querySelector('.family'))).toContain('Gible → Gabite at level 24');
        const relatives = [...card.querySelectorAll('.relatives li')].map(text);
        expect(relatives.some(line => line.startsWith('Gible:'))).toBe(true);
        expect(relatives.some(line => line.startsWith('Garchomp:'))).toBe(true);
    });

    it('names each Pokémon’s IQ group on its card, linked to the IQ skills table', async () => {
        const { fixture, root } = await render();
        await loaded(fixture);
        // Explorers of Sky's own group, a hand-picked legendary's, an Egg Group's and a regional form's.
        for (const [name, group] of [['Bulbasaur', 'F'], ['Zacian', 'D'], ['Sprigatito', 'D'], ['Meowth-Galar', 'G']]) {
            await type(fixture, name);
            const line = root.querySelector('article .iq')!;
            expect(text(line), name).toBe(`IQ group: ${group}. IQ skills by group`);
            expect(line.querySelector('a')!.getAttribute('href')).toBe('/wiki#iq-skills');
        }
    });

    it('finds by Japanese name, and says so when a Pokémon lives in no dungeon', async () => {
        const { fixture, root } = await render();
        await loaded(fixture);
        await type(fixture, 'ドラメシヤ');
        expect(text(root.querySelector('article .card-title'))).toContain('Dreepy');
        const nowhere = index.species.find(s => s.foundIn.length === 0 && s.other.length === 0)!;
        await type(fixture, nowhere.name);
        const card = [...root.querySelectorAll('article')].find(a => text(a.querySelector('.card-title strong')) === nowhere.name)!;
        expect(text(card)).toContain('Not found in dungeons.');
        const boss = index.speciesByName.get('Mewtwo')!;
        await type(fixture, 'Mewtwo');
        expect(text(root.querySelector('article'))).toContain(boss.otherLines[0]);
    });

    it('filters by type and by recruitable, and caps a long list with a word on how to narrow it', async () => {
        const { fixture, root } = await render();
        await loaded(fixture);
        // In the Pokémon view the one select is the type.
        const typeSelect = root.querySelector('select')!;
        typeSelect.value = 'Dragon';
        typeSelect.dispatchEvent(new Event('change'));
        fixture.detectChanges();
        const dragons = index.species.filter(s => s.foundIn.length > 0 && s.types.includes('Dragon'));
        expect(root.querySelectorAll('article')).toHaveLength(Math.min(FINDER_RESULT_LIMIT, dragons.length));
        expect(text(root.querySelector('[role="status"]'))).toContain(`${dragons.length} Pokémon match`);
        const check = root.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
        check.checked = true;
        check.dispatchEvent(new Event('change'));
        await type(fixture, 'Kecleon');
        // Kecleon spawns but can never be recruited.
        expect(index.speciesByName.get('Kecleon')!.recruit.recruitable).toBe(false);
        expect(text(root.querySelector('[role="status"]'))).toBe('No Pokémon match.');
    });

    it('shows a dungeon’s Pokémon most common first, sortable by share and by name', async () => {
        const { fixture, root } = await render();
        await loaded(fixture);
        fixture.componentInstance.setMode('dungeon');
        fixture.detectChanges();
        const tinyWoods = index.dungeons[0];
        const names = () => [...root.querySelectorAll('tbody th button')].map(text);
        expect(names()).toEqual(tinyWoods.rows.map(row => row.species));
        expect(text(root.querySelector('.reach-line'))).toContain(tinyWoods.reach);
        const shareHead = [...root.querySelectorAll('thead th')].find(th => text(th).startsWith('How common'))!;
        expect(shareHead.getAttribute('aria-sort')).toBe('descending');
        shareHead.querySelector('button')!.click();
        fixture.detectChanges();
        expect(shareHead.getAttribute('aria-sort')).toBe('ascending');
        expect(names()[0]).toBe([...tinyWoods.rows].sort((a, b) => a.share - b.share || a.species.localeCompare(b.species))[0].species);
        const nameHead = root.querySelector('thead th')!;
        nameHead.querySelector('button')!.click();
        fixture.detectChanges();
        expect(nameHead.getAttribute('aria-sort')).toBe('ascending');
        expect(shareHead.getAttribute('aria-sort')).toBeNull();
        expect(names()).toEqual(tinyWoods.rows.map(row => row.species).sort((a, b) => a.localeCompare(b)));
    });

    it('jumps from a dungeon row to that Pokémon, and from a Pokémon’s dungeon to its table', async () => {
        const { fixture, root } = await render();
        await loaded(fixture);
        await type(fixture, 'Gabite');
        const place = index.speciesByName.get('Gabite')!.foundIn[1];
        root.querySelectorAll<HTMLButtonElement>('article tbody th button')[1].click();
        fixture.detectChanges();
        expect(fixture.componentInstance.mode()).toBe('dungeon');
        expect(text(root.querySelector('caption'))).toBe(`Pokémon in ${index.dungeonById.get(place.dungeonId)!.name}`);
        root.querySelector<HTMLButtonElement>('tbody th button')!.click();
        fixture.detectChanges();
        expect(fixture.componentInstance.mode()).toBe('pokemon');
        expect(fixture.componentInstance.query()).toBe(index.dungeonById.get(place.dungeonId)!.rows[0].species);
    });

    it('browses the Pokédex a generation at a time, with every Pokémon’s homes on its row', async () => {
        const { fixture, root } = await render();
        await loaded(fixture);
        const dexButton = [...root.querySelectorAll('.modes button')].find(b => text(b) === 'Pokédex')!;
        (dexButton as HTMLButtonElement).click();
        fixture.detectChanges();
        expect(dexButton.getAttribute('aria-pressed')).toBe('true');
        const kanto = index.species.filter(s => s.dexNo >= 1 && s.dexNo <= 151);
        const rows = () => [...root.querySelectorAll('tbody tr')];
        expect(rows()).toHaveLength(kanto.length);
        expect(text(root.querySelector('caption'))).toBe('Pokédex: Generation 1 (Kanto), No. 1–151');
        const living = kanto.filter(s => s.foundIn.length > 0).length;
        expect(text(root.querySelector('[role="status"]'))).toBe(`Generation 1 (Kanto): ${kanto.length} Pokémon, ${living} of them live in a dungeon.`);
        // Row order is the dex's; the row head is the Pokémon, its number the cell before.
        const first = rows()[0];
        expect(text(first.children[0])).toBe('1');
        expect(first.children[1].tagName).toBe('TH');
        expect(first.children[1].getAttribute('scope')).toBe('row');
        expect(text(first.children[1].querySelector('button'))).toBe('Bulbasaur');
        // Every dungeon Pikachu lives in, then its other ways in (a partner).
        const pikachu = index.speciesByName.get('Pikachu')!;
        const pikachuRow = rows().find(row => text(row.querySelector('th button')) === 'Pikachu')!;
        for (const { dungeonId } of pikachu.foundIn) expect(text(pikachuRow.children[2])).toContain(index.dungeonById.get(dungeonId)!.name);
        expect(text(pikachuRow.children[2])).toContain('Partner choice');
        expect(text(pikachuRow.children[3])).toContain('Yes');
        // A Pokémon met only as a boss says so, and has no wild recruit.
        const mewtwoRow = rows().find(row => text(row.querySelector('th button')) === 'Mewtwo')!;
        expect(text(mewtwoRow.children[2])).toContain('Boss of');
        expect(text(mewtwoRow.children[3])).toBe('Not wild');
        // Every row says how it evolves (Discord #chat, 2026-12-04 to 12-06).
        expect(text(root.querySelectorAll('thead th')[4])).toBe('Evolution');
        const haunterRow = rows().find(row => text(row.querySelector('th button')) === 'Haunter')!;
        expect([...haunterRow.children[4].querySelectorAll('li')].map(text)).toEqual(['From Gastly at level 25', 'Into Gengar with a Link Cable']);
        expect(text(mewtwoRow.children[4])).toBe('Does not evolve');
        // A regional form has its own row, next to the usual one. The example
        // is read off the index (one that only travels here), not named: a
        // form that gains a dungeon says so on its row instead.
        const traveler = kanto.find(s => s.regional && s.foundIn.length === 0 && s.other.every(o => o.kind === 'travel'))!;
        expect(traveler, 'a Kanto regional form with no way in but Minecraft').toBeDefined();
        const travelerRow = rows().find(row => text(row.querySelector('th button')) === traveler.name)!;
        expect(text(travelerRow.children[2])).toBe(TRAVEL_ONLY_SHORT);
        expect(text(travelerRow.children[4])).toBe(evolutionShort(traveler).join(' ') || 'Does not evolve');

        // Another generation, then a type filter on it.
        const select = root.querySelector<HTMLSelectElement>('.filters select')!;
        select.value = String(DEX_GENERATIONS.findIndex(g => g.gen === 4));
        select.dispatchEvent(new Event('change'));
        fixture.detectChanges();
        const sinnoh = index.species.filter(s => s.dexNo >= 387 && s.dexNo <= 493);
        expect(rows()).toHaveLength(sinnoh.length);
        expect(text(rows()[0].querySelector('th button'))).toBe('Turtwig');
        const typeSelect = root.querySelectorAll<HTMLSelectElement>('.filters select')[1];
        typeSelect.value = 'Dragon';
        typeSelect.dispatchEvent(new Event('change'));
        fixture.detectChanges();
        const dragons = sinnoh.filter(s => s.types.includes('Dragon'));
        expect(rows().map(row => text(row.querySelector('th button')))).toEqual(dragons.map(s => s.name));
        expect(text(root.querySelector('[role="status"]'))).toBe(`Generation 4 (Sinnoh): ${dragons.length} of its ${sinnoh.length} Pokémon match the filters.`);

        // From a row to that Pokémon's card.
        rows()[0].querySelector('button')!.click();
        fixture.detectChanges();
        expect(fixture.componentInstance.mode()).toBe('pokemon');
        expect(fixture.componentInstance.query()).toBe(dragons[0].name);
    });

    it('names each Pokémon’s Friend Area and price on every card and row, linked to the Friend Areas section', async () => {
        const { fixture, root } = await render();
        await loaded(fixture);
        const gabite = index.speciesByName.get('Gabite')!;
        await type(fixture, 'Gabite');
        const home = root.querySelector('article .home')!;
        expect(text(home)).toBe(`Friend Area: ${gabite.friendArea.name}, ${friendAreaPriceText(gabite.friendArea)}.`);
        expect(home.querySelector('a')!.getAttribute('href')).toBe('/wiki#friend-areas');
        // A starter is always housed, and only a starter's card says so.
        const pikachu = index.speciesByName.get('Pikachu')!;
        await type(fixture, 'Pikachu');
        expect(text(root.querySelector('article .home'))).toBe(
            `Friend Area: ${pikachu.friendArea.name}, ${friendAreaPriceText(pikachu.friendArea)}. ${STARTER_HOUSED_NOTE}`);

        // The Pokédex's last column.
        fixture.componentInstance.setMode('dex');
        fixture.detectChanges();
        expect(text([...root.querySelectorAll('thead th')].at(-1))).toBe('Friend Area');
        const pikachuRow = [...root.querySelectorAll('tbody tr')].find(row => text(row.querySelector('th button')) === 'Pikachu')!;
        const dexCell = pikachuRow.lastElementChild!;
        expect(text(dexCell.querySelector('a'))).toBe(pikachu.friendArea.name);
        expect(dexCell.querySelector('a')!.getAttribute('href')).toBe('/wiki#friend-areas');
        expect(text(dexCell.querySelector('.reach'))).toBe(friendAreaPriceText(pikachu.friendArea));

        // And the dungeon view's, row for row.
        fixture.componentInstance.setMode('dungeon');
        fixture.detectChanges();
        expect(text([...root.querySelectorAll('thead th')].at(-1))).toBe('Friend Area');
        for (const row of root.querySelectorAll('tbody tr')) {
            const species = index.speciesByName.get(text(row.querySelector('th button')))!;
            expect(text(row.lastElementChild!.querySelector('a'))).toBe(species.friendArea.name);
        }
    });

    it('names the Pokémon a homeless one evolves from', async () => {
        const { fixture, root } = await render();
        await loaded(fixture);
        const homeless = index.species.find(s =>
            s.foundIn.length === 0 && s.other.length === 0 && s.family?.steps.some(step => step.to === s.name))!;
        const from = homeless.family!.steps.find(step => step.to === homeless.name)!.from;
        fixture.componentInstance.setMode('dex');
        fixture.componentInstance.generation.set(DEX_GENERATIONS.findIndex(g => homeless.dexNo >= g.from && homeless.dexNo <= g.to));
        fixture.detectChanges();
        const row = [...root.querySelectorAll('tbody tr')].find(r => text(r.querySelector('th button')) === homeless.name)!;
        expect(text(row.children[2])).toBe(`No wild home: evolves from ${from}`);
    });

    it('says when the tables did not load, and tries again', async () => {
        let fail = true;
        const loader = loaderStub(async () => {
            if (fail) throw new Error('offline');
            return index;
        });
        const { fixture, root } = await render(loader);
        await loaded(fixture);
        expect(text(root.querySelector('[role="status"]'))).toBe('The spawn tables did not load.');
        fail = false;
        const retry = [...root.querySelectorAll('button')].find(b => text(b) === 'Try again')!;
        retry.click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(loader.load).toHaveBeenCalledTimes(2);
        expect(text(root.querySelector('[role="status"]'))).toBe('Type a Pokémon’s name, or pick a type.');
    });
});
