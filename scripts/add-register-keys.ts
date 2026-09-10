/**
 * One-shot: insert the `story.register.*` key family into en/es/ja.
 *
 * English values in all three packs at launch is the documented policy (doc
 * 14 §3) — the KEYS must exist everywhere so `validate:story-keys` passes and
 * a translator has somewhere to put the real strings. Idempotent: re-running
 * overwrites the same subtree and touches nothing else.
 *
 * Run: node --experimental-strip-types scripts/add-register-keys.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(process.argv[1]), '..');
const I18N = join(ROOT, 'public', 'i18n');

const REGISTER = {
    title: 'Team & Guild Register',
    tabs_label: 'Team desk sections',
    tab: {
        team: 'Team',
        register: 'Register',
    },
    hint: {
        team: 'Leader + up to 2 members enter dungeons together.',
        register:
            'Registered Pokémon carry the guild seal — only they can battle other players.',
    },
    guest: 'Sign in to have the guild register your Pokémon. Everything else works exactly as it does now.',
    empty: 'No Pokémon match this page.',
    seal: {
        registered: 'Registered',
        unregistered: 'Unregistered',
    },
    row: {
        sealed: '{{origin}} · sealed {{date}}',
        unsealed: '{{origin}} · joined {{date}}',
    },
    origin: {
        quiz: 'Quiz starter',
        partner: 'Partner',
        wild: 'Wild recruit',
        boss: 'Boss recruit',
        raid: 'Raid prize',
        unfiled: 'Unfiled',
    },
    cap: {
        meter: '{{used}} / {{cap}}',
        meter_aria: '{{used}} of {{cap}} roster places used.',
        full_hint: 'Roster full — set some Pokémon free to make space.',
        wild: '{{species}} would have joined, but your roster is full ({{cap}}). Set some Pokémon free at the team desk.',
        boss: '{{species}} offered to join, but your roster is full ({{cap}}). Set some Pokémon free and it may ask again.',
        raid_held:
            'Your roster is full ({{cap}}), so the shiny {{species}} is waiting for you at the Guild Register. Make space and claim it there.',
        prize_held:
            'Your roster is full ({{cap}}) — the shiny {{species}} is waiting at the Guild Register. Set some Pokémon free and claim it there.',
    },
    page: {
        label: 'Page {{page}} / {{pages}}',
        prev: 'Previous page',
        next: 'Next page',
        announce: 'Page {{page}} of {{pages}}. {{count}} Pokémon match.',
    },
    filter: {
        species: 'Species',
        type: 'Type',
        seal: 'Seal',
        seal_any: 'Any',
        seal_registered: 'Registered',
        seal_unregistered: 'Unregistered',
        origin: 'Origin',
        level_min: 'Lv min',
        level_max: 'Lv max',
        shiny: 'Shiny only',
        sort: 'Sort',
        any: 'Any',
        clear: 'Clear filters',
    },
    sort: {
        'registered-first': 'Registered first',
        'recruited-desc': 'Newest first',
        'recruited-asc': 'Oldest first',
        'level-desc': 'Level, high to low',
        'level-asc': 'Level, low to high',
        'species-asc': 'Name A–Z',
        'dex-asc': 'Dex number',
    },
    free: {
        button: 'Set free',
        selected: '{{count}} selected',
        select_aria: 'Select {{species}} (Lv {{level}}) to set free',
        anchor_aria: '{{species}} anchors your story and cannot be set free',
        confirm_title: 'Set them free?',
        confirm_body:
            'Set {{count}} Pokémon free? They leave your team for good.',
        confirm_body_sealed:
            'Set {{count}} Pokémon free? {{sealed}} of them carry the guild seal, and a released Pokémon loses its seal for good — it cannot be registered again.',
        confirm_yes: 'Set them free',
        confirm_no: 'Keep them',
        done: '{{count}} Pokémon set free.',
        cancelled: 'Nobody was set free.',
        refused_hero: 'Your partner in this story cannot be set free — you woke up in that body.',
        refused_partner: 'Your Partner cannot be set free. Some bonds are the story itself.',
    },
    prize: {
        held: 'A shiny {{species}} is waiting at the register for a free roster place.',
        claim: 'Claim',
        claim_aria: 'Claim the shiny {{species}} waiting at the register',
        claimed: '✨ {{species}} was sent to Kangaskhan Storage.',
        no_room: 'Your roster is still full — {{species}} will keep waiting.',
    },
} as const;

for (const lang of ['en', 'es', 'ja']) {
    const path = join(I18N, `${lang}.json`);
    const pack = JSON.parse(readFileSync(path, 'utf-8')) as Record<string, unknown>;
    const story = (pack['story'] ??= {}) as Record<string, unknown>;
    story['register'] = REGISTER;
    writeFileSync(path, `${JSON.stringify(pack, null, 4)}\n`, 'utf-8');
    console.log(`✔ ${lang}.json: story.register updated`);
}
