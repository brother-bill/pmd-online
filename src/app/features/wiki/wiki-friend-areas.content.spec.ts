import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BALANCE } from '../../shared/config/balance.config';
import { CAMP_WARE_ID, groundShelf, waresCategory } from '../../shared/config/shops/shop.config';
import { CAMPS } from '../../shared/config/terrain-registry';
import { friendAreaFor } from '../../shared/config/zones/friend-area';
import { TYPE_FALLBACK_ZONE } from '../../shared/config/zones/friend-areas.config';
import { ZONE_REGISTRY } from '../../shared/config/zones/zone-registry.generated';
import {
    habitatOf, housingContext, mayJoinParty, planCampLedger, unaskedHomeless, type HousingEntry, type HousingProfile,
} from '../../shared/lib/camp-housing/camp-housing';
import { FRIEND_AREA_PRICE_TIER, FRIEND_AREA_SLUGS, friendAreaPrice } from '../../shared/lib/camp-housing/camps.config';
import { pmdGenerations } from '../../shared/lib/pokemon-data/pmd-generations';
import { WIKI_SECTIONS } from './wiki.content';
import type { WikiTopic } from './wiki.models';
import {
    FRIEND_AREAS_SECTION, FRIEND_AREAS_SECTION_ID, FRIEND_AREA_TABLE, FRIEND_AREA_TIER_TABLE, HOME_EXAMPLES,
    ORIGINAL_RESIDENTS, ORIGINAL_SPECIES, PRICE_TIERS, TYPE_HOME_TABLE, friendAreaName,
} from './wiki-friend-areas.content';

const topicText = (topic: WikiTopic): string =>
    [...(topic.paragraphs ?? []), ...(topic.bullets ?? []), topic.note ?? '', topic.difference ?? ''].join(' ');
const topic = (title: string): WikiTopic => FRIEND_AREAS_SECTION.topics.find(t => t.title === title)!;
const sectionText = (): string =>
    [FRIEND_AREAS_SECTION.summary, ...(FRIEND_AREAS_SECTION.inShort ?? []), ...FRIEND_AREAS_SECTION.topics.map(topicText)].join(' ');
const poke = (n: number): string => `${n.toLocaleString('en')} Poké`;
const zoneRow = (slug: string) => ZONE_REGISTRY.find(zone => zone.slug === slug);

/** A Pokémon resting in storage that joined by recruiting. */
const recruit = (id: string, species: string, recruitedAt = '2026-12-01T00:00:00Z') =>
    ({ id, species, partySlot: -1, origin: 'recruit', recruitedAt }) satisfies HousingEntry & { recruitedAt: string };

