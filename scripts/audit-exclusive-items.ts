/**
 * Exclusive item adherence audit (owner 2026-12-12, doc 88 §8): every
 * Explorers of Sky exclusive item, what it does, where EoS gives it, and
 * whether this game has built it. Writes `docs/audit/exclusive-items.md`.
 *
 *   pnpm run audit:exclusive-items              print the summary
 *   pnpm run audit:exclusive-items -- --write   write the report
 *   pnpm run audit:exclusive-items -- --check   fail when the report is stale
 *
 * Everything is read off code, never restated: the source table
 * (`EXCLUSIVE_ITEMS_TABLE`: EoS's items and the Fairy family), the engine map (`EXCLUSIVE_EFFECT_ENGINE`) and
 * the computed statuses (`exclusiveItemStatuses`) and the chamber
 * placements (`chamberPlacements`). The effect lines are this
 * script's own words for each kind.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { chamberPlacements } from '../src/app/shared/config/exclusive-items/exclusive-chamber-placements';
import { EXCLUSIVE_ITEMS_TABLE } from '../src/app/shared/config/exclusive-items/exclusive-item-additions';
import { DUNGEON_REGISTRY } from '../src/app/shared/config/dungeon-registry';
import { EXCLUSIVE_EFFECT_ENGINE } from '../src/app/shared/config/exclusive-items/exclusive-effects';
import type { ExclusiveEffect, ExclusiveEffectKind } from '../src/app/shared/config/exclusive-items/exclusive-effects';
import type { EosExclusiveItem, ExclusiveSource } from '../src/app/shared/config/exclusive-items/exclusive-item-source';
import { EXCLUSIVE_EFFECT_KINDS_WIRED, EXCLUSIVE_ITEMS_NOT_BUILT } from '../src/app/shared/config/exclusive-items/exclusive-items.tracking';
import { exclusiveItemStatuses } from '../src/app/shared/config/exclusive-items/exclusive-items-status';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');
export const AUDIT_DOC_PATH = 'docs/audit/exclusive-items.md';

const STAT_NAME = { atk: 'Atk', spAtk: 'Sp. Atk', def: 'Def', spDef: 'Sp. Def' } as const;
const WEATHER_NAME: Record<string, string> = {
    clear: 'Clear', sunny: 'Sunny', rain: 'Rain', sandstorm: 'Sandstorm', hail: 'Hail', cloudy: 'Cloudy', fog: 'Fog', snow: 'Snow',
};
const STATUS_NAME: Record<string, string> = {
    all: 'every status', confusion: 'confusion', cringe: 'cringe', paralysis: 'paralysis', burn: 'burn', freeze: 'freeze',
    sleep: 'sleep', poison: 'poison', blinker: 'Blinker', shadowHold: 'Shadow Hold', sealed: 'Seal', perishSong: 'Perish Song',
    infatuation: 'infatuation', constriction: 'Constriction', nightmare: 'Nightmare', disable: 'Disable',
};

function fraction(value: number): string {
    if (value === 0.5) return '1/2';
    if (value === 0.25) return '1/4';
    return String(value);
}

/** This audit's own one-line description of an effect. */
export function describeEffect(effect: ExclusiveEffect): string {
    switch (effect.kind) {
        case 'statBoost':
            return (Object.keys(STAT_NAME) as (keyof typeof STAT_NAME)[])
                .filter(stat => effect[stat] !== undefined)
                .map(stat => `${STAT_NAME[stat]} +${effect[stat]}`)
                .join(', ');
        case 'maxHpBoost': return `max HP +${effect.amount}`;
        case 'weatherSpeed': return `speed +1 level in ${WEATHER_NAME[effect.weather]}`;
        case 'weatherEvasion': return `evasion +${effect.stages} in ${WEATHER_NAME[effect.weather]}`;
        case 'weatherStatusGuard': return `no negative status in ${WEATHER_NAME[effect.weather]}`;
        case 'weatherDoubleStrike': return `attacks twice in ${WEATHER_NAME[effect.weather]}`;
        case 'typeGuard': return `${effect.type} moves do no damage`;
        case 'typeAbsorb': return `${effect.type} damage heals instead`;
        case 'typeMatchupUp': return `${effect.moveTypes.join(' and ')} moves hit ${effect.targetType} harder`;
        case 'pierceScreens': return 'moves pass Reflect and Light Screen';
        case 'ppBoost': return `+${effect.amount} PP on every move`;
        case 'critImmunity': return 'no critical hits taken';
        case 'counterStatus': {
            const who = effect.gender === 'male' ? 'a male attacker' : effect.gender === 'opposite' ? 'an attacker of the other gender' : 'an attacker';
            return `${who} sometimes gets ${effect.statuses.map(status => STATUS_NAME[status]).join(' or ')}`;
        }
        case 'statusImmunity': return `immune to ${effect.statuses.map(status => STATUS_NAME[status]).join(', ')}`;
        case 'weatherStatusImmunity': return `immune to status in ${WEATHER_NAME[effect.weather]}`;
        case 'statDropImmunity': return 'stats cannot be lowered';
        case 'regenScale': return `HP recovery ×${effect.scalar}${effect.walking ? ' while walking' : ''}`;
        case 'ppOnDamage': return effect.oneMove ? 'sometimes PP back to one move when hit' : 'sometimes PP back when hit';
        case 'xpOnDamage': return `${effect.amount} Exp. Points when hit`;
        case 'xpScale': return effect.scalar === null ? 'extra Exp. Points (amount not given)' : `Exp. Points ×${effect.scalar}`;
        case 'explosionGuard': return effect.mode === 'one' ? 'explosions do 1 damage' : `explosions do half damage${effect.selfDestruct ? ', own Selfdestruct too' : ''}`;
        case 'weatherDamageImmunity': return 'no weather damage';
        case 'physicalCounter': return `${effect.fraction === 1 ? 'all' : fraction(effect.fraction)} of physical damage returned`;
        case 'ppSaver': return 'moves sometimes use no PP';
        case 'boxDropUp': return 'foes drop more Treasure Boxes';
        case 'pokeDropUp': return 'foes drop more Poké';
        case 'thrownBounce': return 'thrown items bounce off';
        case 'thrownGuard': return 'protected from thrown items';
        case 'drainFull': return 'draining moves restore all damage dealt';
        case 'hiddenStairsUp': return 'more Hidden Stairs';
        case 'kecleonShopUp': return 'more Kecleon Shops';
        case 'damageTakenScale': return `${effect.category} damage taken ×${fraction(effect.scalar)}`;
        case 'endureChance': return 'sometimes survives a fatal hit at 1 HP';
        case 'lowHpWarp': return 'sometimes warps away at low HP';
        case 'longToss': return 'Long Toss';
        case 'extraPpCost': return 'attackers spend more PP';
        case 'floorFullHeal': return 'full HP on each new floor';
        case 'floorPpRestore': return `+${effect.amount} PP to each move on each new floor`;
        case 'waterRegen': return `${effect.amount} HP a turn on water`;
        case 'waterCure': return 'status cured on water';
        case 'attackerSlow': return 'an attacker that hits is sometimes slowed';
        case 'allyPassThrough': return 'moves and throws pass through teammates';
        case 'pickupUp': return 'Pickup works more often';
        case 'berryHeal': return 'Berries and Apples also heal';
        case 'statusReflect': return 'a status taken goes back to the attacker';
        case 'invisibleWhenHit': return 'sometimes turns Invisible when hit';
        case 'speedUpWhenHit': return 'sometimes speed +1 when hit';
        case 'damageDealtScale': return `damage dealt ×${effect.scalar}`;
        case 'statMovesShareParty': return 'stat-raising moves reach the whole party';
        case 'typeShiftResist': return 'changes to a type that resists the hit';
        case 'moveReflect': return 'sometimes reflects enemy moves';
        case 'absorbTeamPoison': return `takes teammates' poison, heals ${effect.heal}`;
        case 'unclassified': return `UNCLASSIFIED: ${effect.text}`;
    }
}

