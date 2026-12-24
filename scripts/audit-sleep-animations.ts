/**
 * Sleep-pose audit (owner playtest 2026-10-07): which species the game can
 * field have no sleep art, and what each shows while asleep instead.
 *
 * A sleeping body lies in the first of `SLEEP_POSE_ANIMATIONS` its sheet has
 * (Sleep → EventSleep → Laying) and, with none of them, rests in its ordinary
 * Idle (`PMDAnimationDriver.setAsleep`). This reads every sprite manifest on
 * the CDN and lists the coats that fall through to that last resort, so art
 * can be planned.
 *
 * "Can field" is every dex number with a sprite (`hasSprite`): any of them
 * can turn up as a recruit, an evolution, a mission client, a boss or a
 * teammate's leader, and the spawn generator already keeps sprite-less ones
 * out of wild pools. The Substitute (0000), which draws every species that
 * has NO sprite, is checked too. A coat is fielded when the game can pick it
 * (`pickSpriteVariant`): the default, its shiny, a mega and a mega's shiny.
 * Female and other forms (Galarian, Gigantamax, Alcremie's flavours …) are
 * listed separately: nothing in a dungeon draws them today.
 *
 * Run:
 *   pnpm run audit:sleep-anims                 # markdown to stdout
 *   pnpm run audit:sleep-anims -- --out "$(node scripts/lib/records-dir.cjs audit/2026-10-07-sleep-animations.md)"
 */
import { writeFileSync } from 'node:fs';
import { Dex } from '@pkmn/dex';

import { SLEEP_POSE_ANIMATIONS } from '../src/app/shared/config/sprite-animation-sets.ts';
import { DUNGEON_SPAWN_TABLES } from '../src/app/features/dungeon/config/dungeon-spawn-tables.generated.ts';
import { MISSING_SPRITE_DEX_NOS } from '../src/app/shared/config/sprite-coverage.ts';
import { variantTraits } from '../src/app/shared/lib/sprites/sprite-variant.ts';
import { assetBase } from './assets/asset-base.ts';
import { substituteVariantOf } from '../src/app/shared/lib/sprites/substitute-doll.ts';

const ASSET_BASE = assetBase();
const MAX_SPRITE_ID = 1025;
const CONCURRENCY = 25;
const RETRIES = 2;

interface Manifest {
    id: string;
    name: string;
    default_variant: string;
    variants: Record<
        string,
        {
            animations: Record<string, { available_directions?: string[] }>;
            metadata: { name?: string };
        }
    >;
}

interface Row {
    dex: string;
    species: string;
    variantId: string;
    coat: string;
    wild: boolean;
    showsInstead: string;
}

async function fetchManifest(dex: string): Promise<Manifest | null> {
    for (let attempt = 0; attempt <= RETRIES; attempt++) {
        try {
            const res = await fetch(`${ASSET_BASE}/sprites/${dex}/manifest.json`);
            if (res.ok) {
                const manifest = (await res.json()) as Manifest;
                // The Substitute is drawn as the doll, whatever default its manifest names.
                return { ...manifest, default_variant: substituteVariantOf(manifest) ?? manifest.default_variant };
            }
            if (res.status === 404) return null;
        } catch {
            /* a network hiccup: retry */
        }
        await new Promise(resolve => setTimeout(resolve, 500 * (attempt + 1)));
    }
    throw new Error(`manifest ${dex}: no answer after ${RETRIES + 1} tries`);
}

/** Dex numbers in at least one wild spawn table. */
function wildDexNumbers(): Set<number> {
    const wild = new Set<number>();
    for (const entries of Object.values(DUNGEON_SPAWN_TABLES)) {
        for (const entry of entries) {
            const num = Dex.species.get(entry.species)?.num;
            if (num) wild.add(num);
        }
    }
    return wild;
}

/** Dex number → the species' display name (the manifest spells `Sirfetch_d`). */
function dexNames(): Map<number, string> {
    // 0000 is no species: it is the stand-in every sprite-less one is drawn as.
    const names = new Map<number, string>([[0, 'Substitute (stand-in)']]);
    for (const species of Dex.species.all()) {
        if (species.num > 0 && !species.forme && !names.has(species.num)) names.set(species.num, species.name);
    }
    return names;
}

/**
 * The pose the driver draws: any sheet the manifest names. Its direction
 * list does not decide (`sheet-directions.ts`): Galarian Weezing's Sleep
 * lists none and is drawn.
 */
function playable(animation: object | undefined): boolean {
    return !!animation;
}

