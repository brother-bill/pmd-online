import { RAID_SCHEDULE, catalogueToCobblemon } from '@singularity/pmd-contracts';
import { DUNGEON_SPAWN_TABLES } from '../../dungeon/config/dungeon-spawn-tables.generated';
import { FISHING_POOLS } from '../../fishing/config/fishing-pools.generated';
import { wildlifeTiers } from '../../dungeon/lib/wildlife/wildlife-tiers';
import { PMD_RECRUIT_DATA } from '../../dungeon/lib/progression/pmd-recruit-data.generated';
import { recruitBase } from '../../dungeon/lib/progression/recruitment';
import { BALANCE } from '../../../shared/config/balance.config';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { REGIONS } from '../../../shared/config/regions/regions.config';
import { getPMDSpecies, getPMDSpriteInfo, pmdGenerations } from '../../../shared/lib/pokemon-data';
import { enText } from '../../../../testing/en-pack';
import { liveSpawnIndex } from '../spawn-finder/spawn-finder-data';
import { SPECIES_NAMES_ES, SPECIES_NAMES_JA } from './species-names.generated';
import {
    REGION_NAMES, TRAVEL_ONLY_SHORT, buildSpawnIndex, gateClause, otherSourceShort, reachText, recruitText, type SpeciesSpawns,
} from './spawn-index';
import {
    DEX_GENERATIONS, TIER_WORDS, evolutionShort, floorsText, generationLabel, percentText, placeText, searchKey, searchSpecies,
    speciesOfGeneration,
} from './spawn-words';
import { evolutionTargets } from '../../dungeon/lib/progression/evolution';
import { regionalForm, regionalFormNames } from './regional-forms';
import { friendAreaFor } from '../../../shared/config/zones/friend-area';
import { ZONE_REGISTRY } from '../../../shared/config/zones/zone-registry.generated';
import { friendAreaPrice } from '../../../shared/lib/camp-housing/camps.config';

const index = liveSpawnIndex(DUNGEON_SPAWN_TABLES);

describe('the spawn tables resolve (wiki "Where Pokémon live")', () => {
    it('every dungeon id in the tables is a registry dungeon, and every registry dungeon has a table', () => {
        const registry = new Set(DUNGEON_REGISTRY.map(def => def.id));
        for (const id of Object.keys(DUNGEON_SPAWN_TABLES)) expect(registry.has(id), id).toBe(true);
        for (const def of DUNGEON_REGISTRY) expect(DUNGEON_SPAWN_TABLES[def.id], def.id).toBeDefined();
        expect(index.dungeons.map(d => d.id)).toEqual([...DUNGEON_REGISTRY].sort((a, b) => a.index - b.index).map(d => d.id));
    });

    it('every species in the tables resolves to a dex name, and the index lists it where it spawns', () => {
        for (const [dungeonId, table] of Object.entries(DUNGEON_SPAWN_TABLES)) {
            const listed = new Set(index.dungeonById.get(dungeonId)!.rows.map(row => row.species));
            for (const entry of table) {
                const species = getPMDSpecies(entry.species);
                expect(species, `${dungeonId}: ${entry.species}`).not.toBeNull();
                expect(species!.name).toBe(entry.species);
                expect(index.speciesByName.has(entry.species), entry.species).toBe(true);
                // The pool builder's sprite filter is the only thing that may keep one off the list.
                if (entry.weight > 0 && getPMDSpriteInfo(entry.species).hasSprite) {
                    expect(listed.has(entry.species), `${dungeonId}: ${entry.species}`).toBe(true);
                }
            }
        }
    });
});

