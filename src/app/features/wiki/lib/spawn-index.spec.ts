import { RAID_SCHEDULE } from '@singularity/pmd-contracts';
import { DUNGEON_SPAWN_TABLES } from '../../dungeon/config/dungeon-spawn-tables.generated';
import { FISHING_POOLS } from '../../fishing/config/fishing-pools.generated';
import { wildlifeTiers } from '../../dungeon/lib/wildlife/wildlife-tiers';
import { PMD_RECRUIT_DATA } from '../../dungeon/lib/progression/pmd-recruit-data.generated';
import { recruitBase } from '../../dungeon/lib/progression/recruitment';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { REGIONS } from '../../../shared/config/regions/regions.config';
import { getPMDSpecies, getPMDSpriteInfo } from '../../../shared/lib/pokemon-data';
import { enText } from '../../../../testing/en-pack';
import { liveSpawnIndex } from '../spawn-finder/spawn-finder-data';
import { SPECIES_NAMES_ES, SPECIES_NAMES_JA } from './species-names.generated';
import { REGION_NAMES, gateClause, reachText, recruitText } from './spawn-index';
import { floorsText, percentText, searchKey, searchSpecies } from './spawn-words';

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
