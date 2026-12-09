import { dialable, PHONE_RE } from "@/lib/phone"

// Renders a club phone value, linking only the parts that look like numbers.
export function PhoneLinks({ value, className }: { value: string; className?: string }) {
  return (
    <>
      {value.split(PHONE_RE).map((part, i) =>
        i % 2 === 1 ? (
          <a key={i} href={`tel:${dialable(part)}`} className={className}>
            {part}
          </a>
        ) : (
          part
        )
      )}
    </>
  )
}
