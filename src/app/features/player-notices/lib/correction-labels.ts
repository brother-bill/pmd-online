import type { SaveCorrectionEntry } from '../../../core/services/sync/save-correction';

/**
 * How the "your save was corrected" notice names one clamp: an i18n key and
 * its params, or the server's path as written when it names something this
 * build has no words for.
 *
 * The paths are `clampImpossibleSave`'s (`save-scan.ts` in
 * `@singularity/pmd-contracts`): `profile.money`, `profile.bankMoney`,
 * `progress.highestUnlockedIndex`, `roster.N.level`, `roster.N.dexNo`,
 * `roster.N.moves.length`, `roster.N.pp.length`, `bag.N.qty` and
 * `storage.N.qty`. A row's name (`subject`) was looked up in the save as
 * pushed (`correctionEntries`); without one the path is shown.
 */
export type CorrectionLabel =
    | { readonly key: string; readonly params?: Readonly<Record<string, string>> }
    | { readonly path: string };

const FIXED: Readonly<Record<string, string>> = {
    'profile.money': 'player_notices.correction.field.money',
    'profile.bankMoney': 'player_notices.correction.field.bank_money',
    'progress.highestUnlockedIndex': 'player_notices.correction.field.dungeons_unlocked',
};

const ROW = /^(roster|bag|storage)\.\d+\.(level|dexNo|moves\.length|pp\.length|qty)$/;

const ROW_KEYS: Readonly<Record<string, string>> = {
    'roster.level': 'player_notices.correction.field.level',
    'roster.dexNo': 'player_notices.correction.field.dex_no',
    'roster.moves.length': 'player_notices.correction.field.moves',
    'roster.pp.length': 'player_notices.correction.field.pp',
    'bag.qty': 'player_notices.correction.field.bag_qty',
    'storage.qty': 'player_notices.correction.field.storage_qty',
};

export function correctionLabel(entry: Pick<SaveCorrectionEntry, 'path' | 'subject'>): CorrectionLabel {
    const fixed = FIXED[entry.path];
    if (fixed) return { key: fixed };
    const row = ROW.exec(entry.path);
    const key = row ? ROW_KEYS[`${row[1]}.${row[2]}`] : undefined;
    if (key && entry.subject) return { key, params: { name: entry.subject } };
    return { path: entry.path };
}

/**
 * Whether a clamp's subject is an item's English name (`subjectOf` in
 * `save-correction.ts`), which the notice shows translated. A `roster.N…`
 * subject is a nickname or a species and is never translated: a Pokémon
 * named "Apple" keeps its name.
 */
export function isItemCorrection(path: string): boolean {
    return /^(bag|storage)\./.test(path);
}

/** A clamped value as the player reads it: a number in their language, anything else as it is. */
export function correctionValue(value: SaveCorrectionEntry['before'], locale: string): string {
    if (typeof value === 'number') return value.toLocaleString(locale);
    if (value === null) return '';
    return String(value);
}
