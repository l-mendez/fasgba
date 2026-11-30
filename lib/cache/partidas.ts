import { revalidatePath, revalidateTag } from 'next/cache'

const GAME_PAGES = '/(public)/torneos/[id]/partidas/[id-partida]'

/**
 * Which cached game pages a mutation touched: one game, every game page (a
 * round or match edit can change several), or none (a new game has no cached
 * page yet; registrations don't show on game pages).
 */
export type GamePages = number | 'all' | 'none'

// Torneo and game pages are cached on first visit (`revalidate = false`), so
// every round, match, game, registration or player mutation must call this.
// Only the affected tournament page is purged: purging all of them would
// re-render every tournament on its next crawl. The 'partidas' tag is the
// sitemap's list of games with a PGN.
export function revalidatePartidasCache(tournamentId: number, games: GamePages) {
  revalidateTag('partidas', 'max')
  revalidatePath(`/torneos/${tournamentId}`)
  if (games === 'all') revalidatePath(GAME_PAGES, 'page')
  else if (games !== 'none') revalidatePath(`/torneos/${tournamentId}/partidas/${games}`)
}

// Tournament-level edits (title, dates, type, delete, chess-results imports)
// show on every torneo and game page of that tournament.
export function revalidateAllTorneoPages() {
  revalidateTag('partidas', 'max')
  revalidatePath('/(public)/torneos/[id]', 'page')
  revalidatePath(GAME_PAGES, 'page')
}
