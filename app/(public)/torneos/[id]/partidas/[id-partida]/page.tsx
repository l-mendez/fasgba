import { cache } from "react"
import { notFound } from "next/navigation"
import { getAdminClient } from "@/lib/supabase/admin"
import type { DbClient } from "@/lib/db-types"
import {
  getTournamentWithDatesById,
  transformTournamentToDisplay,
} from "@/lib/tournamentUtils"
import { getGameById } from "@/lib/gameUtils"
import { InfoPill } from "@/components/info-pill"
import { formatArgentinaDateOnly } from "@/lib/dateUtils"
import { Calendar, CheckCircle2, ChevronLeft, Clock, Hash, ListOrdered, PlayCircle } from "lucide-react"
import Link from "next/link"
import { Metadata } from "next"
import { JsonLd } from "@/components/json-ld"
import { breadcrumbJsonLd, pageMetadata } from "@/lib/seo"
import ChessGameDisplay from "./components/chess-game-display"

// Rendered on the first visit, then cached indefinitely: the empty
// generateStaticParams opts the route into on-demand ISR. Never time-based.
// revalidatePartidasCache / revalidateTorneosCache (lib/cache) purge it.
export const revalidate = false

export function generateStaticParams() {
  return []
}

// PostgREST embeds many-to-one relations as objects, but the inferred type is an array.
const one = <T,>(value: T | T[] | null | undefined) => (Array.isArray(value) ? value[0] : value)

// Game ids are per table, so make sure the game belongs to the tournament in the URL.
async function gameBelongsToTournament(
  supabase: DbClient,
  gameId: number,
  tournamentId: number,
  tournamentType: string
): Promise<boolean> {
  if (tournamentType === 'team') {
    const { data, error } = await supabase
      .from('match_games')
      .select('match:matches(round:rounds(tournament_id))')
      .eq('id', gameId)
      .maybeSingle()
    if (error) throw new Error(`Database error: ${error.message}`)
    return one(one(data?.match)?.round)?.tournament_id === tournamentId
  }
  const { data, error } = await supabase
    .from('individual_games')
    .select('round:rounds(tournament_id)')
    .eq('id', gameId)
    .maybeSingle()
  // A database error must not be cached as a 404.
  if (error) throw new Error(`Database error: ${error.message}`)
  return one(data?.round)?.tournament_id === tournamentId
}

// One query per render, shared by generateMetadata and the page.
const getTournament = cache(async (id: number) =>
  getTournamentWithDatesById(getAdminClient(), id)
)

// Generate metadata
export async function generateMetadata({ params }: { 
  params: Promise<{ id: string; 'id-partida': string }> 
}): Promise<Metadata> {
  const { id, 'id-partida': partidaId } = await params
  const tournamentId = parseInt(id)
  const gameId = parseInt(partidaId)
  
  try {
    const supabase = getAdminClient()
    const tournament = await getTournament(tournamentId)

    if (!tournament) {
      return { title: 'Partida no encontrada' }
    }

    const type = transformTournamentToDisplay(tournament).tournament_type || 'individual'
    const [game, belongs] = await Promise.all([
      getGameById(gameId, type),
      gameBelongsToTournament(supabase, gameId, tournamentId, type),
    ])

    if (!game || !belongs) {
      return { title: 'Partida no encontrada' }
    }

    const metadata = pageMetadata({
      title: `${game.white} vs ${game.black} · ${tournament.title}`,
      description: `Partida de ajedrez de la ronda ${game.round} entre ${game.white} y ${game.black} en el torneo ${tournament.title}: ${game.pgn ? 'movimientos y PGN' : 'resultado'}.`,
      path: `/torneos/${tournamentId}/partidas/${gameId}`,
    })
    // Without a PGN the page is only a result already shown on the torneo page:
    // keep it out of the index, like the sitemap does, but let crawlers follow it.
    return game.pgn ? metadata : { ...metadata, robots: { index: false, follow: true } }
  } catch {
    return { title: 'Partida' }
  }
}

export default async function GamePage({ params }: { 
  params: Promise<{ id: string; 'id-partida': string }> 
}) {
  const { id, 'id-partida': partidaId } = await params
  const tournamentId = parseInt(id)
  const gameId = parseInt(partidaId)
  
  if (isNaN(tournamentId) || isNaN(gameId)) {
    notFound()
  }

  // A missing tournament or game is a 404; a database failure must surface as a
  // 5xx so crawlers retry later instead of dropping the page from the index.
  const supabase = getAdminClient()
  const tournamentWithDates = await getTournament(tournamentId)
  if (!tournamentWithDates) {
    notFound()
  }

  const tournament = transformTournamentToDisplay(tournamentWithDates)
  const type = tournament.tournament_type || 'individual'
  const [game, belongs] = await Promise.all([
    getGameById(gameId, type),
    gameBelongsToTournament(supabase, gameId, tournamentId, type),
  ])

  if (!game || !belongs) {
    notFound()
  }

  const result = game.result === '*' ? null : game.result.replace(/1\/2/g, '½')

  return (
    <>
      <JsonLd
        data={breadcrumbJsonLd([
          { name: 'Inicio', path: '/' },
          { name: 'Torneos', path: '/torneos' },
          { name: tournament.title, path: `/torneos/${tournamentId}` },
          { name: `${game.white} vs ${game.black}`, path: `/torneos/${tournamentId}/partidas/${gameId}` },
        ])}
      />
      <section className="w-full pt-8 md:pt-12">
        <div className="container space-y-3 px-4 md:px-6">
          <Link
            href={`/torneos/${tournamentId}`}
            className="inline-flex max-w-full items-center gap-1 text-sm font-semibold text-terracotta underline-offset-4 hover:underline"
          >
            <ChevronLeft className="h-4 w-4 shrink-0" />
            <span className="truncate">{tournament.title}</span>
          </Link>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-terracotta md:text-3xl">
              {game.white} vs {game.black}
            </h1>
            {game.whiteTeam && game.blackTeam && (
              <p className="mt-1 text-muted-foreground">
                {game.whiteTeam} vs {game.blackTeam}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-muted-foreground">
            <InfoPill icon={result ? CheckCircle2 : PlayCircle}>{result ?? 'En juego'}</InfoPill>
            <span className="flex items-center gap-1.5">
              <ListOrdered className="h-4 w-4 text-amber" />
              Ronda {game.round}
            </span>
            {game.board && (
              <span className="flex items-center gap-1.5">
                <Hash className="h-4 w-4 text-amber" />
                Mesa {game.board}
              </span>
            )}
            {game.date && (
              <span className="flex items-center gap-1.5">
                <Calendar className="h-4 w-4 text-amber" />
                {formatArgentinaDateOnly(game.date)}
              </span>
            )}
            {game.time && (
              <span className="flex items-center gap-1.5">
                <Clock className="h-4 w-4 text-amber" />
                {game.time.slice(0, 5)}
              </span>
            )}
          </div>
        </div>
      </section>

      <section className="w-full pt-6 pb-12 md:pt-8 md:pb-16">
        <div className="container px-4 md:px-6">
          <ChessGameDisplay game={game} />
        </div>
      </section>
    </>
  )
}
