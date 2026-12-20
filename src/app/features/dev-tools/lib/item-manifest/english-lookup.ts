import { isRecord } from '../../../../shared/lib/util/is-record';

/**
 * A dotted key's string in a parsed translation pack (`story.wardrobe.crown`
 * → `pack.story.wardrobe.crown`), or undefined when the key is not a string
 * there. For the item manifest's names, which the generator reads from
 * `public/i18n/en.json` and the spec from the same file.
 */
export function englishLookup(pack: unknown): (key: string) => string | undefined {
    return key => {
        let node: unknown = pack;
        for (const part of key.split('.')) {
            if (!isRecord(node)) return undefined;
            node = node[part];
        }
        return typeof node === 'string' ? node : undefined;
    };
}
