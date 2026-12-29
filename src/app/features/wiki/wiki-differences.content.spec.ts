import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MAX_PARTY_SLOT } from '../../core/services/save/party-slots';
import { BALANCE } from '../../shared/config/balance.config';
import { recruitLevelBand, wildRecruitChance } from '../dungeon/lib/progression/recruitment';
import { STATUS_META } from '../dungeon/lib/turn-system/status-engine';
import { applyCollapseItemLoss } from '../dungeon/scenes/expedition-settlement';
import { WIKI_SECTIONS } from './wiki.content';
import { DIFFERENCES_SECTION, DIFFERENCES_SECTION_ID, EXPLORERS_OF_SKY } from './wiki-differences.content';
import type { WikiText } from './wiki.models';

const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const appFile = (path: string): string => join(nodeProcess?.cwd() ?? '', path);
const DOC = appFile('docs/design/110-differences-from-the-originals.md');
const pack = (lang: string): Record<string, unknown> =>
    JSON.parse(readFileSync(appFile(`public/i18n/${lang}.json`), 'utf-8')) as Record<string, unknown>;
const en = pack('en');
const PACKS = [en, pack('es'), pack('ja')];

const lines: WikiText[] = DIFFERENCES_SECTION.topics.flatMap(topic => [...(topic.keyedBullets ?? [])]);

const at = (tree: unknown, path: string): unknown =>
    path.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], tree);
/** A key's row in one pack. */
function row(words: unknown, key: string): string {
    const found = at(words, key);
    return typeof found === 'string' ? found : '';
}
const holes = (text: string): string[] => [...text.matchAll(/{{(\w+)}}/g)].map(match => match[1]).sort();
const english = (key: string): string => {
    const line = lines.find(candidate => candidate.key === `story.wiki.differences.${key}`)!;
    return row(en, line.key).replace(/{{(\w+)}}/g, (_, name: string) => String(line.params?.[name]));
};

describe('wiki: differences from the original games (owner 2026-12-29)', () => {
    it('is a section of the page, with a summary the static page can use', () => {
        expect(WIKI_SECTIONS.map(section => section.id)).toContain(DIFFERENCES_SECTION_ID);
        expect(DIFFERENCES_SECTION.summary.length).toBeGreaterThanOrEqual(70);
        expect(DIFFERENCES_SECTION.summary.length).toBeLessThanOrEqual(160);
    });

    it('has every line once, in all three languages, each filled by its params alone', () => {
        expect(new Set(lines.map(line => line.key)).size).toBe(lines.length);
        for (const { key, params } of lines) {
            const given = Object.keys(params ?? {}).sort();
            for (const words of PACKS) expect(holes(row(words, key)), key).toEqual(given);
        }
        // And no line is left in a pack that the page does not show.
        const written = Object.entries(at(en, 'story.wiki.differences') as Record<string, Record<string, string>>).flatMap(([group, rows]) =>
            Object.keys(rows).map(name => `story.wiki.differences.${group}.${name}`));
        expect(written.sort()).toEqual(lines.map(line => line.key).sort());
    });

    it('names a real difference: a number of ours never equals the original’s', () => {
        const sky = EXPLORERS_OF_SKY;
        expect(MAX_PARTY_SLOT + 1).not.toBe(sky.teamSize);
        expect(BALANCE.leechSeedDamage).not.toBe(sky.leechSeed.hp);
        expect(BALANCE.screenTurns).toBeLessThan(sky.screenTurns.min);
        expect(BALANCE.reinforcementIntervalTurns).not.toBe(sky.spawnTurns);
        expect([BALANCE.damagingWeatherDamage, BALANCE.damagingWeatherTickEvery]).not.toEqual([sky.badWeather.hp, sky.badWeather.everyTurns]);
        for (const key of ['team.bow', 'growth.vitamins', 'bag.sitrus', 'bag.rocks', 'floor.spawns']) {
            const [ours, theirs] = english(key).match(/\d+/g)!;
            expect(ours, key).not.toBe(theirs);
        }
    });

    it('holds the lines with no number to the rule they describe', () => {
        // One major condition at a time.
        for (const status of ['sleep', 'poison', 'burn', 'paralysis', 'freeze'] as const) expect(STATUS_META[status].major).toBe(true);
        expect(STATUS_META.leechSeed.duration).toBeNull();
        // "about half" twice, "a share of max HP every turn", and all the Poké.
        expect(BALANCE.paralysisSkipChance).toBe(0.5);
        expect(BALANCE.infatuationSkipChance).toBe(0.5);
        expect(BALANCE.bindMaxHpFraction).toBeGreaterThan(0);
        expect(BALANCE.bindEveryTurns).toBe(1);
        expect(BALANCE.collapseMoneyLossPct).toBe(1);
        // Half of a stack, and a lone item.
        const cut = applyCollapseItemLoss([
            { itemId: 'oran_berry', qty: 10, stickyQty: 0 }, { itemId: 'reviver_seed', qty: 1, stickyQty: 0 },
        ]);
        expect(cut.inventory.map(entry => [entry.itemId, entry.qty])).toEqual([['oran_berry', 5]]);
        // The rank adds to the chance, and nothing asks whether you have the species.
        const chance = (rankBonus: number) => wildRecruitChance('unlisted', 300, 5, {}, {}, { rankBonus });
        expect(recruitLevelBand(5)).toBe(0);
        expect(chance(0.05)).toBeGreaterThan(chance(0));
    });
});

describe('doc 110, the full list', () => {
    it('is there, and every BALANCE row it cites exists', () => {
        expect(existsSync(DOC)).toBe(true);
        const cited = [...new Set([...readFileSync(DOC, 'utf-8').matchAll(/`BALANCE\.([\w.]+)`/g)].map(match => match[1]))];
        expect(cited.length).toBeGreaterThan(20);
        for (const path of cited) expect(at(BALANCE, path), `BALANCE.${path}`).toBeDefined();
    });
});
