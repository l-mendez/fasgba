import { cache } from "react"
import { notFound } from "next/navigation"
import { getAdminClient } from "@/lib/supabase/admin"
import {
  getTournamentWithDatesById,
  transformTournamentToDisplay,
} from "@/lib/tournamentUtils"
import { getTournamentGames, getTournamentRounds, type GameDisplay } from "@/lib/gameUtils"
import TournamentClient from "@/components/tournament/tournament-client"
import { Metadata } from "next"
import { JsonLd } from "@/components/json-ld"
import { getImageUrlNullable } from "@/lib/imageUtils"
import { findLocality } from "@/lib/partidos"
import type { TournamentDisplay } from "@/lib/tournament/types"
import {
  absoluteUrl,
  breadcrumbJsonLd,
  FEDERATION_FULL_NAME,
  LOGO_URL,
  organizationRef,
  pageMetadata,
  withContext,
  type JsonLdObject,
} from "@/lib/seo"

// Rendered on the first visit, then cached indefinitely: the empty
// generateStaticParams opts the route into on-demand ISR. Never time-based.
// revalidatePartidasCache / revalidateTorneosCache (lib/cache) purge it.
export const revalidate = false

export function generateStaticParams() {
  return []
}

// One query per render, shared by generateMetadata and the page.
const getTournament = cache(async (id: number) =>
  getTournamentWithDatesById(getAdminClient(), id)
)

interface PageProps {
  params: Promise<{
    id: string
  }>
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params
  const tournamentId = parseInt(id, 10)
  
  if (isNaN(tournamentId)) {
    return {
      title: 'Torneo no encontrado',
      description: 'El torneo solicitado no existe.',
    }
  }

  try {
    const tournament = await getTournament(tournamentId)

    if (tournament) {
      return pageMetadata({
        title: tournament.title,
        description: tournamentDescription(tournament),
        path: `/torneos/${tournament.id}`,
        image: getImageUrlNullable(tournament.image),
      })
    }
  } catch (error) {
    console.error('Error generating metadata:', error)
  }
  
  return {
    title: 'Torneo',
    description: 'Información del torneo de ajedrez',
  }
}

export default async function TournamentPage({ params }: PageProps) {
  const { id } = await params
  const tournamentId = parseInt(id, 10)
  
  if (isNaN(tournamentId)) {
    notFound()
  }

  // A missing tournament is a 404; a database failure must surface as a 5xx so
  // crawlers retry later instead of dropping the page from the index.
  const { tournament, gamesByRound, totalRounds, registeredTeams } = await loadTournament(tournamentId)

  return (
    <>
      <JsonLd
        data={[
          tournamentJsonLd(tournament),
          breadcrumbJsonLd([
            { name: 'Inicio', path: '/' },
            { name: 'Torneos', path: '/torneos' },
            { name: tournament.title, path: `/torneos/${tournament.id}` },
          ]),
        ]}
      />
      {/* No Suspense boundary here: React outlines a large one into a hidden
          <div> after the footer, so crawlers that don't run JS see an empty <main>. */}
      <TournamentClient
        tournament={tournament}
        initialGamesByRound={gamesByRound}
        initialTotalRounds={totalRounds}
        tournamentId={tournamentId}
        registeredTeams={registeredTeams}
      />
    </>
  )
}

// Shared by the meta description and the SportsEvent JSON-LD, so events
// without an organizer-written description still carry one.
const tournamentDescription = ({ title, description }: { title: string; description: string | null }) =>
  withContext(description, `Torneo de ajedrez ${title}: fechas, inscripción, rondas y resultados.`)

// Tournament dates are local calendar days; emit them as plain YYYY-MM-DD.
const isoDay = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

