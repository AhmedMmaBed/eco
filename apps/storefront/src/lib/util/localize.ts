import { FALLBACK_CHAIN, Locale } from "@i18n/config"

/**
 * Picks `${field}_${lang}` from a row that stores each language in its own
 * column (title_ar, title_en...). A language without a value falls back to
 * English, then Arabic.
 */
export function localize<T extends Record<string, unknown>>(
  row: T,
  field: string,
  lang: Locale
): string {
  for (const l of [lang, ...FALLBACK_CHAIN]) {
    const value = row[`${field}_${l}`]
    if (typeof value === "string" && value.trim()) return value
  }
  return ""
}

/** The numbers in a contact field ("5000 0001, 5000 0002"), the main one first. */
export const phoneNumbers = (field: string | null) =>
  (field ?? "").split(/[,،]/).map((n) => n.trim()).filter(Boolean)

const digitsOf = (number: string) => number.replace(/\D/g, "")
/** With the country code: an 8-digit number is Kuwaiti. */
const international = (number: string) => {
  const digits = digitsOf(number).replace(/^00/, "")
  return digits.length === 8 ? `965${digits}` : digits
}

export const telLink = (number: string) => `tel:+${international(number)}`

/** Chat with the first number of the field. */
export const whatsappLink = (field: string | null, text?: string) => {
  const [number] = phoneNumbers(field)
  return number
    ? `https://wa.me/${international(number)}${text ? `?text=${encodeURIComponent(text)}` : ""}`
    : null
}

export type ContactNumber = { number: string; tel: string | null; whatsapp: string | null }

/** Each number once, with the ways to reach it. */
export function contactNumbers(settings: { phone: string | null; whatsapp: string | null }): ContactNumber[] {
  const calls = phoneNumbers(settings.phone)
  const chats = phoneNumbers(settings.whatsapp)
  const unique = new Map([...calls, ...chats].reverse().map((n) => [international(n), n]))
  return Array.from(unique)
    .reverse()
    .map(([id, number]) => ({
      number,
      tel: calls.some((n) => international(n) === id) ? telLink(number) : null,
      whatsapp: chats.some((n) => international(n) === id) ? whatsappLink(number) : null,
    }))
}