describe('buildSpawnIndex', () => {
    it('says how common a species is in the Set Out gate’s own tiers and shares', () => {
        for (const dungeon of index.dungeons) {
            const gate = wildlifeTiers(dungeon.id, DUNGEON_SPAWN_TABLES);
            expect(dungeon.rows.map(row => [row.species, row.tier, row.share]).sort())
                .toEqual(gate.map(entry => [entry.species, entry.tier, entry.share]).sort());
            // Most common first.
            for (let i = 1; i < dungeon.rows.length; i++) {
                expect(dungeon.rows[i - 1].share).toBeGreaterThanOrEqual(dungeon.rows[i].share);
            }
            // The shares are a mean of per-floor shares, so they add up to one.
            if (dungeon.rows.length > 0) {
                expect(dungeon.rows.reduce((sum, row) => sum + row.share, 0)).toBeCloseTo(1, 6);
            }
        }
    });

    it('keeps the floor bands of a banded entry and says every floor for an unbanded one', () => {
        let banded = 0;
        for (const dungeon of index.dungeons) {
            const table = DUNGEON_SPAWN_TABLES[dungeon.id];
            for (const row of dungeon.rows) {
                const entries = table.filter(entry => entry.species === row.species);
                if (entries.some(entry => !entry.floors)) {
                    expect(row.bands, `${dungeon.id}: ${row.species}`).toBeNull();
                    continue;
                }
                if (!row.bands) continue; // bands that tile every floor read as every floor
                banded++;
                for (const [from, to] of row.bands) {
                    expect(from).toBeGreaterThanOrEqual(1);
                    expect(to).toBeLessThanOrEqual(dungeon.floors);
                    expect(entries.some(entry => entry.floors![0] <= from && entry.floors![1] >= from)).toBe(true);
                }
            }
        }
        expect(banded).toBeGreaterThan(0);
        expect(floorsText({ bands: [[1, 3], [5, 5]] })).toBe('B1F–B3F, B5F');
        expect(floorsText({ bands: null })).toBe('Every floor');
        expect(floorsText({ bands: null }, true)).toBe('every floor');
    });

    it('finds Gabite by English and Japanese name (katakana or hiragana), with its family', () => {
        for (const query of ['Gabite', 'gabi', 'ガバイト', 'がばいと']) {
            expect(searchSpecies(index, query)[0]?.name, query).toBe('Gabite');
        }
        const gabite = index.speciesByName.get('Gabite')!;
        expect(gabite.ja).toBe('ガバイト');
        expect(gabite.foundIn.length).toBeGreaterThan(0);
        expect(gabite.family?.members).toEqual(['Gible', 'Gabite', 'Garchomp']);
        const dreepy = index.speciesByName.get('Dreepy')!;
        expect(dreepy.family?.members).toEqual(['Dreepy', 'Drakloak', 'Dragapult']);
        expect(dreepy.family?.steps.map(step => step.condition)).toEqual(['at level 50', 'at level 60']);
    });

    it('searches Spanish names where they differ, ignoring accents and spaces', () => {
        const dex = Number(Object.keys(SPECIES_NAMES_ES)[0]);
        const spanish = SPECIES_NAMES_ES[dex];
        const plain = spanish.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
        expect(searchSpecies(index, plain).some(species => species.dexNo === dex)).toBe(true);
        expect(searchKey('Mr. Mime')).toBe(searchKey('mrmime'));
        expect(searchSpecies(index, '   ')).toEqual([]);
    });

    it('carries a Japanese name for every species in the National Dex', () => {
        for (let dex = 1; dex <= 1025; dex++) expect(SPECIES_NAMES_JA[dex], String(dex)).toBeTruthy();
    });

    it('reads recruiting the way TurnEngine.tryWildRecruit does', () => {
        for (const species of index.species.filter(s => s.foundIn.length > 0).slice(0, 80)) {
            const info = getPMDSpecies(species.name)!;
            const bst = Object.values(info.baseStats).reduce((sum, value) => sum + value, 0);
            const data = recruitBase(info.id, bst, PMD_RECRUIT_DATA, { hasPrevo: info.hasPrevo });
            expect(species.recruit.baseRate, species.name).toBe(data.baseRate);
            expect(species.recruitLine).toBe(recruitText(species.recruit));
        }
        const pikachu = index.speciesByName.get('Pikachu')!.recruit;
        expect(pikachu.recruitable).toBe(true);
        expect(recruitText(pikachu)).toContain(percentText(pikachu.baseRate));
    });

    it('names the other ways in: bosses, the raid, the Pit, the pond and the partners', () => {
        const mewtwo = index.speciesByName.get('Mewtwo')!;
        expect(mewtwo.other.map(source => source.kind)).toEqual(expect.arrayContaining(['boss', 'raid']));
        for (const week of RAID_SCHEDULE) {
            expect(index.speciesByName.get(week.boss)?.other.some(source => source.kind === 'raid'), week.boss).toBe(true);
        }
        for (const def of DUNGEON_REGISTRY) {
            expect(index.speciesByName.get(def.boss.species)?.other.some(source => source.kind === 'boss' && source.dungeonId === def.id), def.id).toBe(true);
        }
        const fished = FISHING_POOLS.common[0];
        expect(index.speciesByName.get(fished.species)?.otherLines.some(line => line.startsWith('Caught at Whiscash Pond'))).toBe(true);
        expect(index.species.some(species => species.other.some(source => source.kind === 'pit'))).toBe(true);
        expect(index.speciesByName.get('Pikachu')?.other.some(source => source.kind === 'partner')).toBe(true);
    });

    it('says a trial’s floor in the main quest’s order, and only some days in the order of the day (doc 106 §7)', () => {
        // A copy each time: `liveSpawnIndex` keeps one index per tables object
        const pitLines = () => new Map(liveSpawnIndex({ ...DUNGEON_SPAWN_TABLES }).species.flatMap(({ name, other, otherLines, otherShort }) => {
            const at = other.findIndex(source => source.kind === 'pit');
            return at < 0 ? [] : [[name, [otherLines[at], otherShort[at]]] as const];
        }));
        const pitOrder: { enabled: boolean } = BALANCE.pitOrder;
        const shipped = pitOrder.enabled;
        try {
            pitOrder.enabled = false;
            const fixed = pitLines();
            expect(fixed.get('Lugia')).toEqual(['A shiny prize of the Pit of 104 Trials: the trial on floor 50 and every lap after.', 'Pit of 104 Trials, floor 50']);
            expect(fixed.size).toBe(52);

            pitOrder.enabled = true;
            const daily = pitLines();
            const alone = DUNGEON_REGISTRY.filter(def => (def.boss.count ?? 1) <= 1).map(def => def.boss.species);
            expect([...daily.keys()].sort()).toEqual([...new Set(alone)].sort());
            expect(daily.size).toBe(102);
            for (const lines of daily.values()) expect(lines).toEqual(['Guards a trial of the Pit on some days.', 'Pit of 104 Trials, some days']);
        } finally {
            pitOrder.enabled = shipped;
        }
    });

    it('says each other way in again in a Pokédex row’s few words', () => {
        for (const species of index.species) {
            expect(species.otherShort, species.name).toEqual(species.other.map(otherSourceShort));
        }
        const mewtwo = index.speciesByName.get('Mewtwo')!;
        const lair = DUNGEON_REGISTRY.find(def => def.boss.species === 'Mewtwo')!;
        expect(mewtwo.otherShort).toContain(`Boss of ${lair.displayName}`);
        expect(mewtwo.otherShort).toContain('Weekly raid');
        expect(index.speciesByName.get('Pikachu')!.otherShort).toContain('Partner choice');
        expect(index.speciesByName.get(FISHING_POOLS.common[0].species)!.otherShort).toContain('Whiscash Pond (common)');
    });
});

