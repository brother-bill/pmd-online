import { Injectable, inject, signal } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { DatabaseService, type PmdRosterEntry } from '../../../../core/services/database/database.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { OpenReceiptsService } from '../../../../core/services/registry/open-receipts.service';
import { RegistryService } from '../../../../core/services/registry/registry.service';
import { SaveService, type ItemSpendStep } from '../../../../core/services/save/save.service';
import { readSaveOwner } from '../../../../core/services/sync/save-owner';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { itemNameText } from '../../../../shared/lib/items/item-name';
import { translateLine } from '../../../../shared/lib/log-line/log-line';
import type { GenderChange } from '../../../../shared/lib/registry/gender-change';
import { pokemonName } from '../../../../shared/lib/team/pokemon-nickname';
import {
    genderBlocks,
    genderTargets,
    genderWord,
    speciesGenderRefusal,
    type Gender,
    type GenderBlocks,
    type GenderRefusal,
} from './gender-use';

export type GenderUseOutcome =
    | { kind: 'gender-changed'; name: string; gender: Gender }
    | { kind: 'gender-refused'; name: string; why: GenderRefusal }
    /** The player said no. */
    | { kind: 'declined' }
    | { kind: 'refused'; reason: 'no-member' | 'missing' };

/** Asks the player; the gender they said yes to, or null. */
export type AskGender = (member: PmdRosterEntry, targets: readonly Gender[]) => Promise<Gender | null>;

/**
 * The Mirror Ribbon used on a Pokémon (doc 111 §4): asked first, then its
 * gender changes and the ribbon is spent. Nothing else about it changes.
 *
 * ## A registered Pokémon
 *
 * The Guild Register keeps its own copy of the gender and refuses a save that
 * says another, so the register changes first (`RegistryService.changeGender`),
 * and only its yes lets anything be written here. With no answer nothing is
 * written and the ribbon stays. If the register had changed it all the same,
 * or the tab closed between the two, the next save's answer carries the
 * register's gender, and the player still has the ribbon: this errs toward
 * them, as every town use does (`TownItemUseService`).
 *
 * ## One that is not registered yet
 *
 * It will be registered with the gender it joined with, so it cannot change
 * while that is on its way (`waiting`), nor while the player may still choose
 * to register it (`can-register`). Only the register knows the second, so
 * that is asked too.
 */