describe('wiki: Friend Areas (player report 2026-12-08)', () => {
    it('is on the page after Home, and linked from the feature list, Home and Recruiting', () => {
        const ids = WIKI_SECTIONS.map(s => s.id);
        expect(ids.indexOf(FRIEND_AREAS_SECTION_ID)).toBe(ids.indexOf('home') + 1);
        const linksTo = WIKI_SECTIONS
            .flatMap(s => s.topics.filter(t => t.links?.some(l => l.href === `/wiki#${FRIEND_AREAS_SECTION_ID}`)).map(t => `${s.id}/${t.title}`));
        expect(linksTo).toEqual(expect.arrayContaining(['features/Town and home', 'recruitment/Recruiting', 'home/Your base']));
    });

    it('keeps its summary inside the static page’s description bounds', () => {
        expect(FRIEND_AREAS_SECTION.summary.length).toBeGreaterThanOrEqual(70);
        expect(FRIEND_AREAS_SECTION.summary.length).toBeLessThanOrEqual(160);
    });

    it('never reads a Friend Area as the base camp, here or on the Home page', () => {
        const home = WIKI_SECTIONS.find(s => s.id === 'home')!.topics.find(t => t.title === 'Your base')!;
        expect(topicText(home)).toContain('A base camp is not a Friend Area.');
        expect(topicText(home)).toContain(`one of ${CAMPS.length} grounds`);
        expect(topicText(topic('What a Friend Area is'))).toContain('A Friend Area is not your base camp.');
        expect(topicText(topic('What a Friend Area is'))).toContain(`one of ${CAMPS.length},`);
        // No base camp is a Friend Area, and the other way round.
        for (const camp of CAMPS) expect(FRIEND_AREA_SLUGS).not.toContain(camp.id);
    });

    it('counts 57 Friend Areas, every one a friend area in the zone registry', () => {
        expect(FRIEND_AREA_SLUGS).toHaveLength(57);
        expect(topicText(topic('What a Friend Area is'))).toContain('There are 57 of them');
        for (const slug of FRIEND_AREA_SLUGS) expect(zoneRow(slug)?.kind).toBe('friend-area');
    });

    it('lists every area once, with its registry name and group and its own price', () => {
        expect(FRIEND_AREA_TABLE.rows).toHaveLength(FRIEND_AREA_SLUGS.length);
        FRIEND_AREA_SLUGS.forEach((slug, i) => {
            const [name, group, tier, price] = FRIEND_AREA_TABLE.rows[i];
            expect(name).toBe(zoneRow(slug)!.name);
            expect(group).toBe(zoneRow(slug)!.group);
            expect(tier.toLowerCase()).toBe(FRIEND_AREA_PRICE_TIER[slug]);
            expect(price).toBe(poke(friendAreaPrice(slug)));
        });
        expect(friendAreaName('mt-deepgreen')).toBe('Mt. Deepgreen');
    });

    it('states each price tier, cheapest first, with how many areas it holds', () => {
        expect(PRICE_TIERS).toEqual(['meadow', 'wild', 'remote', 'legendary']);
        expect(FRIEND_AREA_TIER_TABLE.rows.map(row => row.slice(0, 3))).toEqual([
            ['Meadow', poke(BALANCE.camps.price.meadow), '17'],
            ['Wild', poke(BALANCE.camps.price.wild), '21'],
            ['Remote', poke(BALANCE.camps.price.remote), '7'],
            ['Legendary', poke(BALANCE.camps.price.legendary), '12'],
        ]);
        const counts = FRIEND_AREA_TIER_TABLE.rows.map(row => Number(row[2]));
        expect(counts.reduce((a, b) => a + b, 0)).toBe(FRIEND_AREA_SLUGS.length);
        expect(topicText(topic('Where to buy one'))).toContain(`from ${poke(BALANCE.camps.price.meadow).replace(' Poké', '')} to ${BALANCE.camps.price.legendary.toLocaleString('en')} Poké`);
    });

    it('counts the original 386 in each area as friendAreaFor houses them, Unown in both chambers', () => {
        const byArea = new Map<string, Set<number>>();
        for (const species of pmdGenerations.get(9).species) {
            if (species.num < 1 || species.num > ORIGINAL_SPECIES) continue;
            const area = friendAreaFor(species.name);
            byArea.set(area, (byArea.get(area) ?? new Set()).add(species.num));
        }
        // The letters past N are cosmetic formes, which the dex does not list as species.
        byArea.set('aged-chamber-o', (byArea.get('aged-chamber-o') ?? new Set()).add(201));
        expect(friendAreaFor('Unown-O')).toBe('aged-chamber-o');
        expect(friendAreaFor('Unown')).toBe('aged-chamber-an');
        for (const slug of FRIEND_AREA_SLUGS) expect([slug, ORIGINAL_RESIDENTS.get(slug)]).toEqual([slug, byArea.get(slug)?.size ?? 0]);
        const total = [...ORIGINAL_RESIDENTS.values()].reduce((a, b) => a + b, 0);
        expect(total).toBe(ORIGINAL_SPECIES + 1);
        FRIEND_AREA_SLUGS.forEach((slug, i) => expect(FRIEND_AREA_TABLE.rows[i][4]).toBe(String(ORIGINAL_RESIDENTS.get(slug))));
    });

    it('holds the joining gate: recruited without a home, benched from joining, never from the party', () => {
        const owned: HousingProfile = { heroRosterId: 'hero', partnerRosterId: 'partner', storyFlags: {} };
        const context = housingContext(owned);
        // Recruited, resting in storage, its area not owned: it may not join.
        expect(mayJoinParty(recruit('r1', 'Pidgey'), context)).toBe(false);
        // Already in the party, its area not owned (an evolution moved it): it stays.
        expect(mayJoinParty({ ...recruit('r2', 'Pidgeot'), partySlot: 1 }, context)).toBe(true);
        // Once the area is owned, it may join.
        const bought = housingContext({ ...owned, storyFlags: { [`camp.owned.${habitatOf('Pidgey')}`]: true } });
        expect(mayJoinParty(recruit('r1', 'Pidgey'), bought)).toBe(true);
        expect(topicText(topic('Why a recruit needs one'))).toContain('cannot join your party until you buy its area');
        expect(topicText(topic('Why a recruit needs one'))).toContain('an evolution that moves it to another area never benches it');
    });

    it('houses the hero and the Partner, and grants their own areas for free', () => {
        const profile: HousingProfile = { heroRosterId: 'hero', partnerRosterId: 'partner', storyFlags: {} };
        const hero = { id: 'hero', species: 'Charmander', partySlot: -1, origin: 'quiz' };
        const partner = { id: 'partner', species: 'Squirtle', partySlot: -1, origin: 'partner' };
        expect(mayJoinParty(hero, housingContext(profile))).toBe(true);
        expect(mayJoinParty(partner, housingContext(profile))).toBe(true);
        expect(planCampLedger([hero, partner], profile).grant).toEqual(
            expect.arrayContaining([habitatOf('Charmander'), habitatOf('Squirtle')]));
        expect(topicText(topic('Why a recruit needs one'))).toContain('their own Friend Areas are yours for free');
    });

    it('says the newest homeless recruit asks first, as unaskedHomeless orders them', () => {
        const profile: HousingProfile = { storyFlags: {} };
        const older = recruit('old', 'Pidgey', '2026-12-01T00:00:00Z');
        const newer = recruit('new', 'Rattata', '2026-12-02T00:00:00Z');
        expect(unaskedHomeless([older, newer], profile).map(entry => entry.id)).toEqual(['new', 'old']);
        expect(unaskedHomeless([older, newer], { storyFlags: { 'camp.asked.new': true } }).map(entry => entry.id)).toEqual(['old']);
        expect(topicText(topic('How you find out'))).toContain('the newest recruit asks first');
    });

    it('says Sudowoodo’s Wares sells them, on the Friend Areas row that opens the shop list', () => {
        const row = groundShelf().find(entry => entry.itemKey === CAMP_WARE_ID)!;
        expect(row.name).toBe('Friend Areas');
        expect(row.buyPrice).toBe(BALANCE.camps.price[PRICE_TIERS[0]]);
        expect(waresCategory(CAMP_WARE_ID)).toBe('ground');
        const file = ['', 'apps/pmd-online/']
            .map(root => join(process.cwd(), `${root}src/app/features/town/ui/dialog/kecleon-shop-dialog/kecleon-shop-dialog.component.ts`))
            .find(existsSync)!;
        const source = readFileSync(file, 'utf-8');
        // Only the Wares counter stocks the ground shelf, and its Friend Areas row opens the list in shop mode.
        expect(source).toMatch(/this\.kind !== 'wares' \? \[\][\s\S]{0,120}: this\.view2d\.camp\(\) \? groundShelf\(\)[^:]*: groundShelf\(\)/);
        expect(source).toMatch(/entry\.itemKey === CAMP_WARE_ID\) \{\s*await this\.openFriendAreas\(\)/);
        expect(source).toMatch(/const data: FriendAreasData = \{ mode: 'shop' \}/);
        expect(topicText(topic('Where to buy one'))).toContain('Sudowoodo’s Wares');
        expect(topicText(topic('Where to buy one'))).toContain('The Friend Areas row');
        expect(topicText(topic('Where to buy one'))).toContain('from the Poké you carry, not from the bank');
    });

    it('holds each "which area" example to friendAreaFor', () => {
        const [mega, , base] = HOME_EXAMPLES.form;
        expect(friendAreaFor(mega)).toBe(friendAreaFor(base));
        const [later, family] = HOME_EXAMPLES.family;
        expect(pmdGenerations.get(9).species.get(later)!.num).toBeGreaterThan(ORIGINAL_SPECIES);
        expect(friendAreaFor(later)).toBe(friendAreaFor(family));
        const starter = pmdGenerations.get(9).species.get(HOME_EXAMPLES.type)!;
        expect(friendAreaFor(starter.name)).toBe(TYPE_FALLBACK_ZONE[starter.types[0]]);
        const [baby, grown] = HOME_EXAMPLES.baby;
        const babySpecies = pmdGenerations.get(9).species.get(baby)!;
        expect(friendAreaFor(baby)).toBe(TYPE_FALLBACK_ZONE[babySpecies.types[0]]);
        expect(friendAreaFor(baby)).not.toBe(friendAreaFor(grown));
        const text = topicText(topic('Which area a Pokémon needs'));
        expect(text).toContain(`${HOME_EXAMPLES.type} lives in ${friendAreaName(TYPE_FALLBACK_ZONE[starter.types[0]] as never)}`);
        expect(text).toContain(`${later} lives in ${friendAreaName(friendAreaFor(family) as never)}`);
    });

    it('maps each primary type to the area TYPE_FALLBACK_ZONE names', () => {
        expect(TYPE_HOME_TABLE.rows.length).toBe(18);
        for (const [type, area] of TYPE_HOME_TABLE.rows) {
            expect(area).toBe(friendAreaName(TYPE_FALLBACK_ZONE[type as keyof typeof TYPE_FALLBACK_ZONE] as never));
        }
    });

    it('draws BALANCE.camps.residentsShown residents on a visit, from the plot’s list', () => {
        expect(topicText(topic('Visiting'))).toContain(`The ${BALANCE.camps.residentsShown} newest are drawn on its map.`);
        const file = ['', 'apps/pmd-online/']
            .map(root => join(process.cwd(), `${root}src/app/features/home/scenes/plot.scene.ts`))
            .find(existsSync)!;
        expect(readFileSync(file, 'utf-8')).toMatch(/openDialog\(FRIEND_AREAS_DIALOG, \{[^}]*data: \{ mode: 'visit' \}/);
    });

    it('names no control', () => {
        expect(sectionText()).not.toMatch(/\b(press|click|tap|button|key)\b/i);
    });
});