describe('each Pokémon’s Friend Area (#6139: which one to buy before recruiting)', () => {
    it('is the area the game houses it in, by the zone registry’s name, at the Wares’ price', () => {
        for (const species of index.species) {
            // `habitatOf` only falls back for a slug `friendAreaFor` never gives: equal means no row hit the fallback.
            expect(species.friendArea.slug, species.name).toBe(friendAreaFor(species.name));
            expect(species.friendArea.name, species.name)
                .toBe(ZONE_REGISTRY.find(zone => zone.slug === species.friendArea.slug)!.name);
            expect(species.friendArea.price, species.name).toBe(friendAreaPrice(species.friendArea.slug));
        }
        // A regional form lives with its base form.
        expect(index.speciesByName.get('Linoone-Galar')!.friendArea).toEqual(index.speciesByName.get('Linoone')!.friendArea);
    });

    it('marks a starter only where the index already offers it as a partner', () => {
        for (const species of index.species) {
            expect(species.starter, species.name).toBe(species.other.some(source => source.kind === 'partner'));
        }
        expect(index.speciesByName.get('Pikachu')!.starter).toBe(true);
        expect(index.speciesByName.get('Gabite')!.starter).toBe(false);
    });
});

describe('the Pokédex by generation', () => {
    const dex = pmdGenerations.get(9);

    it('holds every generation’s range to the dex’s own generation of each species, end to end', () => {
        DEX_GENERATIONS.forEach((generation, i) => {
            expect(generation.gen).toBe(i + 1);
            expect(generation.from).toBe(i === 0 ? 1 : DEX_GENERATIONS[i - 1].to + 1);
        });
        let last = 0;
        for (const species of dex.species) {
            if (species.forme || species.num <= 0) continue;
            last = Math.max(last, species.num);
            const generation = DEX_GENERATIONS.find(g => species.num >= g.from && species.num <= g.to);
            expect(generation?.gen, species.name).toBe(species.gen);
        }
        expect(DEX_GENERATIONS.at(-1)!.to).toBe(last);
        expect(generationLabel(DEX_GENERATIONS[0])).toBe('Generation 1 (Kanto), No. 1–151');
    });

    it('splits the index into generations with no Pokémon left out or listed twice', () => {
        const pages = DEX_GENERATIONS.map(generation => speciesOfGeneration(index, generation));
        expect(pages.flat().map(species => species.name)).toEqual(index.species.map(species => species.name));
        expect(pages[0][0].name).toBe('Bulbasaur');
        expect(pages[0].at(-1)!.name).toBe('Mew');
    });

    it('says a place the way the static page does: dungeon, tier, share and floors', () => {
        const { dungeonId, row } = index.speciesByName.get('Gabite')!.foundIn[0];
        const name = index.dungeonById.get(dungeonId)!.name;
        expect(placeText(name, row)).toBe(`${name} (${TIER_WORDS[row.tier].toLowerCase()}, ${percentText(row.share)}, ${floorsText(row, true)})`);
    });
});

