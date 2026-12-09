// Phone-like runs inside free text ("WhatsApp 11 6572-7181", "4222-1111 / 4333-2222").
export const PHONE_RE = /(\+?\d[\d\s().-]{4,}\d)/g

/** Dialable form of a phone run: digits and a leading "+" only. */
export const dialable = (phone: string) => phone.replace(/[^\d+]/g, '')

/** The first number in a free-text phone field ("Prof. Darío 11-3052-2241" → "1130522241"), or null. */
export function firstPhone(value: string | null | undefined): string | null {
  const match = value?.match(PHONE_RE)?.[0]
  return match ? dialable(match) : null
}
