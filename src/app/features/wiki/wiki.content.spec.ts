import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isVaultEligible, stallSlotsForTier } from '@singularity/pmd-contracts';
import { LibGamepadButton } from '@singularity/ngx-ui';
import {
    ABILITY_COUNTS, ABILITY_DECLINED, ABILITY_TABLE, abilityGapSentence, ACCURACY_STAGES,
    BLOCKED_MOVES, COLOSSEUM_BREAK_EVEN, COLOSSEUM_CARD_TABLE, COLOSSEUM_KIT_PIECES, COLOSSEUM_PAD_NAMES,
    COLOSSEUM_RUN_CEILING, COLOSSEUM_TOKEN_TABLE, COLOSSEUM_TURN_LIMIT, CRAFT_STATION_NAMES, CRAFT_STATION_TABLE, DUNGEON_SCALE_TABLE, FIRST_CLEAR_CAP,
    FOOD_TABLE, FURNITURE_SET_EFFECTS, FURNITURE_SET_NAMES, FURNITURE_SET_TABLE, HAUL_TABLE, HELD_TABLE,
    HUB_MENU_ROWS, IQ_COUNTS, IQ_TABLE, KEY_BOX_TABLE, iqGapSentence,
    MATERIAL_TABLE, MOVE_SUPPORT, RANK_BADGE_ART, RANK_BADGE_GLYPH, RANK_TABLE, REGION_TABLE, SEED_ORB_TABLE,
    SPECS_TABLE, STARTER_RECIPES, STATUS_TABLE, STONE_TABLE, THROWABLE_TM_TABLE, TOOL_TABLE, TRADE_NEVER,
    TRADE_YES, TRAP_TABLE_WIKI, TYPE_CHART, UNUSED_TOOLS, WIKI_CURATED, WIKI_SECTIONS, WONDER_TILE_TABLE,
    XRAY_ITEMS, ZOOM_ITEMS,
} from './wiki.content';
import { enNode, enText } from '../../../testing/en-pack';
import { CRAFT_RECIPES, CRAFT_STATIONS } from '../../shared/config/craft-recipes.config';
import { FURNITURE_SETS } from '../home/config/furniture-sets.config';
import { TRADE_CATEGORY_RULES } from '../../shared/lib/items/item-trade';
import { firstClearLevelCap } from '../dungeon/lib/progression/first-clear-cap';
import { calculatePMDDamage } from '../../shared/lib/pokemon-data/pmd-damage';
import { BALANCE } from '../../shared/config/balance.config';
import { ITEM_REGISTRY, canZoomDungeon, minimapRevealsFor } from '../../shared/config/item-registry';
import { RAID_DUNGEON_LEVEL, RAID_FLOORS, raidEnemyLevel, raidBossLevel } from '../../shared/config/raid-config';
import { bossDropItem } from '../../shared/lib/rank/rank-engine';
import { RANK_TIERS } from '../../shared/config/rank.config';
import { DUNGEON_REGISTRY, dungeonLevel } from '../../shared/config/dungeon-registry';
import { REGIONS, THREADS } from '../../shared/config/regions/regions.config';
import { TOWN_FEATURES } from '../../shared/config/town/town-features';
import { TRAP_DEFS } from '../../shared/config/trap-table';
import { PMD_ABILITY_EFFECTS } from '../../shared/lib/pokemon-data/pmd-ability-effects';
import { IQ_SKILLS } from '../../shared/lib/pokemon-data/pmd-iq';
import { STATUS_META } from '../dungeon/lib/turn-system/status-engine';
import { isMoveImplemented } from '../dungeon/lib/turn-system/move-support';
import { COLOSSEUM_ACTIONS, COLOSSEUM_VIEW_ACTIONS, DEFAULT_INPUT_BINDINGS } from '../../shared/config/input-bindings.config';
import { CONSUMABLE_IDS } from '../colosseum/lib/colosseum-consumables';
import { KIT_TEMPLATES } from '../colosseum/lib/colosseum-kit';
import { hopInBell } from '../colosseum/lib/colosseum-hop-in';
import { FINAL_BOUT, ladderRowFor } from '../colosseum/lib/colosseum-opponents';
import { prizeFor, runCeiling } from '../colosseum/lib/colosseum-army-run';
import { colosseumTurnLimit } from '../colosseum/lib/colosseum-sim';

const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const cwd = (): string => nodeProcess?.cwd() ?? '';