describe('how to reach a dungeon', () => {
    it('holds each English region name to en.json', () => {
        expect(Object.keys(REGION_NAMES).sort()).toEqual(REGIONS.map(region => region.id).sort());
        for (const region of REGIONS) expect(REGION_NAMES[region.id], region.id).toBe(enText(`${region.keyBase}.name`));
    });

    it('says where each dungeon is and what opens it', () => {
        expect(reachText('tiny-woods')).toBe('In Hometown Wilds. Open from the start.');
        expect(reachText('frosty-forest')).toBe('In Hometown Wilds. Opens after clearing Tiny Woods.');
        for (const dungeon of index.dungeons) {
            expect(dungeon.reach, dungeon.id).toMatch(/^In .+\. (Open from the start|Opens after .+)\.$/);
            expect(dungeon.reach).not.toMatch(/undefined|\(\)/);
        }
    });

    it('brackets a nested group and says a repeated clause once', () => {
        expect(gateClause({ kind: 'any', of: [
            { kind: 'all', of: [{ kind: 'cleared', dungeonId: 'tiny-woods' }, { kind: 'cleared', dungeonId: 'mt-steel' }] },
            { kind: 'rank', tier: 2 },
        ] })).toBe('(clearing Tiny Woods and clearing Mt. Steel) or reaching Bronze rank');
        expect(gateClause({ kind: 'all', of: [{ kind: 'beat', beat: 'a' }, { kind: 'beat', beat: 'b' }] })).toBe('a story event');
    });
});