// Venue fields are free text: only text with a street number is a street
// address ("Sedes rotativas" or a bare venue name is not), and the locality is
// the known one named in the address, else in the venue name.
function tournamentAddress({ place, location }: TournamentDisplay): JsonLdObject {
  const street = location || place
  return {
    '@type': 'PostalAddress',
    streetAddress: street && /\d/.test(street) ? street : undefined,
    addressLocality: (findLocality(location) ?? findLocality(place))?.locality,
    addressRegion: 'Buenos Aires',
    addressCountry: 'AR',
  }
}

function tournamentJsonLd(tournament: TournamentDisplay): JsonLdObject {
  const image = getImageUrlNullable(tournament.image)
  return {
    '@context': 'https://schema.org',
    '@type': 'SportsEvent',
    name: tournament.title,
    description: tournamentDescription(tournament),
    sport: 'Ajedrez',
    url: absoluteUrl(`/torneos/${tournament.id}`),
    startDate: isoDay(tournament.start_date),
    endDate: isoDay(tournament.end_date ?? tournament.start_date),
    eventStatus: 'https://schema.org/EventScheduled',
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    image: image ? [image] : [LOGO_URL],
    location: {
      '@type': 'Place',
      name: tournament.place || tournament.location || FEDERATION_FULL_NAME,
      address: tournamentAddress(tournament),
    },
    organizer: organizationRef,
  }
}

async function loadTournament(tournamentId: number) {
  const supabase = getAdminClient()
  const tournamentWithDates = await getTournament(tournamentId)

  if (!tournamentWithDates) {
    notFound()
  }

  const tournament = transformTournamentToDisplay(tournamentWithDates)

  // Fetch game data, rounds count, registered teams, and team players in parallel
  const [gamesByRound, totalRounds, registeredTeamsResult, teamPlayersResult] = await Promise.all([
    getTournamentGames(tournamentId, tournament.tournament_type || 'individual'),
    getTournamentRounds(tournamentId),
    tournament.tournament_type === 'team'
      ? supabase
          .from('tournament_teams')
          .select('team_id, teams(id, name, club_id, clubs(id, name))')
          .eq('tournament_id', tournamentId)
      : Promise.resolve({ data: [], error: null }),
    tournament.tournament_type === 'team'
      ? supabase
          .from('tournament_team_players')
          .select('team_id, players(id, full_name, fide_id, rating)')
          .eq('tournament_id', tournamentId)
      : Promise.resolve({ data: [], error: null })
  ])

  // A failed query must not be cached as a tournament without teams.
  const queryError = registeredTeamsResult.error ?? teamPlayersResult.error
  if (queryError) throw new Error(`Database error: ${queryError.message}`)

  // Group players by team
  const playersByTeam: Record<number, { id: number; full_name: string; fide_id?: string; rating?: number }[]> = {}
  for (const entry of teamPlayersResult.data || []) {
    const teamId = entry.team_id
    // Players not assigned to a team can't be listed under one.
    if (teamId === null) continue
    if (!playersByTeam[teamId]) playersByTeam[teamId] = []
    if (entry.players) {
      const { fide_id, rating, ...player } = entry.players
      playersByTeam[teamId].push({ ...player, fide_id: fide_id ?? undefined, rating: rating ?? undefined })
    }
  }

  const registeredTeams = (registeredTeamsResult.data || []).map((t) => ({
    team_id: t.team_id,
    name: t.teams?.name || '',
    club_id: t.teams?.club_id ?? null,
    club_name: t.teams?.clubs?.name || '',
    players: playersByTeam[t.team_id] || [],
  }))

  return { tournament, gamesByRound: withoutMoves(gamesByRound), totalRounds, registeredTeams }
}

// The round list never shows moves; each game page loads its own PGN. Sending
// every game's PGN and FEN to the client tripled the size of large tournaments.
function withoutMoves(gamesByRound: Record<number, GameDisplay[]>): Record<number, GameDisplay[]> {
  return Object.fromEntries(
    Object.entries(gamesByRound).map(([round, games]) => [
      round,
      games.map((game) => ({ ...game, pgn: undefined, fen: undefined })),
    ])
  )
}
