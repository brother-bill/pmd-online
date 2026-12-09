import type { DialogService } from '../../../../core/services/dialog/dialog.service';

/**
 * The "you're about to nuke your own team" gate, shared by the two places a
 * move can be cast (quick wheel + ground menu).
 *
 * Room-wide `target: 'all'` moves hitting teammates is canon PMD (doc 07
 * §3.5) and deliberately kept — so this asks rather than blocks, and only
 * when a teammate is actually standing in the blast right now. WHETHER it
 * asks (once a run, or never with the setting off) is
 * `FriendlyFireGuardService`'s; the note under the question says so.
 */
export function confirmFriendlyFire(
    dialog: DialogService,
    moveName: string,
    alliesInBlast: number,
    t: (key: string, params?: Record<string, unknown>) => string,
): Promise<boolean> {
    // The move name is a registry name, a param (moves stay English).
    const params = { move: moveName, count: alliesInBlast };
    return dialog.confirm({
        title: t('dungeon.hud.friendlyFire.title'),
        body: t(
            alliesInBlast === 1 ? 'dungeon.hud.friendlyFire.body_one' : 'dungeon.hud.friendlyFire.body_many',
            params,
        ),
        note: t('dungeon.hud.friendlyFire.once'),
        confirmLabel: t('dungeon.hud.friendlyFire.confirm'),
        cancelLabel: t('story.controls.cancel'),
        defaultTo: 'cancel',
    });
}