describe('regional forms (Discord #chat, 2026-12-06: "Galarian Linoone" found nothing)', () => {
    const names = regionalFormNames();

    it('takes every Alola, Galar, Hisui and Paldea forme, never a Totem or a battle state', () => {
        expect(names).toContain('Linoone-Galar');
        expect(names).toContain('Tauros-Paldea-Combat');
        expect(names).not.toContain('Raticate-Alola-Totem');
        expect(names).not.toContain('Darmanitan-Galar-Zen');
        // The Alola cap Pikachu is a costume, not an Alolan Pikachu.
        expect(names).not.toContain('Pikachu-Alola');
        expect(regionalForm('Pikachu-Alola')).toBeNull();
        expect(regionalForm('Tauros-Paldea-Combat')?.label).toBe('Paldean Tauros (Combat Breed)');
        expect(regionalForm('Linoone')).toBeNull();
    });

    it('travels from Minecraft as itself, every one of them', () => {
        for (const name of names) {
            const id = pmdGenerations.get(9).species.get(name)!.id;
            expect(catalogueToCobblemon(id)?.match, name).toBe('exact');
        }
    });

    it('keeps a way in from Minecraft, every one of them', () => {
        for (const name of names) {
            const row = index.speciesByName.get(name)!;
            expect(row.regional?.label, name).toBe(regionalForm(name)!.label);
            expect(row.other.filter(source => source.kind === 'travel'), name).toHaveLength(1);
        }
        // No other Pokémon travels as a form of its own.
        for (const row of index.species) {
            if (!row.regional) expect(row.other.some(source => source.kind === 'travel'), row.name).toBe(false);
        }
    });

    it('says "only from the Minecraft server" exactly when nothing else brings one', () => {
        const onlyText = (row: SpeciesSpawns) => row.otherLines.some(line => line.includes('only from the Minecraft server'));
        const onlyShort = (row: SpeciesSpawns) => row.otherShort.includes(TRAVEL_ONLY_SHORT);
        let only = 0;
        let also = 0;
        for (const row of index.species) {
            // A form of its own region's line (Ninetales-Alola) is evolved into at any Spring (#6340).
            const evolvedInto = row.family?.steps.some(step => step.to === row.name) ?? false;
            const alone = row.regional !== null && row.foundIn.length === 0 && !evolvedInto
                && row.other.every(source => source.kind === 'travel');
            expect(onlyText(row), row.name).toBe(alone);
            expect(onlyShort(row), row.name).toBe(alone);
            if (row.regional && !alone) {
                expect(row.otherShort, row.name).toContain('Also travels here from Minecraft');
                expect(row.otherLines.some(line => line.startsWith('Also travels here from the Minecraft server')), row.name).toBe(true);
                also++;
            }
            if (alone) only++;
        }
        // Today both kinds exist: forms evolved into at a Spring, and forms only Minecraft brings.
        expect(only).toBeGreaterThan(0);
        expect(also).toBeGreaterThan(0);
    });

    it('lists the dungeon of a form that spawns in foundIn, and then Minecraft is no longer the only way in', () => {
        // The live tables: every form a table spawns is found there.
        for (const [dungeonId, table] of Object.entries(DUNGEON_SPAWN_TABLES)) {
            for (const entry of table) {
                if (!regionalForm(entry.species) || entry.weight <= 0 || !getPMDSpriteInfo(entry.species).hasSprite) continue;
                const row = index.speciesByName.get(entry.species)!;
                expect(row.foundIn.map(place => place.dungeonId), `${dungeonId}: ${entry.species}`).toContain(dungeonId);
            }
        }
        // A table naming one, built here, so the rule is exercised before any real row does.
        // One that lives in no dungeon yet: wave 1 (#6340) gave the Alolan forms tables of their own.
        const form = names.find(name => getPMDSpriteInfo(name).hasSprite
            && index.speciesByName.get(name)!.foundIn.length === 0 && index.speciesByName.get(name)!.other.length === 1)!;
        const tables = { ...DUNGEON_SPAWN_TABLES, 'tiny-woods': [...DUNGEON_SPAWN_TABLES['tiny-woods'], { species: form, weight: 10 }] };
        const built = buildSpawnIndex({ tables, names: { es: SPECIES_NAMES_ES, ja: SPECIES_NAMES_JA }, fishing: FISHING_POOLS });
        const row = built.speciesByName.get(form)!;
        expect(row.foundIn.map(place => place.dungeonId), form).toEqual(['tiny-woods']);
        expect(row.other, form).toEqual([{ kind: 'travel', only: false }]);
        expect(row.otherShort, form).toEqual(['Also travels here from Minecraft']);
        expect(index.speciesByName.get(form)!.otherShort, form).toEqual([TRAVEL_ONLY_SHORT]);
    });

    it('is evolved into at the town’s Spring only from a regional form of the same region, and at its own region’s Spring', () => {
        for (const species of pmdGenerations.get(9).species) {
            for (const target of evolutionTargets(species.name)) {
                const into = regionalForm(target.toSpecies);
                if (into) expect(regionalForm(species.name)?.region, `${species.name} → ${target.toSpecies}`).toBe(into.region);
            }
        }
        // Every regional evolution has a Spring now, so none is missing from a row.
        for (const row of index.species) expect(row.evolvesElsewhere, row.name).toEqual([]);
        const raichu = index.speciesByName.get('Raichu-Alola')!;
        expect(raichu.other).toEqual([{ kind: 'travel', only: false }, { kind: 'spring', from: 'Pikachu', regionId: 'the-sealed-coast' }]);
        expect(raichu.otherShort).toEqual(['Also travels here from Minecraft', 'Evolves at the Saltlight Spring']);
        expect(raichu.otherLines[1]).toBe('Evolves from Pikachu at the Luminous Spring at Saltlight, in The Sealed Coast.');
        expect(evolutionShort(index.speciesByName.get('Cubone')!)).toEqual([
            'Into Marowak at level 28',
            'Into Marowak-Alola at level 28 at the Luminous Spring in The Sealed Coast',
        ]);
        // Owner 2026-12-10 (#6340): a regional form's own line is a usual edge, open at every Spring.
        expect(evolutionShort(index.speciesByName.get('Zigzagoon-Galar')!)).toEqual(['Into Linoone-Galar at level 20']);
        expect(evolutionShort(index.speciesByName.get('Linoone-Galar')!)).toEqual([
            'From Zigzagoon-Galar at level 20',
            'Into Obstagoon at level 35',
        ]);
        expect(index.speciesByName.get('Vulpix-Alola')!.evolvesElsewhere).toEqual([]);
        expect(index.speciesByName.get('Cubone')!.family?.steps.filter(step => step.from === 'Cubone').map(step => step.to))
            .toEqual(['Marowak', 'Marowak-Alola']);
        // Evolved into at any Spring, so Minecraft is not its only way in; nor is its pre-evolution's,
        // which lives in Mt. Faraway since wave 1 (#6340).
        expect(index.speciesByName.get('Ninetales-Alola')!.other).toEqual([{ kind: 'travel', only: false }]);
        expect(index.speciesByName.get('Vulpix-Alola')!.other).toEqual([{ kind: 'travel', only: false }]);
    });

    it('is found the way players say it, and the way each language names it', () => {
        for (const query of ['Galarian Linoone', 'galar linoone', 'Linoone-Galar', 'Linoone de Galar', 'マッスグマ（ガラル']) {
            expect(searchSpecies(index, query)[0]?.name, query).toBe('Linoone-Galar');
        }
        expect(searchSpecies(index, 'Linoone').map(s => s.name)).toEqual(['Linoone', 'Linoone-Galar']);
        const hoenn = speciesOfGeneration(index, DEX_GENERATIONS[2]).map(s => s.name);
        expect(hoenn.indexOf('Linoone-Galar')).toBe(hoenn.indexOf('Linoone') + 1);
    });
});

describe('how each Pokémon evolves, on its Pokédex row', () => {
    it('says what it evolves from and into, and what each step takes', () => {
        expect(evolutionShort(index.speciesByName.get('Haunter')!)).toEqual(['From Gastly at level 25', 'Into Gengar with a Link Cable']);
        expect(evolutionShort(index.speciesByName.get('Golbat')!)).toContain('Into Crobat at IQ 200');
        expect(evolutionShort(index.speciesByName.get('Eevee')!)).toContain('Into Sylveon with a Luminous Ribbon');
        expect(evolutionShort(index.speciesByName.get('Farfetch’d')!)).toEqual([]);
    });
});
