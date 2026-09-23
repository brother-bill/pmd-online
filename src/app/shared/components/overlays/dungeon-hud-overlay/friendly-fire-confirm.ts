import type { DialogService } from '../../../../core/services/dialog/dialog.service';

/**
 * The "you're about to nuke your own team" gate, shared by the two places a
 * move can be cast (quick wheel + ground menu).
 *
 * Room-wide `target: 'all'` moves hitting teammates is canon PMD (doc 07
 * §3.5) and deliberately kept — so this asks rather than blocks, and only
 * when a teammate is actually standing in the blast right now.
 */
export function confirmFriendlyFire(
    dialog: DialogService,
    moveName: string,
    alliesInBlast: number,
): Promise<boolean> {
    const who = alliesInBlast === 1 ? 'a teammate' : `${alliesInBlast} teammates`;
    return dialog.confirm({
        title: 'Mind the blast!',
        body: `${moveName} hits everything in range — ${who} would be caught in it. Use it anyway?`,
        confirmLabel: 'Use it',
        cancelLabel: 'Cancel',
        defaultTo: 'cancel',
    });
}
