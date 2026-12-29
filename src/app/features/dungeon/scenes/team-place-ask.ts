import type { TranslationService } from '@singularity/ngx-utils';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import type { DialogService } from '../../../core/services/dialog/dialog.service';
import type { SaveService } from '../../../core/services/save/save.service';
import { STORY_DIALOG_BACKDROP } from './story-dialog-backdrop';

export interface TeamPlaceHost {
    readonly saveService: SaveService;
    readonly dialogService: DialogService;
    readonly trans: TranslationService;
}

/**
 * When a recruit that comes along is first at the leader's side: on this
 * floor, on the next expedition (a beaten boss, whose run is over), or on
 * the next solo one (a party run brings leaders only, `coop-allies.ts`).
 */
export type ComesAlongFrom = 'now' | 'next-run' | 'next-solo-run';

const NOTE_KEYS: Readonly<Record<ComesAlongFrom, string | null>> = {
    now: null,
    'next-run': 'story.dungeon.recruit.place.note-next',
    'next-solo-run': 'story.dungeon.recruit.place.note-party',
};

/**
 * The second question to a recruit that said yes, asked while the team has
 * an open place (`SaveService.hasPlaceFor`): does it come along, or go home
 * to Kangaskhan Storage (owner, 2026-12-29, doc 03 §3)?
 *
 * It already stands on the roster, in storage, when this is asked, so no
 * answer can lose it: a dialog closed unanswered, or a page that closes on
 * it, leaves it at home. Answers the entry as it stands afterwards; without
 * a question for one that is not in storage, and undefined for one that is
 * not on the roster under `id`.
 */
export async function askTeamPlace(host: TeamPlaceHost, id: string, from: ComesAlongFrom): Promise<PmdRosterEntry | undefined> {
    const read = async () => (await host.saveService.getRoster()).find(entry => entry.id === id);
    const entry = await read();
    if (!entry || entry.partySlot >= 0) return entry;
    const text = (key: string): string => {
        const value: unknown = host.trans.instant(key, { name: entry.species });
        return typeof value === 'string' ? value : key;
    };
    const note = NOTE_KEYS[from];
    const comesAlong = await host.dialogService.confirm(
        {
            title: text('story.dungeon.recruit.place.title'),
            body: text('story.dungeon.recruit.place.body'),
            note: note ? text(note) : undefined,
            confirmLabel: text('story.dungeon.recruit.place.along'),
            cancelLabel: text('story.dungeon.recruit.place.home'),
        },
        STORY_DIALOG_BACKDROP,
    );
    if (!comesAlong || !(await host.saveService.moveToParty(id))) return entry;
    return (await read()) ?? entry;
}
