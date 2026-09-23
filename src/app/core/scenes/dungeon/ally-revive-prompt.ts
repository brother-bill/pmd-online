import type { ConfirmData } from '../../../shared/components/dialog/confirm-dialog/confirm-dialog.component';

/**
 * The Reviver Seed question for a fainted ALLY (`TurnEngine.onConfirmAllyRevive`).
 *
 * Its own file so the spec that pins its safe default opens the very prompt
 * the dungeon does, without booting the scene.
 *
 * `defaultTo: 'cancel'`: it opens on the beat the ally falls, mid-fight, and
 * a press that reaches it unread must land on the answer that costs nothing
 * (owner 2026-09-23 — a seed spent on a "no"). `DialogService.confirm` also
 * refuses the attack press still held when it opens (`ConfirmGrace`).
 */
export function allyRevivePrompt(speciesName: string): ConfirmData {
    return {
        title: `${speciesName} fainted!`,
        body: `Use a Reviver Seed to revive ${speciesName}?`,
        confirmLabel: 'Use the seed',
        cancelLabel: 'Save it',
        defaultTo: 'cancel',
    };
}
