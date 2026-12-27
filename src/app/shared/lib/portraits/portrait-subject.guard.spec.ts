import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * Every static portrait of a Pokémon somebody has shows THAT Pokémon's face:
 * its coat and the form it arrived as (owner report 2026-12-10: the shiny
 * Groudon in the Set Out footer wore the plain Groudon portrait under a ✨,
 * because the footer asked for the species alone).
 *
 * The type does most of it: `loadSpeciesPortraitUrl`, `loadSpeciesArt` and
 * `SpeciesArtCache` take a branded `PortraitSubject`, and the only two ways
 * to have one are `portraitOf(pokemon)` and `speciesPortrait(species)`. This
 * spec holds the rest, by reading the source:
 *
 *  1. `speciesPortrait` (the base coat, on purpose) is called only from the
 *     files below, each with the reason its face belongs to no particular
 *     Pokémon. A new call site fails here until it is listed with its
 *     reason; a file that stops calling it must come off the list.
 *  2. `portraitOf({ ... })` written as an object literal names the coat
 *     (`shiny`) or spreads a source that carries it: a literal of the
 *     species alone is `speciesPortrait` under another name.
 *  3. Nothing outside the portrait library reads a portrait manifest or
 *     builds a portrait URL by hand, except the files below, each of which
 *     resolves its coat itself.
 *
 * A Spinda's spots (doc 94 §8) ride on the subject too: `portraitOf` reads
 * its seed (`spotSeedOf`) and `loadSpeciesPortraitUrl` paints them. A file
 * below that builds its portrait by hand gets SpriteCollab's stock spots,
 * and its reason says so.
 */

/** File (under src/app) → why its `speciesPortrait` faces have no coat. */
const SPECIES_ONLY: Readonly<Record<string, string>> = {
    'features/dungeon/ui/dialog/set-out-dialog/detail/set-out-wildlife.component.ts':
        "a dungeon's wild species list: a species, not a Pokémon (a wild shiny is a roll on the floor)",
    'features/dungeon/ui/dialog/set-out-dialog/gate-thumb.component.ts': "a gate's boss, from the dungeon's data",
    'features/home/ui/dialog/home-visit-dialog/home-visit-dialog.component.ts':
        "a friend card names its leader's species only; no coat comes with it from api-time",
    'features/multiplayer/ui/dialog/party-status-dialog/party-status-dialog.component.ts':
        'a mesh gap (`MeshGap`) names an unlinked member by species only',
    'features/settings/ui/dialog/settings-dialog/account-settings-section.component.ts':
        "the pseudonym's avatar is a species the player picked (the guest leader is `portraitOf`)",
    'features/story/ui/dialog/partner-select-dialog/partner-select-dialog.component.ts':
        'a species offered as the partner, before there is one',
    'features/story/ui/dialog/starter-choice-dialog/starter-choice-dialog.component.ts':
        'a species offered as the starter, before there is one',
    'features/town/lib/stash-labels/stash-labels.ts':
        "Nib's labels name Latias's and Whiscash's keepsakes: the owners in the story, nobody's Pokémon (the Partner's cushion is `portraitOf`)",
    'features/town/ui/dialog/casino-dialog/daily-dig.component.ts': "the dig's Diglett and Dugtrio: NPC art",
    'features/town/ui/dialog/guild-roll-dialog/guild-face.component.ts':
        "a player card on the Guild Roll names its leader's species only (no coat from api-time), or a picked avatar",
    'features/town/ui/dialog/kecleon-shop-dialog/kecleon-shop-dialog.component.ts': "the Wares counter's keeper: an NPC",
    'features/town/ui/dialog/trade-post-dialog/market-counter/market-counter.component.ts':
        'Pelipper, the empty counter\'s mail carrier: an NPC (listings are `portraitOf`)',
    'features/town/ui/dialog/trade-post-dialog/parcels-counter/parcels-counter.component.ts':
        "a friend's leader (species only from api-time) or avatar (a picked species); goods are `portraitOf`",
    'features/wiki/wiki-art/wiki-art.component.ts': 'a dex page: the species',
    'shared/components/dialog/sign-in-dialog/sign-in-dialog.component.ts': "the pseudonym's avatar: a picked species",
};

