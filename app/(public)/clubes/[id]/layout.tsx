import { notFound } from "next/navigation"
import { getClubCached, parseClubId } from "./club-data"

// Missing or invalid clubs get a real HTTP 404. Keep this segment free of a
// loading.tsx: its Suspense boundary made React outline the page into a hidden
// <div> after the footer, invisible to crawlers that don't run JS.
export default async function ClubLayout({
  children,
  params,
}: {
  children: React.ReactNode
  params: Promise<{ id: string }>
}) {
  const clubId = parseClubId((await params).id)
  if (!clubId || !(await getClubCached(clubId))) notFound()
  return children
}
