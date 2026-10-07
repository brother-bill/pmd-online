import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { stallSlotsForTier } from '@singularity/pmd-contracts';
import {
    ABILITY_COUNTS, ABILITY_DECLINED, ABILITY_TABLE, abilityGapSentence, ACCURACY_STAGES,
    BLOCKED_MOVES, DUNGEON_SCALE_TABLE, FOOD_TABLE, HELD_TABLE, IQ_COUNTS, IQ_TABLE, KEY_BOX_TABLE,
    MATERIAL_TABLE, MOVE_SUPPORT, RANK_TABLE, REGION_TABLE, SEED_ORB_TABLE,
    SPECS_TABLE, STATUS_TABLE, STONE_TABLE, THROWABLE_TM_TABLE, TOOL_TABLE, TRAP_TABLE_WIKI,
    TYPE_CHART, WIKI_CURATED, WIKI_SECTIONS, WONDER_TILE_TABLE, XRAY_ITEMS,
    ZOOM_ITEMS,
} from './wiki.content';
import { calculatePMDDamage } from '../../shared/lib/pokemon-data/pmd-damage';
import { BALANCE } from '../../shared/config/balance.config';
import { ITEM_REGISTRY, canZoomDungeon, minimapRevealsFor } from '../../shared/config/item-registry';
import { RANK_TIERS } from '../../shared/config/rank.config';
import { DUNGEON_REGISTRY, dungeonLevel } from '../../shared/config/dungeon-registry';
import { REGIONS, THREADS } from '../../shared/config/regions.config';
import { TOWN_FEATURES } from '../../shared/config/town-features';
import { TRAP_DEFS } from '../../shared/config/trap-table';
import { PMD_ABILITY_EFFECTS } from '../../shared/lib/pokemon-data/pmd-ability-effects';
import { IQ_SKILLS } from '../../shared/lib/pokemon-data/pmd-iq';
import { STATUS_META } from '../../shared/lib/dungeon/turn-system/status-engine';
import { isMoveImplemented } from '../../shared/lib/dungeon/turn-system/move-support';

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