function audit(manifests: Map<string, Manifest>, wild: Set<number>, names: Map<number, string>) {
    const fielded: Row[] = [];
    const otherForms: Row[] = [];
    const usedFallback: Row[] = [];
    let fieldedCoats = 0;
    const sleepDirections = new Map<number, number>();

    for (const [dex, manifest] of manifests) {
        for (const [variantId, variant] of Object.entries(manifest.variants)) {
            const traits = variantTraits({ name: variant.metadata?.name ?? '' });
            const isFielded = variantId === manifest.default_variant || (!traits.female && !traits.otherForm);
            const anims = variant.animations;
            const sleep = anims['Sleep']?.available_directions;
            // An empty list says nothing about the sheet (`sheetDirections`).
            if (sleep?.length) sleepDirections.set(sleep.length, (sleepDirections.get(sleep.length) ?? 0) + 1);
            if (isFielded) fieldedCoats++;

            const pose = SLEEP_POSE_ANIMATIONS.find(name => playable(anims[name]));
            if (pose === 'Sleep') continue;
            const row: Row = {
                dex,
                species: names.get(Number(dex)) ?? manifest.name.replace(/_/g, ' '),
                variantId,
                coat: variantId === manifest.default_variant ? 'base' : (variant.metadata?.name || variantId),
                wild: wild.has(Number(dex)),
                showsInstead:
                    pose ?? (playable(anims['Idle']) ? 'Idle' : playable(anims['Walk']) ? 'Walk (slowed, the Idle stand-in)' : 'nothing'),
            };
            if (pose) usedFallback.push(row);
            else if (isFielded) fielded.push(row);
            else otherForms.push(row);
        }
    }
    return { fielded, otherForms, usedFallback, fieldedCoats, sleepDirections };
}

function table(rows: Row[]): string[] {
    if (rows.length === 0) return ['_None._'];
    return [
        '| Dex | Species | Coat (variant id) | Wild spawn | Shows while asleep |',
        '| --- | --- | --- | --- | --- |',
        ...rows.map(r =>
            `| ${r.dex} | ${r.species} | ${r.coat} (\`${r.variantId}\`) | ${r.wild ? 'yes' : 'no'} | ${r.showsInstead} |`,
        ),
    ];
}

async function main(): Promise<void> {
    const argv = process.argv.slice(2);
    const outAt = argv.indexOf('--out');
    const out = outAt >= 0 ? argv[outAt + 1] : undefined;

    const ids = Array.from({ length: MAX_SPRITE_ID + 1 }, (_, i) => i).filter(
        i => i === 0 || !MISSING_SPRITE_DEX_NOS.has(i),
    );
    const manifests = new Map<string, Manifest>();
    const missing: string[] = [];
    for (let i = 0; i < ids.length; i += CONCURRENCY) {
        await Promise.all(
            ids.slice(i, i + CONCURRENCY).map(async id => {
                const dex = String(id).padStart(4, '0');
                const manifest = await fetchManifest(dex);
                if (manifest) manifests.set(dex, manifest);
                else missing.push(dex);
            }),
        );
    }
    const sorted = new Map([...manifests].sort(([a], [b]) => a.localeCompare(b)));
    const { fielded, otherForms, usedFallback, fieldedCoats, sleepDirections } = audit(sorted, wildDexNumbers(), dexNames());
    const species = new Set(fielded.map(r => r.dex));
    const today = new Date().toISOString().slice(0, 10);

    const lines = [
        '# Sleep-pose audit — species with no sleep art',
        '',
        `Generated ${today} by \`pnpm run audit:sleep-anims\` (\`scripts/audit-sleep-animations.ts\`) against ${ASSET_BASE}.`,
        'Re-run it after a sprite upload and commit the result over this file.',
        '',
        'A sleeping Pokémon (Sleep, Napping or Nightmare) holds the first of these its sheet has, looping:',
        `${SLEEP_POSE_ANIMATIONS.map(name => `\`${name}\``).join(' → ')} → its ordinary \`Idle\` (the last resort).`,
        'The sleep badge over its head is drawn either way. The rule lives in',
        '`PMDAnimationDriver.setAsleep` and `SLEEP_POSE_ANIMATIONS` (`sprite-animation-sets.ts`).',
        '',
        '## Summary',
        '',
        `- Manifests read: ${manifests.size} (dex 1–${MAX_SPRITE_ID} with a sprite, plus the Substitute \`0000\`).` +
            (missing.length ? ` Listed in sprite-coverage.ts as present but 404 now: ${missing.join(', ')}.` : ''),
        `- Coats the game can field: ${fieldedCoats}. Of those, **${fielded.length}** (${species.size} species) have no sleep pose and stand in Idle.`,
        `- Coats saved by the EventSleep / Laying fallback: ${usedFallback.length}.`,
        `- Every Sleep sheet's facings: ${[...sleepDirections].sort(([a], [b]) => a - b).map(([dirs, n]) => `${n} with ${dirs}`).join(', ')}. The pose is drawn in the one facing the sheet has; waking turns the body back the way it faced.`,
        '',
        '## Fielded coats with no sleep pose (art to plan)',
        '',
        '"Wild spawn" is whether the SPECIES is in any dungeon\'s wild table today (a mega coat shows only on',
        'an ally holding its stone, or a leader that mega-evolved). The rest still reach a dungeon as',
        'recruits\' evolutions, mission clients, bosses or teammates.',
        '',
        ...table(fielded),
        '',
        '## Saved by the fallback (EventSleep / Laying)',
        '',
        ...table(usedFallback),
        '',
        '## Forms the game never draws in a dungeon today',
        '',
        'Female coats and other forms are not picked by `pickSpriteVariant`, so these never show; listed for',
        'completeness, in case a form is ever fielded.',
        '',
        ...table(otherForms),
        '',
    ];
    const text = lines.join('\n');
    if (out) {
        writeFileSync(out, text);
        console.log(`wrote ${out}: ${fielded.length} fielded coats (${species.size} species) with no sleep pose`);
    } else {
        console.log(text);
    }
}

await main();