@Injectable({ providedIn: 'root' })
export class GenderItemService {
    private readonly auth = inject(PmdAuthService);
    private readonly db = inject(DatabaseService);
    private readonly dialogs = inject(DialogService);
    private readonly openReceipts = inject(OpenReceiptsService);
    private readonly registry = inject(RegistryService);
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);
    private readonly trans = inject(TranslationService);

    private readonly _asking = signal(false);
    /** The Guild Register is being asked: a request the player waits for. */
    readonly asking = this._asking.asReadonly();

    /** Who of `roster` cannot change now, for the picker's rows. */
    async blocks(roster: readonly PmdRosterEntry[]): Promise<GenderBlocks> {
        const [runs, waiting] = await Promise.all([this.db.listRunStates(), this.registry.waitingToRegister()]);
        return genderBlocks(roster, runs, waiting);
    }

    /** Use one `itemId` from `from` on `memberId`. */
    async use(
        itemId: string,
        from: ItemSpendStep['from'],
        memberId: string,
        ask: AskGender = (member, targets) => this.askPlayer(itemId, member, targets),
    ): Promise<GenderUseOutcome> {
        const account = this.auth.accountVersion;
        const generation = this.db.saveGeneration;
        const sameSave = () => this.auth.accountVersion === account && this.db.saveGeneration === generation;

        const member = await this.member(memberId);
        if (!member) return { kind: 'refused', reason: 'no-member' };
        const refused = (why: GenderRefusal): GenderUseOutcome => ({ kind: 'gender-refused', name: pokemonName(member), why });

        // Nothing is asked for a use that cannot be.
        if (!(await this.hasCopy(itemId, from))) return { kind: 'refused', reason: 'missing' };
        const before = await this.refusalFor(member);
        if (before) return refused(before);

        const gender = await ask(member, genderTargets(member));
        if (!gender) return { kind: 'declined' };

        // The question can stand for minutes: look again before the register is asked.
        const same = (now: PmdRosterEntry | undefined): now is PmdRosterEntry =>
            now?.species === member.species && now.registered === member.registered;
        const fresh = await this.member(memberId);
        if (!sameSave() || !same(fresh) || fresh.gender !== member.gender) return refused('changed');
        if (!(await this.hasCopy(itemId, from))) return { kind: 'refused', reason: 'missing' };
        const after = await this.refusalFor(fresh);
        if (after) return refused(after);

        if (fresh.registered) {
            const no = refusalOf(await this.askRegister(fresh.id, gender));
            if (no) {
                // No answer is not a no: the next save hears what the register has.
                if (no === 'offline') this.sync.markDirty();
                return refused(no);
            }
        }
        if (!sameSave()) return refused('changed');

        let stale = false;
        const spent = await this.save.spendItems([{ itemId, from, qty: 1 }], {
            record: async () => {
                stale = !same(await this.member(memberId)) || !(await this.save.setGender(memberId, gender));
                return !stale;
            },
        });
        // Unspent too: the register may have changed it, and the next save says so.
        this.sync.markDirty();
        if (!spent) return stale ? refused('changed') : { kind: 'refused', reason: 'missing' };
        return { kind: 'gender-changed', name: pokemonName(member), gender };
    }

    /** Why this one cannot change now, or null. */
    private async refusalFor(member: PmdRosterEntry): Promise<GenderRefusal | null> {
        const known = speciesGenderRefusal(member.species) ?? (await this.blocks([member]))[member.id];
        if (known) return known;
        if (member.registered) return this.auth.isSignedIn() ? null : 'signed-out';
        // Only these join with a receipt (doc 28 §3.1.16).
        return member.origin === 'wild' || member.origin === 'boss' ? this.receiptRefusal(member.id) : null;
    }

    /** Can the player still register it? A receipt is an account's: a guest's Pokémon has none. */
    private async receiptRefusal(id: string): Promise<GenderRefusal | null> {
        if (this.auth.accountId() === null) return readSaveOwner() === null ? null : 'signed-out';
        this._asking.set(true);
        try {
            if (!(await this.openReceipts.refreshIfStale())) return 'offline';
            return this.openReceipts.rows().some(({ receipt }) => receipt.entryId === id) ? 'can-register' : null;
        } finally {
            this._asking.set(false);
        }
    }

    private async askRegister(id: string, gender: Gender): Promise<GenderChange> {
        this._asking.set(true);
        try {
            return await this.registry.changeGender(id, gender);
        } finally {
            this._asking.set(false);
        }
    }

    /** One yes/no question for each gender it may become, until a yes. */
    private async askPlayer(itemId: string, member: PmdRosterEntry, targets: readonly Gender[]): Promise<Gender | null> {
        const t = (key: string, params?: Record<string, string | number>) => String(this.trans.instant(key, params));
        const word = (gender: Gender) => translateLine(genderWord(gender), t);
        const item = itemNameText(itemId, t);
        for (const gender of targets) {
            const yes = await this.dialogs.confirm({
                title: t('story.town_use.gender.ask.title', { name: pokemonName(member), gender: word(gender) }),
                body: member.gender
                    ? t('story.town_use.gender.ask.body', { now: word(member.gender), item })
                    : t('story.town_use.gender.ask.body-unrecorded', { item }),
                confirmLabel: t('story.town_use.gender.ask.yes'),
                cancelLabel: t('story.town_use.gender.ask.no'),
                defaultTo: 'cancel',
            });
            if (yes) return gender;
        }
        return null;
    }

    private async hasCopy(itemId: string, from: ItemSpendStep['from']): Promise<boolean> {
        if (from === 'bag') {
            const row = (await this.save.getBag()).find(entry => entry.itemId === itemId);
            return !!row && row.qty > row.stickyQty;
        }
        const row = (await this.save.getStorage()).find(entry => entry.itemId === itemId);
        return ((from === 'storage' ? row?.qty : row?.lockedQty) ?? 0) > 0;
    }

    private async member(id: string): Promise<PmdRosterEntry | undefined> {
        return (await this.save.getRoster()).find(entry => entry.id === id);
    }
}

/** What the register's answer refuses, or null for its yes. */
function refusalOf(answer: GenderChange): GenderRefusal | null {
    switch (answer.kind) {
        case 'changed':
            return null;
        case 'signed-out':
            return 'signed-out';
        case 'unreachable':
            return 'offline';
        case 'refused':
            return answer.why === 'not-on-team' || answer.why === 'travelled' ? answer.why : 'not-accepted';
    }
}