/** File (under src/app) → how it resolves the coat without the portrait library's helpers. */
const OWN_RESOLVERS: Readonly<Record<string, string>> = {
    'features/multiplayer/lib/emote/emote-portrait.ts':
        "the emote bubble: the sprite's coat through `pickCoatVariant` (`PMDAnimationDriver.portraitCoat`); a Spinda's spots stay stock",
    'features/multiplayer/ui/emote-preview/emote-preview-art.service.ts':
        "the Wares counter's emote preview: the leader's coat and form through `portraitVariantsFor`; a Spinda's spots stay stock",
    'features/story/ui/dialog/story-text-dialog/story-text-dialog.component.ts':
        "the story box: the speaker's coat through `getFace` / `peekFace`; a speaker's Spinda wears stock spots",
    'features/town/ui/dialog/table-dialog/table-dialog.component.ts':
        'board pieces and memory cards: species art by dex number, no Pokémon behind them',
    'features/dev-tools/ui/dialog/sprite-viewer-dialog/sprite-viewer-extras.component.ts':
        'the sprite viewer: the variant on the stage, chosen by hand, in the spot seed picked there',
};

/** A hand-built portrait: reading a manifest's variants or building a file's URL. */
const HAND_BUILT =
    /\.(?:getTraitsForVariant|peekTraitsForVariant|buildImageUrl|getFace|peekFace)\(|\b(?:portraitVariantsFor|pickStaticPortrait|pickPortraitFace|pickCoatVariant)\(/;

function appRoot(): string {
    const root = ['src/app', 'apps/pmd-online/src/app'].find(dir => existsSync(join(dir, 'app.config.ts')));
    if (!root) throw new Error('src/app not found from ' + process.cwd());
    return root;
}

function sourceFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) return sourceFiles(path);
        return entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts') ? [path] : [];
    });
}

/** Each `portraitOf({ ... })` literal's body, braces balanced. */
function portraitOfLiterals(text: string): string[] {
    const out: string[] = [];
    for (const match of text.matchAll(/portraitOf\(\{/g)) {
        let depth = 0;
        const start = match.index + 'portraitOf('.length;
        for (let i = start; i < text.length; i++) {
            if (text[i] === '{') depth++;
            else if (text[i] === '}' && --depth === 0) {
                out.push(text.slice(start, i + 1));
                break;
            }
        }
    }
    return out;
}

describe('portrait subjects (owner 2026-12-10: no plain face for a shiny)', () => {
    const root = appRoot();
    const files = sourceFiles(root).map(path => ({ file: relative(root, path).split('\\').join('/'), text: readFileSync(path, 'utf8') }));
    const LIBRARY = 'shared/lib/portraits/';

    it('calls speciesPortrait only where the face belongs to no particular Pokémon, each with its reason', () => {
        const callers = files
            .filter(({ file, text }) => !file.startsWith(LIBRARY) && /\bspeciesPortrait\(/.test(text))
            .map(({ file }) => file)
            .sort();
        expect(callers).toEqual(Object.keys(SPECIES_ONLY).sort());
    });

    it('names the coat in every portraitOf object literal', () => {
        const bare = files.flatMap(({ file, text }) =>
            portraitOfLiterals(text)
                .filter(literal => !/\bshiny\b/.test(literal) && !literal.includes('...'))
                .map(literal => `${file}: portraitOf(${literal})`),
        );
        expect(bare).toEqual([]);
    });

    it('builds no portrait by hand outside the portrait library, except where the coat is resolved there', () => {
        const builders = files
            .filter(({ file, text }) => !file.startsWith(LIBRARY) && file !== 'shared/lib/pokemon-data/pmd-portrait.ts' && HAND_BUILT.test(text))
            .map(({ file }) => file)
            .sort();
        expect(builders).toEqual(Object.keys(OWN_RESOLVERS).sort());
    });

    it('finds the files it reads (a moved root would make every check pass)', () => {
        expect(files.length).toBeGreaterThan(500);
        expect(files.some(({ file }) => file === 'features/dungeon/ui/dialog/set-out-dialog/footer/set-out-footer.component.ts')).toBe(true);
    });
});
