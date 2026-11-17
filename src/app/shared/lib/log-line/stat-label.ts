import { logLine, type LogLine } from './log-line';

/**
 * A stat's display name, as a NESTED log line so it translates with the
 * sentence around it. Both stage scales feed in here: the mainline dex keys
 * (`spa`/`spd`/`spe`) and the PMD stage keys the replication path carries
 * (`spAtk`/`spDef`/`speed`), which is why the map holds both spellings.
 *
 * ## Why this is its own file
 *
 * It lived in `combat-resolver.ts`, and every consumer of a stat NAME had to
 * import the damage resolver — and through it `EventBus`, and through that
 * Phaser — to say the word "Attack". The bag's item-target picker already
 * paid that toll; the Status panel (`lib/status/describe-status.ts`) made it
 * two, and a description module dragging in the combat engine is the shape of
 * an import graph nobody can untangle later.
 *
 * `combat-resolver` re-exports it, so nothing that imported it from there had
 * to change — the table is still in exactly one place, which is what its
 * being exported at all was always for.
 */
export function statLabel(stat: string): LogLine {
    const slug: Record<string, string> = {
        atk: 'atk',
        def: 'def',
        spa: 'spAtk',
        spd: 'spDef',
        spe: 'speed',
        spAtk: 'spAtk',
        spDef: 'spDef',
        speed: 'speed',
        maxHp: 'maxHp',
        accuracy: 'accuracy',
        evasion: 'evasion',
    };
    return logLine(`dungeon.log.stat.name.${slug[stat] ?? stat}`);
}
