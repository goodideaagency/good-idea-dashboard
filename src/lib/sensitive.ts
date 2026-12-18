// Hides things that look like logins, keys or card numbers before a comment or note is saved.
// Clients sometimes paste a password "to be helpful"; we never ask for them and do not want to
// store them. The match is replaced with a mask, the sender is told, and the person never has to
// guess whether it was saved. Detection is deliberately cautious: it prefers hiding a harmless
// word to storing a real secret.

export const MASK = '••••••'

export type MaskResult = { text: string; masked: number }

// "password: hunter2", "pwd = abc", "api key: xyz", "secret=..", "token: .." (a separator is required),
// and the plain-English "password is hunter2" (password words only).
// The value is either a quoted phrase (spaces allowed inside the quotes) or one unbroken word.
const VALUE = `("[^"\\n]+"|'[^'\\n]+'|[^\\s"']+)`
const KEYED = new RegExp(`\\b(pass(?:word|code|phrase)?|pwd|pin|api[\\s_-]?key|secret|token)\\b(\\s*[:=]\\s*)(?!•)${VALUE}`, 'gi')
const PASSWORD_IS = new RegExp(`\\b(pass(?:word|code|phrase)?|pwd)\\b(\\s+is\\s+)(?!•)${VALUE}`, 'gi')

// Well-known key shapes.
const KEY_SHAPES: RegExp[] = [
  /\b[sr]k_(?:live|test)_[A-Za-z0-9]{10,}\b/g, // Stripe secret and restricted keys
  /\bwhsec_[A-Za-z0-9]{10,}\b/g, // Stripe webhook secrets
  /\bAKIA[0-9A-Z]{16}\b/g, // AWS access key id
  /\bgh[pousr]_[A-Za-z0-9]{30,}\b/g, // GitHub tokens
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g, // Slack tokens
  /\bAIza[0-9A-Za-z_-]{30,}\b/g, // Google API keys
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, // JSON web tokens
  /\bsb_(?:secret|publishable)_[A-Za-z0-9_-]{10,}\b/g, // Supabase keys
]

const PRIVATE_KEY = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g

// https://user:password@host
const URL_PASSWORD = /(\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:)([^\s/@]+)(@)/gi

// 13 to 19 digits, spaces or dashes allowed, that pass the card-number checksum.
const CARD = /\b(?:\d[ -]?){12,18}\d\b/g

function luhn(digits: string): boolean {
  let sum = 0
  let dbl = false
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48
    if (dbl) {
      d *= 2
      if (d > 9) d -= 9
    }
    sum += d
    dbl = !dbl
  }
  return sum % 10 === 0
}

export function maskSensitive(input: string): MaskResult {
  let masked = 0
  const bump = () => {
    masked += 1
  }
  let text = input

  text = text.replace(PRIVATE_KEY, () => (bump(), MASK))
  text = text.replace(URL_PASSWORD, (_m, a: string, _pw: string, c: string) => (bump(), a + MASK + c))
  for (const re of KEY_SHAPES) text = text.replace(re, () => (bump(), MASK))
  text = text.replace(KEYED, (_m, key: string, sep: string) => (bump(), `${key}${sep}${MASK}`))
  text = text.replace(PASSWORD_IS, (_m, key: string, sep: string) => (bump(), `${key}${sep}${MASK}`))
  text = text.replace(CARD, (m) => {
    const digits = m.replace(/[ -]/g, '')
    if (digits.length < 13 || digits.length > 19 || !luhn(digits)) return m
    bump()
    return MASK
  })

  return { text, masked }
}

export const MASK_WARNING =
  'We hid something that looked like a password, key or card number. Please do not share logins or payment details in comments.'
