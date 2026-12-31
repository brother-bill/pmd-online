import { Injectable, computed, signal } from '@angular/core';
import type { Signal } from '@angular/core';
import type { FootPagerLists, PmdDialogRail } from '../dialog/pmd-dialog-frame/foot-pager';
import type { PmdCursorRailHost } from './pmd-cursor-list.directive';

/** The frame coordinates lists; each list still owns its cursor and window. */
export interface PmdDialogList extends PmdCursorRailHost {
    readonly element: HTMLElement;
    readonly ariaLabel: Signal<string>;
    focusCursor(): void;
}

/** Scoped to ONE frame, so nested dialogs never share a pager or focus. */
@Injectable()
export class PmdDialogLists implements FootPagerLists {
    private readonly members = signal<readonly PmdDialogList[]>([]);
    private readonly selected = signal<PmdDialogList | null>(null);
    private readonly pageRails = signal<readonly PmdDialogRail[]>([]);
    /** Every rail a list of the frame draws, the footer's shared one not counted. */
    readonly rails = this.pageRails.asReadonly();
    /** A pager is standing in the footer (the frame writes it). */
    readonly footPager = signal(false);
    readonly multiple = computed(() => this.members().length > 1);
    /** For the shared pager: the most pages any of the lists has, and everything in all of them. */
    readonly pageCount = computed(() => Math.max(0, ...this.members().map(member => member.pageCount())));
    readonly total = computed(() => this.members().reduce((sum, member) => sum + member.total(), 0));
    readonly active = computed(() => {
        const members = this.members();
        const selected = this.selected();
        return selected && members.includes(selected) ? selected : members[0] ?? null;
    });

    register(list: PmdDialogList): () => void {
        this.members.update(members => [...members, list]);
        return () => {
            this.members.update(members => members.filter(member => member !== list));
            if (this.selected() === list) this.selected.set(null);
        };
    }

    registerRail(rail: PmdDialogRail): () => void {
        this.pageRails.update(rails => [...rails, rail]);
        return () => this.pageRails.update(rails => rails.filter(entry => entry !== rail));
    }

    activate(list: PmdDialogList): void {
        this.selected.set(list);
    }

    /** No wrap: at either end the usual dialog walk reaches header/footer. */
    switchFrom(list: PmdDialogList, direction: 1 | -1): boolean {
        const members = this.members();
        const index = members.indexOf(list);
        const next = index < 0 ? undefined : members[index + direction];
        if (!next) return false;
        this.activate(next);
        next.focusCursor();
        return true;
    }
}