describe('player wiki reference integrity', () => {
    it('keeps every section addressable and every cited source present', () => {
        const ids = WIKI_SECTIONS.map(section => section.id);
        expect(new Set(ids).size).toBe(ids.length);
        for (const section of WIKI_SECTIONS) {
            expect(section.id).toMatch(/^[a-z]+(?:-[a-z]+)*$/);
            expect(section.summary.length, section.id).toBeGreaterThan(0);
            expect(section.topics.length).toBeGreaterThan(0);
            expect(section.sources.length).toBeGreaterThan(0);
            for (const source of section.sources) {
                expect(existsSync(join(cwd(), source)), source).toBe(true);
            }
            for (const topic of section.topics) {
                // No topic is a heading with nothing under it.
                const hasBody = !!(topic.paragraphs?.length || topic.bullets?.length
                    || topic.table || topic.extraTable || topic.links?.length
                    || topic.note || topic.difference);
                expect(hasBody, `${section.id} / ${topic.title}`).toBe(true);
                for (const table of [topic.table, topic.extraTable]) {
                    if (!table) continue;
                    expect(table.rows.length, table.caption).toBeGreaterThan(0);
                    for (const row of table.rows) {
                        expect(row.length, table.caption).toBe(table.headings.length);
                        for (const cell of row) {
                            expect(typeof cell, table.caption).toBe('string');
                        }
                    }
                }
                for (const link of topic.links ?? []) {
                    if (link.href.startsWith('/asset-attribution/')) {
                        expect(existsSync(join(cwd(), 'public', link.href)), link.href).toBe(true);
                    } else {
                        expect(new URL(link.href).protocol).toBe('https:');
                    }
                }
            }
        }
    });

    /**
     * The Link Box (owner, 2026-09-22). The wiki is where a player finds out
     * that linking costs something and where the item comes from, so the
     * paragraph naming it is pinned here — including the two halves a player
     * is most likely to be surprised by: one box per LINK (so a three-chain is
     * two) and breaking one for free.
     */
    it('tells the player what a link costs and where Link Boxes come from', () => {
        const party = WIKI_SECTIONS.find(section => section.id === 'party')!;
        const prose = party.topics
            .flatMap(topic => [...(topic.paragraphs ?? []), topic.difference ?? ''])
            .join(' ');
        expect(prose).toContain('Link Box');
        expect(prose).toContain('Kecleon');
        expect(prose).toMatch(/three-move chain is two/);
        expect(prose).toMatch(/Breaking a link gives nothing back and costs nothing/);
        // And the catalogue names it too, in the one table it belongs to.
        expect(KEY_BOX_TABLE.rows.map(row => row[0])).toContain('Link Box');
    });

    it('carries the sections the page header links to by name', () => {
        // wiki.component.html points at #gaps from the "how to read this" block.
        expect(WIKI_SECTIONS.map(s => s.id)).toContain('gaps');
    });

    it('separates remaining gaps from repeatable rewards and the actual fixed raid ramp', () => {
        const gaps = WIKI_SECTIONS.find(section => section.id === 'gaps')!;
        expect(gaps.title).toBe('Remaining gaps & differences');
        const prose = gaps.topics.flatMap(topic => topic.bullets ?? []).join(' ');
        // Revisits use the same repeatable boss-drop function, not first-clear rewards.
        for (const level of [5, 40, 90]) expect(bossDropItem(level, 0, false).qty).toBeGreaterThan(0);
        expect(prose).toContain('a boss can drop one only the first time it is beaten');
        expect(prose).toContain('Boss revisits award their normal consumable drops');
        expect(prose).not.toContain('Revisits pay nothing');
        expect(prose).toContain('gang-token progression system is not built');
        expect(raidEnemyLevel(1)).toBe(RAID_DUNGEON_LEVEL);
        expect(raidEnemyLevel(RAID_FLOORS)).toBeGreaterThan(raidEnemyLevel(1));
        expect(prose).toContain(`Enemies start at level ${raidEnemyLevel(1)}`);
        expect(prose).toContain(`across its ${RAID_FLOORS} floors`);
        expect(prose).toContain(`boss is level ${raidBossLevel()}`);
        expect(prose).not.toContain('flat level-');
        // A historical CDN audit is not a current registry-derived count.
        expect(prose).not.toContain('5 of the 465');
    });

    it('documents PMD factors and separates declared immunity from actual damage', () => {
        expect(TYPE_CHART.rows).toHaveLength(18);
        const electric = TYPE_CHART.rows.find(row => row[0] === 'Electric')!;
        expect(electric[1]).toContain('Water');
        expect(electric[4]).toContain('Ground');
        const ground = TYPE_CHART.rows.find(row => row[0] === 'Ground')!;
        expect(ground[3]).toContain('Flying');
        // If these are fixed in combat, the wiki's explicit limitation needs review.
        expect(calculatePMDDamage('Pikachu', 'Sandshrew', 'Thunder Shock').damage).toEqual([1, 1]);
        expect(calculatePMDDamage('Sandshrew', 'Pidgey', 'Earthquake').damage).toEqual([1, 1]);
    });

    it('retains the accuracy scale described by the worked example', () => {
        expect(ACCURACY_STAGES.rows).toHaveLength(21);
        expect(ACCURACY_STAGES.rows[10]).toEqual(['0', '×1']);
        expect(ACCURACY_STAGES.rows[12]).toEqual(['+2', '×1.25']);
    });
});

/**
 * The derived half. Every table below is generated from a registry the game
 * itself runs on, so these tests are not checking prose — they check that the
 * few things the wiki still has to KNOW (which traps do what, which abilities
 * and IQ skills are inert, which conditions do not exist) have not drifted
 * away from the registry they describe. A gap that gets built should turn one
 * of these red on the day it lands, which is the only reliable reminder.
 */
