import { intlLocale } from '../util/intl-locale';

/** The day a receipt's `registerBy` falls on for the player, in their language: "January 22". */
export function registerByDate(iso: string, language: string): string {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    return new Intl.DateTimeFormat(intlLocale(language), { month: 'long', day: 'numeric' }).format(date);
}
