import { cache } from "react"
import { getClubById, type Club } from "@/lib/clubUtils"

export function parseClubId(raw: string): number | null {
  const id = Number(raw)
  return Number.isInteger(id) && id > 0 ? id : null
}

// One club lookup per request, shared by the layout, metadata and pages.
// Only a missing row is null (404). A DB error propagates as a 5xx, so an
// outage tells crawlers to retry later instead of dropping the club pages.
export const getClubCached = cache(async (id: number): Promise<Club | null> => getClubById(id))
