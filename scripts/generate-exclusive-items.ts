/**
 * Generates `src/app/shared/config/exclusive-items/eos-exclusive-items.generated.ts`,
 * the source table of every Explorers of Sky exclusive item (doc 88 §2),
 * from the local wiki dump `docs/faq/eos-exclusive-items.wiki.json`
 * (`pnpm run fetch:exclusive-items` writes it; it is not committed).
 *
 *   pnpm run generate:exclusive-items             write the table
 *   pnpm run generate:exclusive-items -- --check  fail when it would change
 *
 * What it reads from each item page: the infobox (name, ROM id, rarity), the
 * "Item for" line (the type or the species the family is named for), the
 * compatible Pokémon, the Locations section (locked chamber floors, job
 * rewards, Treasure Boxes, the Swap Shop's inputs, eggs, Special Episodes)
 * and the one sentence saying what the item does in the bag. It keeps the
 * facts and never the wiki's wording: the effect sentence becomes an
 * `ExclusiveEffect`, and a sentence no rule matches becomes `unclassified`,
 * which the fidelity spec fails on. A page with no ROM id (the Kindle Scarf,
 * 2026-12-12) keeps `romId: null` and is listed in the audit; the table is
 * keyed by name.
 *
 * Stars come from the swap rule, not the wiki's rarity field: a found item
 * is 1★, a two-item swap 2★, a three-item or any-five swap 3★, and a
 * legendary's chamber item 3★. The wiki's field is wrong on a few pages (a
 * two-item swap marked 1★, a few left blank); `sourceRarity` keeps each
 * disagreement and the audit lists them.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type {
    EosType,
    ExclusiveCounterStatus,
    ExclusiveEffect,
    ExclusiveImmunity,
    ExclusiveWeather,
} from '../src/app/shared/config/exclusive-items/exclusive-effects.ts';
import type {
    EosExclusiveItem,
    ExclusiveGroup,
    ExclusiveSource,
} from '../src/app/shared/config/exclusive-items/exclusive-item-source.ts';
import { faqSourcePath } from './faq-source.ts';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');
export const GENERATED_PATH = 'src/app/shared/config/exclusive-items/eos-exclusive-items.generated.ts';

const TYPES: readonly EosType[] = [
    'Normal', 'Fire', 'Water', 'Grass', 'Electric', 'Ice', 'Fighting', 'Poison', 'Ground',
    'Flying', 'Psychic', 'Bug', 'Rock', 'Ghost', 'Dragon', 'Dark', 'Steel',
];

// ─── Wikitext helpers ──────────────────────────────────────────────────────

/** Link templates and wiki links to their visible text; bold and italics off. */
export function plain(text: string): string {
    return text
        .replace(/\{\{ExplorersOfSkyS?\|[^}|]*\|([^}]*)\}\}/g, '$1')
        .replace(/\{\{ExplorersOfSkyS?\|([^}]*)\}\}/g, '$1')
        .replace(/\[\[[^\]|]*\|([^\]]*)\]\]/g, '$1')
        .replace(/\[\[([^\]]*)\]\]/g, '$1')
        .replace(/'''?/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function field(text: string, name: string): string | undefined {
    return new RegExp(`\\|\\s*${name}\\s*=\\s*(.*)`).exec(text)?.[1]?.trim();
}

/** The text between `==Heading==` and the next level-2 heading. */
function section(text: string, heading: string): string {
    const start = text.indexOf(`==${heading}==`);
    if (start < 0) return '';
    const rest = text.slice(start + heading.length + 4);
    const end = rest.search(/\n==[^=]/);
    return end < 0 ? rest : rest.slice(0, end);
}

// ─── The effect sentence ───────────────────────────────────────────────────

const STAT: Readonly<Record<string, 'atk' | 'spAtk' | 'def' | 'spDef'>> = {
    'Attack': 'atk', 'Sp. Attack': 'spAtk', 'Special Attack': 'spAtk',
    'Defense': 'def', 'Sp. Defense': 'spDef', 'Special Defense': 'spDef',
};
const STAT_RE = '(Attack|Sp\\. Attack|Special Attack|Defense|Sp\\. Defense|Special Defense)';

const WEATHER: Readonly<Record<string, ExclusiveWeather>> = {
    clear: 'clear', sunny: 'sunny', rainy: 'rain', rain: 'rain', sandstorm: 'sandstorm', hail: 'hail',
    cloudy: 'cloudy', fog: 'fog', foggy: 'fog', snow: 'snow', snowy: 'snow',
};
const WEATHER_RE = '(?:when the weather is|during a) (Clear|Sunny|Rainy|Rain|Sandstorm|Hail|Cloudy|Fog|Foggy|Snow|Snowy)';

const COUNTER: Readonly<Record<string, ExclusiveCounterStatus>> = {
    'Confused': 'confusion', 'Cringe': 'cringe', 'Paralyzed': 'paralysis', 'Paralysis': 'paralysis',
    'Burned': 'burn', 'Frozen': 'freeze', 'Asleep': 'sleep', 'Poisoned': 'poison',
    'the Blinker status condition': 'blinker', 'Shadow Hold': 'shadowHold', 'Perish Song': 'perishSong',
    'Infatuated': 'infatuation', 'Constricted': 'constriction', 'a Nightmare': 'nightmare',
};

function weather(name: string): ExclusiveWeather {
    const found = WEATHER[name.toLowerCase()];
    if (!found) throw new Error(`unknown weather ${name}`);
    return found;
}

function eosType(name: string): EosType {
    if (!(TYPES as readonly string[]).includes(name)) throw new Error(`unknown type ${name}`);
    return name as EosType;
}

/** One sentence → one effect. Rules are tried in order; the first match wins. */
export function classifyEffect(raw: string): ExclusiveEffect {
    const s = raw.replace(/^When in the (Treasure Bag|Toolbox), (it will |it )?/, '').replace(/\.$/, '');
    let m: RegExpExecArray | null;

    if ((m = new RegExp(`^raises? the ${STAT_RE} of all compatible Pokémon by (\\d+), and their ${STAT_RE} by (\\d+)( each)?$`).exec(s))) {
        return { kind: 'statBoost', [STAT[m[1]!]!]: Number(m[2]), [STAT[m[3]!]!]: Number(m[4]) };
    }
    if ((m = new RegExp(`^raises? the ${STAT_RE} and ${STAT_RE} of all compatible Pokémon by (\\d+)( each)?$`).exec(s))) {
        return { kind: 'statBoost', [STAT[m[1]!]!]: Number(m[3]), [STAT[m[2]!]!]: Number(m[3]) };
    }
    if ((m = new RegExp(`^raises? the ${STAT_RE} of all compatible Pokémon by (\\d+)$`).exec(s))) {
        return { kind: 'statBoost', [STAT[m[1]!]!]: Number(m[2]) };
    }
    if ((m = /^raises? the HP of all compatible Pokémon by (\d+)$/.exec(s))) return { kind: 'maxHpBoost', amount: Number(m[1]) };
    if ((m = new RegExp(`^raises? the Movement Speed of all compatible Pokémon by 1 ${WEATHER_RE}$`).exec(s))) {
        return { kind: 'weatherSpeed', weather: weather(m[1]!) };
    }
    if ((m = new RegExp(`^raises? the Evasion of all compatible Pokémon by (\\d+) ${WEATHER_RE}$`).exec(s))) {
        return { kind: 'weatherEvasion', weather: weather(m[2]!), stages: Number(m[1]) };
    }
    if ((m = new RegExp(`^prevents compatible Pokémon from getting negative Status Conditions ${WEATHER_RE}$`).exec(s))) {
        return { kind: 'weatherStatusGuard', weather: weather(m[1]!) };
    }
    if ((m = new RegExp(`^all compatible Pokémon will be able to attack twice in one turn ${WEATHER_RE}$`).exec(s))
        || (m = new RegExp(`^compatible Pokémon will attack twice per turn ${WEATHER_RE}$`).exec(s))) {
        return { kind: 'weatherDoubleStrike', weather: weather(m[1]!) };
    }
    if ((m = /^prevents all compatible Pokémon from being damaged by (\w+)-type moves$/.exec(s))) {
        return { kind: 'typeGuard', type: eosType(m[1]!) };
    }
    if ((m = /^all damage done to compatible Pokémon by (\w+)-type moves will be converted into healing instead$/.exec(s))) {
        return { kind: 'typeAbsorb', type: eosType(m[1]!) };
    }
    if ((m = /^the (\w+)-type (?:and (\w+)-type )?moves of all compatible Pokémon will do more damage to (\w+)-types$/.exec(s))) {
        const moveTypes = [eosType(m[1]!), ...(m[2] ? [eosType(m[2])] : [])];
        return { kind: 'typeMatchupUp', moveTypes, targetType: eosType(m[3]!) };
    }
    if (/^the moves of all compatible Pokémon will bypass Reflect and Light Screen$/.test(s)) return { kind: 'pierceScreens' };
    if ((m = /^adds (\d+) PP to the moves of all compatible Pokémon$/.exec(s))) return { kind: 'ppBoost', amount: Number(m[1]) };
    if (/^all compatible Pokémon will not receive critical hits$/.test(s)) return { kind: 'critImmunity' };
    if ((m = /^(?:(male) |of the (opposite) gender )?enem(?:ies|y)(?: of the (opposite) gender)? that attack (?:all )?compatible Pokémon will sometimes (?:become |be )?(?:afflicted with )?(.+)$/.exec(s))) {
        const named = m[4]!.replace(/\{\{ExplorersOfSkyS?\|([^}]*)\}\}/g, '$1');
        if (/^have their moves sealed$/.test(named)) return { kind: 'counterStatus', statuses: ['sealed'] };
        const parts = named.split(/, or |, | or /).map(part => part.trim());
        const statuses = parts.map(part => COUNTER[part]);
        if (statuses.every(status => status !== undefined)) {
            const gender = m[1] ? 'male' as const : (m[2] || m[3]) ? 'opposite' as const : undefined;
            return { kind: 'counterStatus', statuses: statuses as ExclusiveCounterStatus[], ...(gender ? { gender } : {}) };
        }
    }
    if (/^all compatible Pokémon will become immune to status conditions$/.test(s)) return { kind: 'statusImmunity', statuses: ['all'] };
    if ((m = /^all compatible Pokémon (?:will be|become) immune to (?:being |becoming )?(Sleep|Paralysis|Confused|Frozen|Infatuated|Infatuation)$/.exec(s))) {
        const map: Record<string, ExclusiveImmunity> = {
            Sleep: 'sleep', Paralysis: 'paralysis', Confused: 'confusion', Frozen: 'freeze', Infatuated: 'infatuation', Infatuation: 'infatuation',
        };
        return { kind: 'statusImmunity', statuses: [map[m[1]!]!] };
    }
    if (/^compatible Pokémon become immune to having their moves disabled$/.test(s)) return { kind: 'statusImmunity', statuses: ['disable'] };
    if (/^all compatible Pokémon will be immune to having their moves sealed$/.test(s)) return { kind: 'statusImmunity', statuses: ['sealed'] };
    if ((m = new RegExp(`^all compatible Pokémon will become immune to status conditions ${WEATHER_RE}$`).exec(s))) {
        return { kind: 'weatherStatusImmunity', weather: weather(m[1]!) };
    }
    if (/^compatible Pokémon become immune to having their stats reduced$/.test(s)) return { kind: 'statDropImmunity' };
    if (/^all compatible Pokémon will recover HP twice as fast$/.test(s)) return { kind: 'regenScale', scalar: 2 };
    if (/^all compatible Pokémon will recover HP faster when walking in a dungeon$/.test(s)) return { kind: 'regenScale', scalar: 2, walking: true };
    if (/^all compatible Pokémon may have PP restored after taking damage$/.test(s)) return { kind: 'ppOnDamage' };
    if (/^all compatible Pokémon will sometimes have PP restored to one of their moves after taking damage$/.test(s)) return { kind: 'ppOnDamage', oneMove: true };
    if ((m = /^all compatible Pokémon will earn (\d+) Exp\. Points after taking damage$/.exec(s))) return { kind: 'xpOnDamage', amount: Number(m[1]) };
    if ((m = /^all compatible Pokémon will earn ([\d.]+) times as many Exp\. Points$/.exec(s))) return { kind: 'xpScale', scalar: Number(m[1]) };
    if (/^all compatible Pokémon will recieve extra Exp\. Points$/.test(s)) return { kind: 'xpScale', scalar: null };
    if (/^all compatible Pokémon will only take 1 damage from explosions$/.test(s)) return { kind: 'explosionGuard', mode: 'one' };
    if (/^(?:all compatible Pokémon will only take half damage from explosions and from using Selfdestruct)$/.test(s)) return { kind: 'explosionGuard', mode: 'half', selfDestruct: true };
    if (/^halve the damage done by explosions to all compatible Pokémon$/.test(s)) return { kind: 'explosionGuard', mode: 'half' };
    if (/^all compatible Pokémon will become immune to damage from the weather$/.test(s)) return { kind: 'weatherDamageImmunity' };
    if (/^all compatible Pokémon will reflect all of the damage they receive from physical moves back onto the attacker$/.test(s)) return { kind: 'physicalCounter', fraction: 1 };
    if ((m = /^all compatible Pokémon will reflect (\d+)\/(\d+) of the damage they receive from physical moves back onto the attacker$/.exec(s))) {
        return { kind: 'physicalCounter', fraction: Number(m[1]) / Number(m[2]) };
    }
    if (/^the moves of all compatible Pokémon will sometimes not consume PP when used$/.test(s)) return { kind: 'ppSaver' };
    if (/^enemy Pokémon have a higher chance to drop Treasure Boxes$/.test(s)) return { kind: 'boxDropUp' };
    if (/^enemy Pokémon have a higher chance to drop Poké$/.test(s)) return { kind: 'pokeDropUp' };
    if (/^thrown items will bounce off of all compatible Pokémon$/.test(s)) return { kind: 'thrownBounce' };
    if (/^(?:all compatible Pokémon will be protected from thrown items|protects all compatible Pokémon from thrown items)$/.test(s)) return { kind: 'thrownGuard' };
    if (/^the HP-draining moves of all compatible Pokémon will restore all of the damage dealt instead of half$/.test(s)) return { kind: 'drainFull' };
    if (/^Hidden Stairs will be more likely to spawn$/.test(s)) return { kind: 'hiddenStairsUp' };
    if (/^Kecleon Shops will be more likely to spawn$/.test(s)) return { kind: 'kecleonShopUp' };
    if ((m = /^compatible Pokémon will take (\d+)\/(\d+) damage from (physical|special) moves$/.exec(s))) {
        return { kind: 'damageTakenScale', category: m[3] as 'physical' | 'special', scalar: Number(m[1]) / Number(m[2]) };
    }
    if (/^all compatible Pokémon will sometimes be left with 1 HP after being hit with a fatal attack$/.test(s)) return { kind: 'endureChance' };
    if (/^all compatible Pokémon will sometimes warp to a different part of the floor if their HP is low$/.test(s)) return { kind: 'lowHpWarp' };
    if (/^all compatible Pokémon will gain the Long Toss status condition$/.test(s)) return { kind: 'longToss' };
    if (/^enemy Pokémon will use more PP when attacking compatible Pokémon$/.test(s)) return { kind: 'extraPpCost' };
    if (/^all compatible Pokémon will have their HP fully restored when entering a new floor of a dungeon$/.test(s)) return { kind: 'floorFullHeal' };
    if ((m = /^compatible Pokémon will recover (\d+) PP to each of their moves when reaching a new floor of a dungeon$/.exec(s))) return { kind: 'floorPpRestore', amount: Number(m[1]) };
    if ((m = /^compatible Pokémon will recover (\d+) HP per turn when standing on water$/.exec(s))) return { kind: 'waterRegen', amount: Number(m[1]) };
    if (/^status conditions will be removed from all compatible Pokémon when standing on water$/.test(s)) return { kind: 'waterCure' };
    if (/^the Movement Speed of enemies will sometimes go down by 1 if their attacks hit a compatible Pokémon$/.test(s)) return { kind: 'attackerSlow' };
    if (/^the moves and thrown items of compatible Pokémon will always pass through teammates without damaging them$/.test(s)) return { kind: 'allyPassThrough' };
    if (/^the Pokémon's Pickup ability will be more likely to activate$/.test(s)) return { kind: 'pickupUp' };
    if (/^eating Berries or Apples will recover some HP$/.test(s)) return { kind: 'berryHeal' };
    if (/^compatible Pokémon will reflect received status conditions back onto the attacker$/.test(s)) return { kind: 'statusReflect' };
    if (/^all compatible Pokémon will sometimes become Invisible when attacked$/.test(s)) return { kind: 'invisibleWhenHit' };
    if (/^sometimes raise the Movement Speed of all compatible Pokémon by 1 when attacked$/.test(s)) return { kind: 'speedUpWhenHit' };
    if ((m = /^all compatible Pokémon will inflict ([\d.]+) times the damage when attacking$/.exec(s))) return { kind: 'damageDealtScale', scalar: Number(m[1]) };
    if (/^stat-boosting moves used by compatible Pokémon will affect the rest of the party as well$/.test(s)) return { kind: 'statMovesShareParty' };
    if (/^the type of compatible Pokémon will change to one that resists the attacking move when hit$/.test(s)) return { kind: 'typeShiftResist' };
    if (/^enemy moves will sometimes be reflected off of compatible Pokémon$/.test(s)) return { kind: 'moveReflect' };
    if ((m = /^compatible Pokémon will absorb the Poisoned or Badly Poisoned statuses of their teammates to restore (\d+) of its own HP$/.exec(s))) {
        return { kind: 'absorbTeamPoison', heal: Number(m[1]) };
    }
    return { kind: 'unclassified', text: raw };
}

// ─── The wiki's slips ───────────────────────────────────────────────────────

/**
 * Pages whose compatible Pokémon name a wrong one: the Pokémon the page
 * lists, and the one the item is really for. Both are slips between two
 * alike names, and each left one Pokémon out of its own line's item. The
 * line's other items on the same wiki and Serebii's Swap Shop table
 * (https://www.serebii.net/dungeonsky/croagunk.shtml, read 2026-12-29) both
 * give the whole line (doc 88 §2.4).
 */
export const COMPATIBLE_CORRECTIONS: Readonly<Record<string, { readonly listed: string; readonly meant: string }>> = {
    'Impact Torc': { listed: 'Nidorino', meant: 'Nidorina' },
    'Hail Scarf': { listed: 'Snover', meant: 'Snorunt' },
};

/** The page's compatible Pokémon, its slip put right. Throws once the wiki has fixed the page, so the row above goes. */
export function correctedCompatible(name: string, compatible: readonly string[]): string[] {
    const slip = COMPATIBLE_CORRECTIONS[name];
    if (!slip) return [...compatible];
    if (!compatible.includes(slip.listed) || compatible.includes(slip.meant)) {
        throw new Error(`${name}: the page no longer lists ${slip.listed} for ${slip.meant}; drop its COMPATIBLE_CORRECTIONS row`);
    }
    return compatible.map(species => (species === slip.listed ? slip.meant : species));
}

// ─── One page → one row ────────────────────────────────────────────────────

/** The sentence that says what the item does: the first line naming the bag. */
function effectSentence(body: string): string | undefined {
    for (const line of body.split('\n')) {
        const text = plain(line);
        if (/^When in the (Treasure Bag|Toolbox)/.test(text)) return text;
    }
    return undefined;
}

export function parsePage(title: string, text: string): EosExclusiveItem | null {
    if (!text.includes('{{Explorers of Sky Exclusive Item Infobox')) return null; // a list page, not an item
    const id = field(text, 'id');
    const name = plain(field(text, 'name') ?? title.replace(/^[^:]*:/, ''));
    const body = text.slice(text.indexOf('}}') + 2);
    const sentence = effectSentence(body);
    if (!sentence) throw new Error(`${name}: no effect sentence`);

    const itemFor = /Item for: ([^\n<]*)/.exec(text)?.[1]?.replace(/\[CS:K\]|\[CR\]/g, '').trim() ?? '';
    const typeMatch = /^(\w+)-type Pokémon$/.exec(itemFor);
    const compatible = [...text.matchAll(/pokémon_\d+\s*=\s*(.+)/g)].map(match => plain(match[1]!));

    const locations = section(text, 'Locations');
    const locText = plain(locations.replace(/\{\{#invoke[\s\S]*?\}\}/g, ''));
    const sources: ExclusiveSource[] = [];
    for (const match of locations.matchAll(/location_\d+\s*=\s*(.+)\n\s*\|\s*floors_\d+\s*=\s*(.+)/g)) {
        sources.push({ kind: 'locked-chamber', dungeon: plain(match[1]!), floor: plain(match[2]!) });
    }
    if (sources.length > 0 && !/Key is required/.test(locText)) throw new Error(`${name}: a floor listed without a Key`);
    const job = /difficulty of at least (\d+) stars/.exec(locText);
    if (job) sources.push({ kind: 'job-reward', minDifficulty: Number(job[1]) });
    const any = /trading any (\w+) Exclusive Items/.exec(locText);
    if (any) {
        const count = { five: 5 }[any[1]!.toLowerCase()];
        if (!count) throw new Error(`${name}: swap of "${any[1]}"`);
        sources.push({ kind: 'swap-any', count });
    } else {
        const swap = /obtained by trading (.+?) at Croagunk's Swap Shop/.exec(locText);
        if (swap) {
            const inputs = swap[1]!.replace(/^an? /, '').split(/, and an? |, an? | and an? |, and |, | and /).map(part => part.replace(/^an? /, '').trim());
            sources.push({ kind: 'swap', inputs });
        }
    }
    const egg = /when an? (.+?) hatches from an Egg/.exec(locText);
    if (egg) sources.push({ kind: 'egg', species: egg[1]! });
    const episode = /Special Episode (.+?)\.?$/.exec(locText);
    if (episode) sources.push({ kind: 'special-episode', episode: episode[1]!.replace(/\.$/, '') });
    if (sources.length === 0 && /^===Treasure Boxes===/.test(locations.trim())) sources.push({ kind: 'treasure-box' });
    if (sources.length === 0) throw new Error(`${name}: no source in "${locText.slice(0, 120)}"`);

    const swapInputs = sources.find(source => source.kind === 'swap')?.inputs.length ?? 0;
    const chamber = sources.some(source => source.kind === 'locked-chamber');
    const group: ExclusiveGroup = typeMatch
        ? 'type'
        : sources.some(source => source.kind === 'egg')
            ? 'egg'
            : chamber
                ? 'legend'
                : 'species';
    // Egg items keep the source's 3★ (they come with one Pokémon, not a swap).
    const stars: 1 | 2 | 3 = group === 'legend' || group === 'egg' || swapInputs >= 3 || sources.some(source => source.kind === 'swap-any')
        ? 3
        : swapInputs === 2
            ? 2
            : 1;
    const rarity = Number(field(text, 'rarity'));
    const row: EosExclusiveItem = {
        romId: id && /^\d+$/.test(id) ? Number(id) : null,
        name,
        stars,
        ...(rarity !== stars ? { sourceRarity: Number.isFinite(rarity) && rarity > 0 ? rarity : 0 } : {}),
        group,
        family: typeMatch ? `type:${typeMatch[1]}` : itemFor,
        appliesTo: typeMatch ? { type: eosType(typeMatch[1]!) } : { species: correctedCompatible(name, compatible) },
        effect: classifyEffect(sentence),
        sources,
    };
    return row;
}

export function buildTable(pages: Readonly<Record<string, string>>): EosExclusiveItem[] {
    const rows: EosExclusiveItem[] = [];
    for (const [title, text] of Object.entries(pages)) {
        const row = parsePage(title, text);
        if (row) rows.push(row);
    }
    const names = new Set<string>();
    for (const row of rows) {
        if (names.has(row.name)) throw new Error(`two pages name ${row.name}`);
        names.add(row.name);
    }
    // ROM order; a row the source gives no id sorts after its family's last id.
    const anchor = (row: EosExclusiveItem): number =>
        row.romId ?? Math.max(0, ...rows.filter(other => other.family === row.family && other.romId !== null).map(other => other.romId!)) + 0.5;
    return rows.sort((a, b) => anchor(a) - anchor(b) || a.name.localeCompare(b.name, 'en'));
}

export function render(rows: readonly EosExclusiveItem[], fetched: string): string {
    const lines = rows.map(row => `    ${JSON.stringify(row)},`);
    return [
        '// GENERATED by scripts/generate-exclusive-items.ts (pnpm run generate:exclusive-items). Do not hand-edit.',
        `// Source: the Mystery Dungeon Wiki's Explorers of Sky exclusive item pages, fetched ${fetched}`,
        '// (docs/faq/eos-exclusive-items.wiki.json, local only). Facts only: names, ROM ids, numbers,',
        '// compatibility and sources. Doc 88 §2 says how each column is read.',
        "import type { EosExclusiveItem } from './exclusive-item-source';",
        '',
        'export const EOS_EXCLUSIVE_ITEMS: readonly EosExclusiveItem[] = [',
        ...lines,
        '];',
        '',
    ].join('\n');
}

export function run(argv: readonly string[]): number {
    const dump = JSON.parse(readFileSync(faqSourcePath('eos-exclusive-items.wiki.json'), 'utf8')) as {
        fetched: string;
        pages: Record<string, string>;
    };
    const out = render(buildTable(dump.pages), dump.fetched);
    const target = join(APP, GENERATED_PATH);
    if (argv.includes('--check')) {
        const current = existsSync(target) ? readFileSync(target, 'utf8') : '';
        if (current !== out) {
            console.error(`${GENERATED_PATH} is stale: run pnpm run generate:exclusive-items`);
            return 1;
        }
        return 0;
    }
    writeFileSync(target, out);
    console.log(`${GENERATED_PATH}: ${out.split('\n').length} lines`);
    return 0;
}

if (import.meta.url === `file://${process.argv[1]}`) process.exit(run(process.argv.slice(2)));
