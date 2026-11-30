import { revalidatePath, revalidateTag } from 'next/cache'
import { revalidateAllTorneoPages } from './partidas'
import { revalidatePartidoPages } from './partidos'

/**
 * Club detail pages (/clubes/[id] and /clubes/[id]/equipos), cached on first
 * visit. One club, or every club when a mutation can touch several (club news,
 * tournament titles, registrations). Purging is cheap: only pages visited
 * again re-render.
 */
export function revalidateClubPages(clubId?: number) {
  if (clubId === undefined) {
    revalidatePath('/(public)/clubes/[id]', 'layout')
    return
  }
  revalidatePath(`/clubes/${clubId}`)
  revalidatePath(`/clubes/${clubId}/equipos`)
}

/** A club's teams changed: its pages, plus torneo pages that show team names. */
export function revalidateClubTeamsCache(clubId: number) {
  revalidateClubPages(clubId)
  revalidateAllTorneoPages()
}

// Invalidate every cached public page that shows club data after a club
// mutation (create, edit, delete, settings change, or image upload/removal).
// The 'clubs' tag mirrors getCachedClubs in app/(public)/clubes/page.tsx (also
// consumed by /noticias and the home page). The paths cover / and /clubes (the
// directory itself) plus /arbitraje and /profesores, which render club names
// through a `clubs(name)` join and would otherwise show a renamed or deleted
// club forever. All four are prerendered with `revalidate = false`, so this is
// their only invalidation path. Every /noticias/[id] page is purged too: they
// are cached on first visit and show the publishing club's name and link.
// /profesores/[id] joins the same club name but is not purged here: it renders
// per request, so it can never hold a stale one.
// revalidateTag with the 'max' profile works in Route Handlers, where these
// mutations run; updateTag throws outside Server Actions.
export function revalidateClubsCache() {
  revalidateTag('clubs', 'max')
  revalidatePath('/')
  revalidatePath('/clubes')
  revalidatePath('/arbitraje')
  revalidatePath('/profesores')
  revalidatePath('/(public)/noticias/[id]', 'page')
  // Registered teams on cached torneo pages show their club's name.
  revalidatePath('/(public)/torneos/[id]', 'page')
  revalidatePartidoPages()
  revalidateClubPages()
}
