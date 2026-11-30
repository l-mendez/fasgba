"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { Heart } from "lucide-react"

import { Button } from "@/components/ui/button"
import { ClubFollowButton } from "@/components/club-follow-button"
import { useAuth } from "@/hooks/useAuth"
import { createClient } from "@/lib/supabase/client"

// The club page is cached and shared by every visitor, so the viewer's follow
// state loads here, in the browser.
export function ClubFollowControl({ clubId }: { clubId: number }) {
  const { isAuthenticated, isLoading } = useAuth()
  const [isFollowing, setIsFollowing] = useState<boolean | null>(null)

  useEffect(() => {
    if (!isAuthenticated) return

    let cancelled = false
    ;(async () => {
      try {
        const { data: { session } } = await createClient().auth.getSession()
        if (!session) return
        const res = await fetch("/api/users/me/followed-clubs", {
          headers: { Authorization: `Bearer ${session.access_token}` },
        })
        if (!res.ok) throw new Error("Failed to load followed clubs")
        const { clubIds } = (await res.json()) as { clubIds: number[] }
        if (!cancelled) setIsFollowing(clubIds.includes(clubId))
      } catch (error) {
        console.error("Error loading follow state:", error)
        if (!cancelled) setIsFollowing(false)
      }
    })()

    return () => { cancelled = true }
  }, [isAuthenticated, clubId])

  if (!isLoading && !isAuthenticated) {
    return (
      <Button asChild variant="outline" size="icon">
        <Link href={`/login?redirect=/clubes/${clubId}`} aria-label="Seguir club" title="Seguir club">
          <Heart />
        </Link>
      </Button>
    )
  }

  // Same footprint while the auth or follow state loads, so nothing shifts.
  if (isLoading || isFollowing === null) {
    return (
      <Button variant="outline" size="icon" disabled aria-label="Seguir club">
        <Heart />
      </Button>
    )
  }

  return <ClubFollowButton clubId={clubId} initialIsFollowing={isFollowing} isUserAuthenticated />
}
