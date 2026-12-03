/**
 * @indus/intake: the website submission contract (S19-T01). The only Ops-side package apps/web may import
 * (apps/ops/CLAUDE.md §3.5).
 */
export const INTAKE = '@indus/intake' as const
export * from './schema'
export * from './catalogue-suggestion'