function describeSource(source: ExclusiveSource): string {
    switch (source.kind) {
        case 'locked-chamber': return `${source.dungeon} ${/^\d+$/.test(source.floor) ? `B${source.floor}F` : source.floor}, locked chamber (Key)`;
        case 'job-reward': return `"???" reward, job of ${source.minDifficulty}★ or more`;
        case 'treasure-box': return 'Treasure Box';
        case 'swap': return `swap: ${source.inputs.join(' + ')}`;
        case 'swap-any': return `swap: any ${source.count} exclusive items`;
        case 'egg': return `hatches with ${source.species}`;
        case 'special-episode': return `Special Episode ${source.episode}`;
    }
}

function helps(row: EosExclusiveItem): string {
    return 'type' in row.appliesTo ? `every ${row.appliesTo.type} type` : row.appliesTo.species.join(', ');
}

const cell = (text: string): string => text.replace(/\|/g, '\\|');

export function report(): string {
    const statuses = new Map(exclusiveItemStatuses().map(entry => [entry.name, entry]));
    const rows = EXCLUSIVE_ITEMS_TABLE;
    const count = (pred: (row: EosExclusiveItem) => boolean): number => rows.filter(pred).length;
    const statusCount = (status: string): number => [...statuses.values()].filter(entry => entry.status === status).length;
    const out: string[] = [];
    out.push('# Exclusive item adherence audit', '');
    out.push('<!-- GENERATED by scripts/audit-exclusive-items.ts (pnpm run audit:exclusive-items -- --write). Do not hand-edit:');
    out.push('     `--check` fails when this file is stale. -->', '');
    out.push(
        'Every Explorers of Sky exclusive item, what it does from the bag, where EoS gives it, and whether this game has built it',
        '(owner, 2026-12-12: "adhere faithfully to Explorers of Sky\'s exclusive items, and TRACK adherence"). The plan is',
        '[doc 88](../design/88-exclusive-items.md). The source table is `EOS_EXCLUSIVE_ITEMS`, generated from the Mystery',
        'Dungeon Wiki\'s per-item pages (`pnpm run generate:exclusive-items`, doc 88 §2.1), plus the Fairy family the owner',
        'added where EoS has no Fairy type (`EXCLUSIVE_ITEM_ADDITIONS`, doc 88 §2.5, marked "addition" below). The effect',
        'wording below is this audit\'s own.',
        '',
        '## Summary',
        '',
        `- **${rows.length}** exclusive items in **${new Set(rows.map(row => row.family)).size}** families.`,
        `- Type items: **${count(row => row.group === 'type')}** (18 types, Silk, Dust, Gem and Globe each: EoS's 17 and the added Fairy family).`,
        `- Additions (not in EoS): **${count(row => row.addition !== undefined)}**.`,
        `- Species items: **${count(row => row.group === 'species')}**, of which ${count(row => row.group === 'species' && row.sources.some(source => source.kind === 'swap-any'))} are single 3★ items any five exclusive items buy.`,
        `- Legendary items: **${count(row => row.group === 'legend')}**, one each, at a fixed floor behind a Key.`,
        `- Egg items: **${count(row => row.group === 'egg')}**, for the one Pokémon that hatched with it.`,
        `- By rarity: ${[1, 2, 3].map(stars => `${stars}★ ${count(row => row.stars === stars)}`).join(', ')}.`,
        `- Status: **${statusCount('not-started')}** not started, **${statusCount('built')}** built, **${statusCount('verified')}** verified (the ratchet \`EXCLUSIVE_ITEMS_NOT_BUILT\` is ${EXCLUSIVE_ITEMS_NOT_BUILT}).`,
        '',
        '## How to read the status',
        '',
        '- **Not started:** no `ITEM_REGISTRY` row implements it, or the row differs from the source, or the engine does not read its effect kind from the bag yet.',
        '- **Built:** a registry row\'s `exclusive` block equals the source row (stars, who it helps, effect) and its effect kind is in `EXCLUSIVE_EFFECT_KINDS_WIRED`.',
        '- **Verified:** built, and named in `EXCLUSIVE_ITEMS_VERIFIED` with the spec that checks it in play.',
        '',
    );

    out.push(
        '## Gaps in the source',
        '',
        'Facts the source does not settle, and how doc 88 settles them. Stars follow the swap rule (doc 88 §2.3), and',
        'Serebii\'s Croagunk Swap Shop table (read 2026-12-12) gives the swap rule\'s stars for every row it lists below.',
        'What stays open is in doc 88 §11.',
        '',
    );
    for (const row of rows.filter(r => r.romId === null && r.addition === undefined)) out.push(`- **${row.name}** (${row.family}): the source gives no ROM item id.`);
    for (const row of rows.filter(r => r.sourceRarity !== undefined)) {
        out.push(`- **${row.name}** (${row.family}): the source page says ${row.sourceRarity === 0 ? 'no rarity' : `${row.sourceRarity}★`}; its source makes it ${row.stars}★.`);
    }
    out.push('');

    out.push('## Effect kinds and the engine', '');
    out.push('| Kind | Items | Engine today | Where | Wired from the bag |', '|---|---|---|---|---|');
    const kinds = Object.keys(EXCLUSIVE_EFFECT_ENGINE) as Exclude<ExclusiveEffectKind, 'unclassified'>[];
    const used = (kind: string): number => count(row => row.effect.kind === kind);
    for (const kind of [...kinds].sort((a, b) => used(b) - used(a) || a.localeCompare(b))) {
        const map = EXCLUSIVE_EFFECT_ENGINE[kind];
        out.push(`| \`${kind}\` | ${used(kind)} | ${map.support} | ${cell(map.path)} | ${EXCLUSIVE_EFFECT_KINDS_WIRED.has(kind) ? 'yes' : 'no'} |`);
    }
    const support = (level: string): number => rows.filter(row => row.effect.kind !== 'unclassified' && EXCLUSIVE_EFFECT_ENGINE[row.effect.kind].support === level).length;
    out.push('', `Items by what their effect needs: **${support('exists')}** exist, **${support('adapt')}** adapt, **${support('new')}** new.`, '');

    out.push(
        '## Locked-chamber placements',
        '',
        'Where each chamber item sits in this game (owner 2026-12-12, doc 88 §5.1): our deepest dungeon whose theme matches',
        'the item\'s type, at the EoS floor number.',
        '',
        '| Item | Type | EoS location | Theme | Here |',
        '|---|---|---|---|---|',
    );
    const dungeonName = new Map(DUNGEON_REGISTRY.map(def => [def.id, def.displayName]));
    for (const entry of chamberPlacements()) {
        const added = rows.find(row => row.name === entry.item)?.addition !== undefined;
        const eos = added
            ? `none (addition; B${entry.eosFloor}F, as the Silks outside Zero Isle)`
            : /^\d+$/.test(entry.eosFloor) ? `${entry.eosDungeon} B${entry.eosFloor}F` : `${entry.eosDungeon} (${entry.eosFloor})`;
        out.push(`| ${cell(entry.item)} | ${entry.type} | ${cell(eos)} | ${entry.theme} | ${cell(dungeonName.get(entry.dungeonId) ?? entry.dungeonId)} B${entry.floor}F |`);
    }
    out.push('');

    const groups: [EosExclusiveItem['group'], string][] = [
        ['type', 'Type items'], ['legend', 'Legendary items'], ['species', 'Species items'], ['egg', 'Egg items'],
    ];
    for (const [group, title] of groups) {
        out.push(`## ${title}`, '');
        out.push('| Family | Item | ROM id | ★ | Helps | Effect | Source | Status |', '|---|---|---|---|---|---|---|---|');
        for (const row of rows.filter(r => r.group === group)) {
            out.push(
                `| ${cell(row.family)} | ${cell(row.name)}${row.addition ? ' (addition)' : ''} | ${row.romId ?? (row.addition ? '—' : '?')} | ${row.stars} | ${cell(helps(row))} | ${cell(describeEffect(row.effect))} | ${cell(row.sources.map(describeSource).join('; '))} | ${statuses.get(row.name)?.status ?? 'not-started'} |`,
            );
        }
        out.push('');
    }
    return out.join('\n');
}

export function run(argv: readonly string[]): number {
    const text = report();
    const path = join(APP, AUDIT_DOC_PATH);
    if (argv.includes('--check')) {
        let current = '';
        try { current = readFileSync(path, 'utf8'); } catch { /* missing counts as stale */ }
        if (current !== text) {
            console.error(`${AUDIT_DOC_PATH} is stale: run pnpm run audit:exclusive-items -- --write`);
            return 1;
        }
        return 0;
    }
    if (argv.includes('--write')) {
        writeFileSync(path, text);
        console.log(`wrote ${AUDIT_DOC_PATH}`);
        return 0;
    }
    console.log(text.split('\n## Gaps')[0]);
    return 0;
}

if (import.meta.url === `file://${process.argv[1]}`) process.exit(run(process.argv.slice(2)));