describe('player wiki derived tables', () => {
    /**
     * The wiki carries its own English names for the region and route ids
     * (the config holds i18n keys, and this page is not translated). A
     * region added to `regions.config.ts` without a name here would print
     * its slug, so the table's own row text is the assertion.
     */
    it('names every region and every lateral route the web declares', () => {
        expect(REGION_TABLE.rows).toHaveLength(REGIONS.length);
        for (const row of REGION_TABLE.rows) {
            expect(row[0]).not.toMatch(/^the-/);
            // "How you get there" is English, never a bare gate kind.
            expect(row[2], row[0]).not.toMatch(/^(region|token|key|beat|cleared|rank)$/);
            expect(row[3], row[0]).not.toMatch(/\bthe-[a-z-]+\b/);
        }
        // Every route is listed against exactly one region.
        const listed = REGION_TABLE.rows.flatMap(row => row[3] === '—' ? [] : row[3].split(', '));
        expect(listed).toHaveLength(THREADS.length);
        // …and every dungeon count adds up to the registry.
        const total = REGION_TABLE.rows.reduce((sum, row) => sum + Number(row[1]), 0);
        expect(total).toBe(DUNGEON_REGISTRY.length);
    });

    it('describes exactly the traps the trap table can lay', () => {
        const documented = Object.keys(WIKI_CURATED.trapEffects).sort();
        const shipped = TRAP_DEFS.map(def => def.type).sort();
        expect(documented).toEqual(shipped);
        expect(TRAP_TABLE_WIKI.rows).toHaveLength(TRAP_DEFS.length);
        for (const text of Object.values(WIKI_CURATED.trapEffects)) {
            expect(text.length).toBeGreaterThan(20);
        }
    });

    it('partitions every status across the Wonder Tile rule', () => {
        const cured = WONDER_TILE_TABLE.rows[0][1].split(', ').filter(Boolean);
        const kept = WONDER_TILE_TABLE.rows[1][1].split(', ').filter(Boolean);
        const labels = Object.values(STATUS_META).map(meta => meta.label);
        expect([...cured, ...kept].sort()).toEqual([...labels].sort());
    });

    it('lists every status the engine models, and no condition twice', () => {
        expect(STATUS_TABLE.rows).toHaveLength(Object.keys(STATUS_META).length);
        const labels = new Set(Object.values(STATUS_META).map(meta => meta.label));
        expect(STATUS_TABLE.rows.every(row => labels.has(row[0]))).toBe(true);
        // A condition that gets BUILT must leave the "not modelled" list.
        for (const missing of WIKI_CURATED.unmodelledStatuses) {
            expect(labels.has(missing), `${missing} now exists — update the wiki`).toBe(false);
        }
        expect(new Set(WIKI_CURATED.unmodelledStatuses).size)
            .toBe(WIKI_CURATED.unmodelledStatuses.length);
    });

    it('splits moves with the engine’s own check and explains every blocked one', () => {
        expect(MOVE_SUPPORT.total).toBeGreaterThan(800);
        expect(MOVE_SUPPORT.implemented).toBeLessThan(MOVE_SUPPORT.total);
        expect(MOVE_SUPPORT.statusImplemented).toBeLessThanOrEqual(MOVE_SUPPORT.statusTotal);
        // Every bucket the classifier can produce has a row in the table.
        for (const reason of MOVE_SUPPORT.blocked.keys()) {
            expect(WIKI_CURATED.blockedReasonOrder, reason).toContain(reason);
        }
        const listed = BLOCKED_MOVES.rows.flatMap(row => row[2].split(', '));
        expect(listed).toHaveLength(MOVE_SUPPORT.total - MOVE_SUPPORT.implemented);
        expect(new Set(listed).size).toBe(listed.length);
        for (const name of listed) {
            expect(isMoveImplemented(name), `${name} is implemented but listed as blocked`)
                .toBe(false);
        }
        // Counts in the table agree with the names beside them.
        for (const row of BLOCKED_MOVES.rows) {
            expect(Number(row[1]), row[0]).toBe(row[2].split(', ').length);
        }
    });

    it('marks an ability inert only while its mechanic really is none', () => {
        expect(ABILITY_TABLE.rows).toHaveLength(Object.keys(PMD_ABILITY_EFFECTS).length);
        for (const name of Object.keys(WIKI_CURATED.abilityHandledElsewhere)) {
            const effect = PMD_ABILITY_EFFECTS[name];
            expect(effect, `${name} left the ability table`).toBeDefined();
            expect(effect.mechanic.kind, `${name} gained a mechanic — update the wiki`)
                .toBe('none');
        }
        const inert = Object.values(PMD_ABILITY_EFFECTS).filter(
            e => e.mechanic.kind === 'none' && !WIKI_CURATED.abilityHandledElsewhere[e.name],
        );
        expect(ABILITY_COUNTS.inert).toBe(inert.length);
        expect(ABILITY_COUNTS.total).toBe(Object.keys(PMD_ABILITY_EFFECTS).length);
        const stated = ABILITY_TABLE.rows.filter(row => row[1] === 'Described only — no effect yet');
        expect(stated).toHaveLength(inert.length);
    });

    it('names only real IQ skills as inert or already covered, and never both', () => {
        expect(IQ_TABLE.rows).toHaveLength(IQ_SKILLS.length);
        const known = new Set(IQ_SKILLS.map(skill => skill.name));
        const inert = Object.keys(WIKI_CURATED.iqSkillsInert);
        const covered = Object.keys(WIKI_CURATED.iqSkillsAlreadyCovered);
        for (const name of [...inert, ...covered]) {
            expect(known.has(name), `${name} is not an IQ skill`).toBe(true);
        }
        // The two states are exclusive: "nothing to act on" and "the ally AI
        // already does it" cannot both be true of the same skill.
        for (const name of covered) {
            expect(inert, `${name} is listed twice`).not.toContain(name);
        }
        expect(IQ_COUNTS.total).toBe(IQ_SKILLS.length);
        expect(IQ_COUNTS.inert).toBe(inert.length);
        expect(IQ_COUNTS.alreadyCovered).toBe(covered.length);
        expect(IQ_COUNTS.inert).toBeLessThan(IQ_COUNTS.total);
        // No-Charger is wired (charge moves exist) — it must not drift back
        // onto either curated list without this going red first.
        expect(inert).not.toContain('No-Charger');
        expect(covered).not.toContain('No-Charger');
    });

    it('prints how the adapted IQ skills work here, on no other list', () => {
        const known = new Set(IQ_SKILLS.map(skill => skill.name));
        const adapted = Object.keys(WIKI_CURATED.iqSkillsAdapted);
        const elsewhere = [
            ...Object.keys(WIKI_CURATED.iqSkillsInert),
            ...Object.keys(WIKI_CURATED.iqSkillsAlreadyCovered),
        ];
        // The five that were inert until 2026-11-18 all do something now.
        expect([...adapted].sort()).toEqual(
            ['Collector', 'Escapist', 'Item Catcher', 'Item Master', 'Nature Gifter'],
        );
        expect(IQ_COUNTS.adapted).toBe(adapted.length);
        for (const name of adapted) {
            expect(known.has(name), `${name} is not an IQ skill`).toBe(true);
            expect(elsewhere, `${name} is listed twice`).not.toContain(name);
            const row = IQ_TABLE.rows.find(r => r[0] === name)!;
            expect(row[3]).toBe('Works — this game’s closest version');
            expect(row[4]).toBe(WIKI_CURATED.iqSkillsAdapted[name]);
        }
    });

    it('says every IQ skill works rather than "0 unlock" when none is inert', () => {
        const sentence = iqGapSentence();
        expect(sentence).toContain(String(IQ_COUNTS.total));
        if (IQ_COUNTS.inert === 0) {
            expect(sentence).toMatch(/every one of them does something/);
            expect(sentence).not.toMatch(/\b0 unlock\b/);
        } else {
            expect(sentence).toContain(String(IQ_COUNTS.inert));
        }
    });

    it('says "none are" rather than "0 are" when the gap closes', () => {
        // The count is now zero and the sentence still has to read like
        // English — but it is DERIVED, so the day an inert ability is added
        // the page goes back to naming the number on its own.
        const sentence = abilityGapSentence();
        expect(sentence).not.toMatch(/\b0 abilities\b/);
        expect(sentence).toContain(String(ABILITY_COUNTS.declined));
        if (ABILITY_COUNTS.inert === 0) {
            expect(sentence).toMatch(/Every one of them/);
        } else {
            expect(sentence).toContain(String(ABILITY_COUNTS.inert));
        }
    });

    it('prints a reason for every ability that does nothing on purpose', () => {
        const declined = Object.values(PMD_ABILITY_EFFECTS).filter(
            e => e.mechanic.kind === 'declined',
        );
        expect(ABILITY_COUNTS.declined).toBe(declined.length);
        expect(ABILITY_DECLINED.rows).toHaveLength(declined.length);
        // A reason is the whole value of the row — an empty or throwaway one
        // would make this indistinguishable from the inert list it replaced.
        for (const [name, reason] of ABILITY_DECLINED.rows) {
            expect(reason.length, name).toBeGreaterThan(30);
        }
        // Declined and inert are different states and must not be conflated:
        // nothing declined may be counted as a gap.
        const stated = ABILITY_TABLE.rows.filter(row => row[1] === 'Does nothing, on purpose');
        expect(stated).toHaveLength(declined.length);
    });

    it('builds the item catalogue from the registry and covers everything but furniture', () => {
        const names = new Set(Object.values(ITEM_REGISTRY).map(item => item.name));
        const catalogue = [
            FOOD_TABLE, SEED_ORB_TABLE, HELD_TABLE, STONE_TABLE, THROWABLE_TM_TABLE,
            // doc 30 §1.3.3–§1.3.4: the Key and the eight deposit boxes.
            KEY_BOX_TABLE,
            // doc 53 §1: crafting stock and tools, the Watering Can among them.
            MATERIAL_TABLE, TOOL_TABLE,
        ];
        const listed = catalogue.flatMap(table => table.rows.map(row => row[0]));
        for (const name of listed) expect(names.has(name), name).toBe(true);
        expect(new Set(listed).size, 'an item is listed in two catalogue tables').toBe(listed.length);
        const nonFurniture = Object.values(ITEM_REGISTRY).filter(i => i.category !== 'furniture');
        expect(listed).toHaveLength(nonFurniture.length);
        for (const table of catalogue) {
            for (const row of table.rows) expect(row[1].length, row[0]).toBeGreaterThan(5);
        }
    });

    it('files the Watering Can with the tools, not the held items (doc 53 §1.2)', () => {
        expect(TOOL_TABLE.rows.map(row => row[0])).toContain('Watering Can');
        expect(HELD_TABLE.rows.map(row => row[0])).not.toContain('Watering Can');
        expect(HELD_TABLE.caption).not.toMatch(/tool/i);
        expect(MATERIAL_TABLE.rows.length).toBeGreaterThan(0);
    });

    it('finds the Specs by the flags the engine gates on, not by id', () => {
        // Both pairs are found by `held` flags, so a rename is fine and a
        // REMOVED flag is what should go red: the prose around SPECS_TABLE
        // describes a gate that would no longer exist.
        expect(XRAY_ITEMS.length).toBeGreaterThan(0);
        expect(ZOOM_ITEMS.length).toBeGreaterThan(0);
        expect(SPECS_TABLE.rows).toHaveLength(XRAY_ITEMS.length + ZOOM_ITEMS.length);
        for (const item of XRAY_ITEMS) {
            const reveals: readonly string[] = minimapRevealsFor(item.id);
            expect(reveals.length, item.name).toBeGreaterThan(0);
            // Stairs and traps are deliberately not revealable — the wiki
            // explains why, and would be wrong the moment either appears.
            for (const kind of reveals) {
                expect(['items', 'foes'], item.name).toContain(kind);
            }
        }
        for (const item of ZOOM_ITEMS) {
            expect(canZoomDungeon(item.id), item.name).toBe(true);
        }
        // The gate itself: with the switch on, an empty hand cannot zoom.
        expect(canZoomDungeon(null)).toBe(!BALANCE.dungeonZoomRequiresSpecs);
        // And the bounds the prose quotes are the bounds the camera uses.
        expect(BALANCE.dungeonZoom.min).toBeLessThan(BALANCE.dungeonZoom.base);
        expect(BALANCE.dungeonZoom.max).toBeGreaterThan(BALANCE.dungeonZoom.base);
    });

    it('gives every town feature a player-facing name', () => {
        for (const feature of TOWN_FEATURES) {
            expect(WIKI_CURATED.townFeatureNames[feature.id], feature.id).toBeTruthy();
        }
    });

    it('reproduces the rank ladder row for row', () => {
        expect(RANK_TABLE.rows).toHaveLength(RANK_TIERS.length);
        expect(RANK_TABLE.rows.map(row => row[0])).toEqual(RANK_TIERS.map(tier => tier.name));
        expect(RANK_TABLE.rows[0][2]).toBe(String(RANK_TIERS[0].bagSlots));
    });

    it('states both storage limits: throwables per stack, base items in home storage by house tier', () => {
        const topic = WIKI_SECTIONS.find(section => section.id === 'items')!
            .topics.find(t => t.title === 'Storage limits');
        const text = (topic?.bullets ?? []).join(' ');
        // Every stackable throwable is named, and only those.
        const stacked = Object.values(ITEM_REGISTRY)
            .filter(item => item.category === 'throwable' && item.stackable)
            .map(item => item.name);
        expect(stacked.length).toBeGreaterThan(0);
        for (const name of stacked) expect(text).toContain(name);
        expect(text).toMatch(/one per stack/);
        // The home limit, read from BALANCE, tier by tier.
        expect(BALANCE.homeStorageStacksByTier).toEqual([500, 500, 1000, 2000, 2000]);
        expect(text).toContain(
            '500 at the Campsite, 500 at the Cabin, 1,000 at the House, 2,000 at the Extension, 2,000 at the Yard stacks',
        );
        expect(RANK_TABLE.headings[3]).toBe('Kangaskhan storage');
    });

    it('quotes the Trade Post\'s own stall-slot rule, not a client copy of it', () => {
        const stalls = RANK_TABLE.headings.indexOf('Trade Post stalls');
        expect(RANK_TABLE.rows.map(row => row[stalls]))
            .toEqual(RANK_TIERS.map(tier => String(stallSlotsForTier(tier.tier))));
        expect(RANK_TABLE.rows[0][stalls]).toBe('3');
        expect(RANK_TABLE.rows[RANK_TABLE.rows.length - 1][stalls]).toBe('10');
    });

    it('reads the dungeon-scale floor band from the floor ramp, same numbers as before', () => {
        for (const row of DUNGEON_SCALE_TABLE.rows) {
            const dl = dungeonLevel(Number(row[0].slice(1)));
            // What this column printed while it was a bare `Math.min(100, dl + span)`.
            const top = Math.min(100, dl + BALANCE.dungeonFloorLevelSpan);
            expect(row[3], row[0]).toBe(dl === top ? String(dl) : `${dl}–${top}`);
        }
    });
});

