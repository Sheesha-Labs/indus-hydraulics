/**
 * S36-T05: every drill script starts here. Refuses when APP_ENV is production, when the database host is the
 * production host (OPS_PROD_DB_HOST, exported in the shell from the production URL; never stored in a file), or
 * when Vercel says this is production.
 */
export function assertNonProduction(): void {
  const refuse = (why: string) => {
    console.error(`Refusing to run a drill: ${why}`)
    process.exit(2)
  }
  if (process.env.APP_ENV === 'production') refuse('APP_ENV is production')
  if (process.env.VERCEL_ENV === 'production') refuse('VERCEL_ENV is production')
  const url = process.env.DATABASE_URL ?? ''
  const host = (() => {
    try {
      return new URL(url).hostname
    } catch {
      return ''
    }
  })()
  const prod = process.env.OPS_PROD_DB_HOST
  if (prod && host && host === prod) refuse('DATABASE_URL points at the production database')
}

/** A local database only (the pool drill holds connections). */
export function assertLocalDatabase(): void {
  const host = (() => {
    try {
      return new URL(process.env.DATABASE_URL ?? '').hostname
    } catch {
      return ''
    }
  })()
  if (!['localhost', '127.0.0.1', '::1'].includes(host)) {
    console.error(
      `Refusing: the pool drill runs against a local database only (host ${host || 'unknown'}).`
    )
    process.exit(2)
  }
}
