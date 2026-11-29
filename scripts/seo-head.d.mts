// Types for seo-head.mjs, which is plain ESM so `node --test` and the build
// run it with no compile step; the e2e project imports it from
// e2e/tests/seo-static-block.spec.ts.

export const SITE_URL: 'https://pmd-online.com/';
export const STATIC_BLOCK_ID: 'pmd-about';
export const SEO_LIMITS: {
    readonly title: { readonly min: number; readonly max: number };
    readonly description: { readonly min: number; readonly max: number };
    readonly staticText: { readonly min: number };
    readonly staticSections: { readonly min: number; readonly max: number };
};
export const REQUIRED_META: readonly string[];
export const BOOT_OVERLAY_IDS: readonly string[];
export interface SeoFacts {
    title: string;
    canonical: string[];
    meta: Record<string, string>;
    jsonLd: string[];
    h1: { text: string; inStaticBlock: boolean }[];
    staticBlock: boolean;
    staticText: string;
    staticSections: string[];
    staticBlockPlacement: 'ok' | 'missing' | 'inside app-root' | 'not a child of body' | 'not before app-root';
    staticBlockQuotable: boolean;
    bootOverlays: { id: string; present: boolean; nosnippet: boolean; afterStaticBlock: boolean }[];
}
export function readSeoFacts(doc: Document): SeoFacts;
export function seoProblems(facts: SeoFacts): string[];