/**
 * The 2026-10-13 refresh: Zosma, player trade, crafting, the 3D home, the
 * first-clear cap and the town menu. Each test below holds a sentence the
 * page now says to the code or the string that makes it true, so the next
 * change to any of them turns this red instead of leaving the page behind.
 */
describe('player wiki, the 2026-10-13 refresh', () => {
    const section = (id: string) => WIKI_SECTIONS.find(s => s.id === id)!;
    const prose = (id: string): string => section(id).topics
        .flatMap(topic => [
            ...(topic.paragraphs ?? []), ...(topic.bullets ?? []),
            topic.note ?? '', topic.difference ?? '',
        ])
        .join(' ');
    const allProse = (): string => WIKI_SECTIONS.map(s => `${s.summary} ${prose(s.id)}`).join(' ');

    it('no longer says anything the 2026-09-29 → 10-12 landings made untrue', () => {
        const text = allProse();
        // Zosma has a relay; the party room still has none.
        expect(text).not.toMatch(/there is no game server in the middle/);
        // doc 39: the floor channel is sequenced, acked and resent.
        expect(text).not.toMatch(/still have no acknowledgement/);
        // doc 55: the host settles every strike, not only enemy turns.
        expect(text).not.toMatch(/Things that are yours alone — your recruits/);
        // #483: every dungeon.log key is in es and ja.
        expect(text).not.toMatch(/most of (its|them|their) lines? (have|are) not|still holding the English text/);
        // The garden reads the server's game day, and sleeping does not advance it.
        expect(text).not.toMatch(/local calendar day|one day ahead of the calendar/);
        // The Post's own stall table, not the old client copy.
        expect(text).not.toMatch(/one stall at Normal|twelve at Guildmaster/);
        // Home tables are playable (doc 59's `play` verb), and the Stadium dances together.
        expect(text).not.toMatch(/sitting down to play at it is not wired yet|nobody plays the chart with you/);
        // Badges: six tiers have art.
        expect(text).not.toMatch(/carries no (rank )?badge sprites/);
        // `audit:move-vfx`, 2026-10-13: 5 of 465 moves on the type stand-in, not four in ten.
        expect(text).not.toMatch(/four in ten moves/);
        // doc 51 §3 E: a party run brings each player's leader only.
        expect(text).not.toMatch(/parties stack in multiplayer/);
    });

    it('describes Zosma as the one relay, and keeps Team Talk in the party', () => {
        const text = prose('multiplayer');
        expect(text).toContain('Zosma');
        expect(text).toMatch(/Team Talk.*never leaves your party/);
        expect(text).toMatch(/Mute & hide/);
        expect(text).toContain(String(BALANCE.partyMaxPlayers));
        expect(section('multiplayer').topics.map(t => t.title)).toContain('Zosma, the public town');
    });

    it('names the town menu rows the menu actually has, in its order', () => {
        const source = readFileSync(
            join(cwd(), 'src/app/features/town/ui/hub-menu/hub-menu.component.ts'), 'utf-8',
        );
        // Read the initializer, allowing a readonly type annotation before
        // it. Type brackets are not the menu's value; row labels are strings.
        const initializer = /const\s+MAIN_ROWS\s*(?::[^=]+)?=\s*\[([^\]]+)\]/.exec(source)?.[1];
        expect(initializer, 'MAIN_ROWS moved — re-read the menu section').toBeDefined();
        const rows = [...(initializer ?? '').matchAll(/['"]([^'"]+)['"]/g)].map(match => match[1]);
        const label: Record<string, string> = {
            bag: 'story.hub_menu.bag', moves: 'story.hub_menu.moves', team: 'story.hub_menu.team',
            online: 'story.hub_menu.online', wiki: 'story.hub_menu.wiki', settings: 'story.hub_menu.settings',
        };
        // The handbook lists the ordinary town menu. Tutorial skip is an
        // owner-eligible context action, not a permanent ninth town row.
        // Prove its real runtime gate before excluding that one known row.
        expect(rows.filter(row => row === 'skip')).toHaveLength(1);
        expect(source).toMatch(/key\s*!==\s*['"]skip['"]\s*\|\|\s*this\.tutorialSkip\.eligible\(\)/);
        // Dev tools is the developer gate's row (DebugToolsService), never a
        // player's: prove that gate too before excluding it.
        expect(rows.filter(row => row === 'devTools')).toHaveLength(1);
        expect(source).toMatch(/key\s*!==\s*['"]devTools['"]\s*\|\|\s*this\.devTools\.canUseDevTools\(\)/);
        const ordinaryRows = rows.filter(row => row !== 'skip' && row !== 'devTools');
        expect(ordinaryRows).toEqual(Object.keys(label));
        expect(HUB_MENU_ROWS).toEqual(ordinaryRows.map(row => enText(label[row])));
    });

    it('splits the rank badges exactly as the ladder does', () => {
        expect([...RANK_BADGE_ART, ...RANK_BADGE_GLYPH].sort())
            .toEqual(RANK_TIERS.map(tier => tier.name).sort());
        const text = prose('rank');
        for (const name of RANK_BADGE_GLYPH) expect(text).toContain(name);
    });

    it('says the log is wholly translated only while every dungeon.log key really is', () => {
        const flat = (node: unknown, prefix = ''): string[] =>
            typeof node === 'object' && node !== null
                ? Object.entries(node).flatMap(([k, v]) => flat(v, `${prefix}${k}.`))
                : [prefix.slice(0, -1)];
        const pack = (lang: string) => JSON.parse(
            readFileSync(join(cwd(), `public/i18n/${lang}.json`), 'utf-8'),
        ) as { dungeon?: { log?: unknown } };
        const en = flat(enNode('dungeon.log'));
        expect(en.length).toBeGreaterThan(100);
        const untranslated = ['es', 'ja'].flatMap(lang => {
            const keys = new Set(flat(pack(lang).dungeon?.log));
            return en.filter(key => !keys.has(key));
        });
        expect(prose('floors')).toMatch(/written in English, Spanish and Japanese/);
        // A polish pass adds English rows only (owner, 2026-11-18), so the
        // page may claim the whole log only while the packs bear it out.
        if (untranslated.length > 0) {
            expect(prose('floors')).toMatch(/A line added since the last translation pass shows in English/);
        }
        expect(prose('floors')).not.toMatch(/Every line of the log is written/);
    });

    it('lists trade categories from the trade table, every category once', () => {
        expect(TRADE_YES.length + TRADE_NEVER.length).toBe(Object.keys(TRADE_CATEGORY_RULES).length);
        expect(TRADE_YES).toContain('crafting materials');
        expect(TRADE_NEVER.some(phrase => phrase.startsWith('tools'))).toBe(true);
        expect(prose('trading-rescues')).toContain(`up to ${BALANCE.trade.maxRows} different items`);
    });

    it('says "may be listed at the Post" only of what the Post will list', () => {
        const rows = [HELD_TABLE, STONE_TABLE, FOOD_TABLE, SEED_ORB_TABLE, THROWABLE_TM_TABLE, KEY_BOX_TABLE]
            .flatMap(table => table.rows);
        const byName = new Map(Object.values(ITEM_REGISTRY).map(item => [item.name, item.id]));
        for (const [name, line] of rows) {
            const listed = line.includes('May be listed at Pelipper');
            expect(listed, name).toBe(isVaultEligible(byName.get(name)!));
        }
        // Mega stones are progression-bound and never on the Post.
        expect(STONE_TABLE.rows.every(row => !row[1].includes('May be listed'))).toBe(true);
    });

    it('builds the crafting tables from the recipe registry', () => {
        expect(CRAFT_STATION_TABLE.rows).toHaveLength(CRAFT_STATIONS.length);
        const made = CRAFT_STATION_TABLE.rows.reduce((sum, row) => sum + Number(row[2]), 0);
        expect(made).toBe(CRAFT_RECIPES.length);
        for (const station of CRAFT_STATIONS) {
            expect(CRAFT_STATION_NAMES[station]).toBe(enText(`story.crafting.station.${station}`).replace("'", '’'));
        }
        expect(STARTER_RECIPES.length).toBeGreaterThan(0);
        for (const name of [...STARTER_RECIPES, ...UNUSED_TOOLS]) expect(name, name).not.toMatch(/_/);
        for (const row of HAUL_TABLE.rows) {
            for (const cell of row) expect(cell, row[0]).not.toMatch(/_/);
        }
        expect(HAUL_TABLE.rows).toHaveLength(Object.keys(BALANCE.crafting.haul.table).length);
    });

    it('names each furniture set and its effect as the game does', () => {
        expect(FURNITURE_SET_TABLE.rows).toHaveLength(FURNITURE_SETS.length);
        for (const set of FURNITURE_SETS) {
            expect(FURNITURE_SET_NAMES[set.id]).toBe(enText(set.nameKey));
            expect(FURNITURE_SET_EFFECTS[set.id]).toBe(enText(set.effectKey));
        }
        for (const row of FURNITURE_SET_TABLE.rows) expect(row[1], row[0]).not.toMatch(/_/);
    });

    it('finds the first-clear cap where the cap itself starts', () => {
        expect(FIRST_CLEAR_CAP.count).toBeGreaterThan(0);
        expect(FIRST_CLEAR_CAP.firstLevel).toBeGreaterThanOrEqual(BALANCE.firstClearCapMinRecommendedLevel);
        const first = FIRST_CLEAR_CAP.first!;
        const before = DUNGEON_REGISTRY.find(def => def.index === first.index - 1);
        if (before) expect(firstClearLevelCap(before, { kind: 'expedition', cleared: false })).toBeNull();
        expect(prose('exploring')).toContain(first.displayName);
    });

    it('opens with at least ten player questions, each one a question', () => {
        expect(WIKI_SECTIONS[0].id).toBe('questions');
        expect(section('questions').topics.length).toBeGreaterThanOrEqual(10);
        for (const topic of section('questions').topics) expect(topic.title).toMatch(/\?$/);
    });
});


describe('Journal co-op rules', () => {
    it('documents actual danger-scoped rounds and per-player timeout without inventing server authority', () => {
        const multiplayer = WIKI_SECTIONS.find(section => section.id === 'multiplayer')!;
        const rules = multiplayer.topics.find(topic => topic.title === 'Co-op turns')!;
        expect(rules.paragraphs?.join(' ')).toContain('within 5 tiles');
        expect(rules.paragraphs?.join(' ')).toContain(`${BALANCE.coopTurnTimeoutMs / 1000}-second clock`);
        expect(rules.paragraphs?.join(' ')).toContain('Cutscene readers are exempt');
        expect(rules.paragraphs?.join(' ')).toContain('at least two players');
        expect(multiplayer.sources).toContain('docs/design/10-multiplayer.md');
    });
});

/**
 * The Colosseum manual (doc 64 §10.6): every number is read from
 * `BALANCE.colosseum` or the run core, and the few English names this page
 * cannot import are fenced against the source they copy.
 */
describe('Marowak’s Colosseum manual', () => {
    const C = BALANCE.colosseum;
    const section = WIKI_SECTIONS.find(s => s.id === 'colosseum')!;
    const prose = (): string => section.topics
        .flatMap(topic => [...(topic.paragraphs ?? []), ...(topic.bullets ?? []), topic.note ?? '', topic.difference ?? ''])
        .join(' ');

    it('is a section of its own, with the topics the brief asks for', () => {
        expect(section).toBeDefined();
        const titles = section.topics.map(t => t.title).join(' | ');
        for (const word of ['run', 'card', 'army', 'Placing', 'control', 'Kit', 'Seeds and orbs', 'Prizes']) expect(titles).toContain(word);
    });

    it('names the run’s numbers from BALANCE', () => {
        const text = prose();
        expect(text).toContain(`Entry costs ${C.entryFee.toLocaleString('en')} Poké`);
        expect(text).toContain(`card of ${C.bouts} bouts`);
        expect(text).toContain(`You have ${C.hearts} hearts`);
        expect(text).toContain(`from 1 to ${C.teamCap}`);
        expect(text).toContain(`${C.dailyNetWinCap.toLocaleString('en')} Poké a game day`);
        expect(text).toContain(`${COLOSSEUM_RUN_CEILING.toLocaleString('en')} P`);
        expect(text).toContain(`${C.itemsPerBout} a bout`);
        expect(text).toContain(`${C.hopInPerRun} hop-ins a run`);
        expect(text).toContain(`Your kit holds ${C.kitSlots} pieces`);
    });

    it('agrees with the run core on the ceiling, the break-even and the turn limit', () => {
        expect(COLOSSEUM_RUN_CEILING).toBe(runCeiling());
        expect(COLOSSEUM_TURN_LIMIT).toBe(colosseumTurnLimit(C.teamCap * 2));
        let purse = 0;
        let won: number | null = null;
        for (let bout = 0; bout < FINAL_BOUT && won === null; bout++) {
            purse += prizeFor(bout);
            if (purse > C.entryFee) won = bout + 1;
        }
        expect(COLOSSEUM_BREAK_EVEN).toBe(won);
    });

    it('lays the card out bout by bout, with the hop-in bell the run core rings', () => {
        expect(COLOSSEUM_CARD_TABLE.rows).toHaveLength(C.bouts);
        expect(COLOSSEUM_CARD_TABLE.rows[FINAL_BOUT]![0]).toBe('The Final');
        const seeds = Array.from({ length: 40 }, (_, i) => i * 7919 + 1);
        COLOSSEUM_CARD_TABLE.rows.forEach((row, bout) => {
            const bells = seeds.map(seed => hopInBell(seed, ladderRowFor(bout)));
            const cell = row[6];
            if (cell === 'never') expect(bells.every(b => b === null)).toBe(true);
            else if (cell === 'always') expect(bells.every(b => b !== null)).toBe(true);
            else expect(bells.some(b => b !== null) && bells.some(b => b === null)).toBe(true);
            expect(row[5]).toBe(`${C.pits[bout]![0]} × ${C.pits[bout]![1]}`);
        });
    });

    it('describes every kit piece, by the name the game gives it', () => {
        expect(Object.keys(COLOSSEUM_KIT_PIECES).sort()).toEqual(KIT_TEMPLATES.map(t => t.id).sort());
        for (const [id, piece] of Object.entries(COLOSSEUM_KIT_PIECES)) {
            // The type items and the TM are named per piece in the game.
            if (id === 'typeBoost' || id === 'tm') continue;
            expect(piece.name, id).toBe(enText(`story.colosseum.piece.${id}.name`).replace("'", '’'));
        }
    });

    it('lists every seed and orb the run can hold', () => {
        expect(COLOSSEUM_TOKEN_TABLE.rows.map(row => row[0])).toEqual(
            CONSUMABLE_IDS.map(id => enText(`story.colosseum.consumable.${id}.name`)),
        );
    });

    it('names each Colosseum pad button as the pad prints it', () => {
        const padKey: Record<number, string> = {
            [LibGamepadButton.X]: 'x', [LibGamepadButton.Y]: 'y', [LibGamepadButton.LB]: 'lb',
            [LibGamepadButton.RB]: 'rb', [LibGamepadButton.START]: 'start', [LibGamepadButton.L3]: 'l3',
        };
        for (const action of [...COLOSSEUM_ACTIONS, ...COLOSSEUM_VIEW_ACTIONS]) {
            for (const button of DEFAULT_INPUT_BINDINGS[action].buttons) {
                expect(COLOSSEUM_PAD_NAMES[button], action).toBeDefined();
            }
        }
        for (const [button, name] of Object.entries(COLOSSEUM_PAD_NAMES)) {
            expect(enText(`story.controls.pad.${padKey[Number(button)]}`).toLowerCase()).toContain(name.toLowerCase());
        }
    });

    it('never shows odds or a multiplier for the Final bet (v2.1)', () => {
        expect(prose()).not.toMatch(/\bodds\b|multiplier/i);
    });
});
