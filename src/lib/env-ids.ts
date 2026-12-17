// Per-environment ID translation.
//
// Several ClickUp and Stripe ids are written directly in the code (see
// service-catalog.ts and signup.ts). Those are the PRODUCTION ids. A second
// environment, such as staging, has its own ClickUp Space and its own Stripe
// sandbox, so every one of those ids is different there.
//
// Rather than touch every place an id is used, ids are translated once, where
// they are defined: `envId(productionId)` returns this environment's id for
// that production id, or the production id itself if nothing overrides it.
//
// - Production sets nothing, so every id comes back unchanged. That is the
//   guarantee that adding this file changes nothing in production.
// - Staging sets ENV_ID_OVERRIDES to a JSON object that maps each production
//   id to the staging id, for example:
//     {"901418378713":"901500000001","price_1Ri...":"price_1Un..."}
//   A helper script builds this map from the staging ClickUp Space and the
//   Stripe sandbox (see docs/operations/staging.md).
//
// This is deliberately a thin bridge. When ClickUp is replaced these ids go
// away entirely.

function parseOverrides(raw: string | undefined): Record<string, string> {
  if (!raw || !raw.trim()) return {}
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    // Loud on purpose: a half-working map would send staging traffic to
    // production ids, which is exactly what this file exists to prevent.
    throw new Error('ENV_ID_OVERRIDES is set but is not valid JSON.')
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('ENV_ID_OVERRIDES must be a JSON object of production id -> this environment id.')
  }
  const out: Record<string, string> = {}
  for (const [from, to] of Object.entries(parsed as Record<string, unknown>)) {
    if (typeof to !== 'string' || !to.trim()) {
      throw new Error(`ENV_ID_OVERRIDES has an empty or non-text value for "${from}".`)
    }
    out[from] = to
  }
  return out
}

const overrides = parseOverrides(process.env.ENV_ID_OVERRIDES)

// True when this environment translates ids (i.e. it is not production).
export const hasIdOverrides = Object.keys(overrides).length > 0

export function envId(productionId: string): string {
  return overrides[productionId] ?? productionId
}

// Exposed for tests, so they can build a translator without touching process.env.
export function makeEnvId(raw: string | undefined): (productionId: string) => string {
  const map = parseOverrides(raw)
  return (productionId) => map[productionId] ?? productionId
}
