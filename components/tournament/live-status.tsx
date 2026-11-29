"use client"

import { useState, useSyncExternalStore } from "react"
import { CalendarClock, CheckCircle2, ExternalLink, PlayCircle, type LucideIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { InfoPill } from "@/components/info-pill"
import { TOURNAMENT_STATUS_TEXT } from "@/lib/tournamentUtils"
import type { TournamentStatus } from "@/lib/utils/constants"

const STATUS_ICONS: Record<TournamentStatus, LucideIcon> = {
  upcoming: CalendarClock,
  ongoing: PlayCircle,
  past: CheckCircle2,
}

const subscribeNoop = () => () => {}

interface LiveStatusProps {
  /** Status baked into the cached HTML, used until hydration. */
  initial: TournamentStatus
  start: number
  end: number
}

// Torneo pages are cached indefinitely, so the status in the HTML is the one at
// render time. Once mounted, recompute it from the dates against the live clock.
function useLiveStatus({ initial, start, end }: LiveStatusProps): TournamentStatus {
  const hydrated = useSyncExternalStore(subscribeNoop, () => true, () => false)
  const [now] = useState(() => Date.now())
  if (!hydrated) return initial
  if (start > now) return "upcoming"
  return end < now ? "past" : "ongoing"
}

export function TournamentStatusPill(props: LiveStatusProps) {
  const status = useLiveStatus(props)
  return <InfoPill icon={STATUS_ICONS[status]}>{TOURNAMENT_STATUS_TEXT[status]}</InfoPill>
}

export function RegistrationButton({ href, ...props }: LiveStatusProps & { href: string }) {
  if (useLiveStatus(props) !== "upcoming") return null
  return (
    <Button asChild className="mt-auto">
      <a href={href} target="_blank" rel="noopener noreferrer">
        Inscribirse
        <ExternalLink className="h-4 w-4" />
      </a>
    </Button>
  )
}
