import Link from "next/link"
import Image from "next/image"
import { notFound } from "next/navigation"
import { ChevronLeft, ChevronRight, Mail, MapPin, Phone, Clock, Calendar, User, Heart, ImageIcon, MapIcon, Tag, Users } from "lucide-react"
import { Metadata } from "next"

import { InfoPill } from "@/components/info-pill"
import { ProfesorCard } from "@/components/profesor-card"
import { formatArgentinaDateOnly } from "@/lib/dateUtils"
import { getClubNews } from "@/lib/clubUtils"
import { getAdminClient } from "@/lib/supabase/admin"
import { ClubFollowControl } from "./club-follow-control"
import { PhoneLinks } from "./phone-links"
import { getClubCached, parseClubId } from "./club-data"
import { JsonLd } from "@/components/json-ld"
import type { Club } from "@/lib/clubUtils"
import { clubLocality } from "@/lib/clubLocality"
import { normalizeForSearch } from "@/lib/countries"
import { findLocality } from "@/lib/partidos"
import { firstPhone } from "@/lib/phone"
import { getAllProfesores } from "@/lib/profesorUtils"
import { getImageUrlNullable } from "@/lib/imageUtils"
import { absoluteUrl, breadcrumbJsonLd, organizationRef, pageMetadata, type JsonLdObject } from "@/lib/seo"

// Rendered on the first visit, then cached indefinitely: the empty
// generateStaticParams opts the route into on-demand ISR. Never time-based.
// revalidateClubPages (lib/cache/clubs) purges it on club, news, team,
// tournament, profesor and follow changes. Per-viewer follow state loads client-side.
export const revalidate = false

export function generateStaticParams() {
  return []
}

interface ClubDetailPageProps {
  params: Promise<{
    id: string
  }>
}

// Every title names the sport: "Racing Club" alone doesn't match searches like
// "ajedrez en Avellaneda" or "ajedrez Racing".
function clubTitle(name: string, locality: string | null): string {
  if (normalizeForSearch(name).includes('ajedrez')) {
    return locality && !name.includes(locality) ? `${name} (${locality})` : name
  }
  return locality ? `${name} · Ajedrez en ${locality}` : `${name} · Club de ajedrez`
}

// Generate metadata for better link previews
export async function generateMetadata({ params }: ClubDetailPageProps): Promise<Metadata> {
  const clubId = parseClubId((await params).id)
  const clubData = clubId ? await getClubCached(clubId) : null
  if (!clubId || !clubData) return { title: 'Club no encontrado' }

  const locality = clubLocality(clubData.address)
  const where = locality ? ` en ${locality}` : ''
  const metadata = pageMetadata({
    title: clubTitle(clubData.name, locality),
    description: clubData.affiliated
      ? `${clubData.name}, club de ajedrez afiliado a FASGBA${where}. Dirección, horarios, contacto, equipos y noticias del club.`
      : `${clubData.name}, club de ajedrez${where} que participa en torneos de FASGBA. Equipos y noticias del club.`,
    path: `/clubes/${clubId}`,
    image: getImageUrlNullable(clubData.image),
  })
  // Non-affiliated clubs only exist as tournament participants: thin pages,
  // kept out of the sitemap and the index, but their links are still followed.
  return clubData.affiliated ? metadata : { ...metadata, robots: { index: false, follow: true } }
}

function clubJsonLd(club: Club, imageUrl: string | null): JsonLdObject {
  const street = club.address?.split('\n')[0].trim()
  const partido = findLocality(club.address)?.partido
  return {
    '@context': 'https://schema.org',
    '@type': 'SportsClub',
    name: club.name,
    sport: 'Ajedrez',
    url: absoluteUrl(`/clubes/${club.id}`),
    image: imageUrl ?? undefined,
    // Free-text field ("WhatsApp 1165727181"): structured data gets the number only.
    telephone: firstPhone(club.telephone) ?? undefined,
    email: club.mail ?? undefined,
    address: street
      ? {
          '@type': 'PostalAddress',
          streetAddress: street,
          addressLocality: clubLocality(club.address) ?? undefined,
          addressRegion: 'Buenos Aires',
          addressCountry: 'AR',
        }
      : undefined,
    // Same City entities as the organization's areaServed and the /ajedrez/<partido> pages.
    containedInPlace: partido ? { '@type': 'City', name: `${partido.name}, Buenos Aires, Argentina` } : undefined,
    memberOf: club.affiliated ? organizationRef : undefined,
  }
}

// Failures throw rather than fall back to empty values, which would be cached.
async function loadClubData(clubId: number) {
  const club = await getClubCached(clubId)
  if (!club) return null

  const supabase = getAdminClient()
  const [news, profesores, followersResult, teamsResult] = await Promise.all([
    getClubNews(clubId, 5),
    getAllProfesores({ clubId }),
    supabase.from('user_follows_club').select('auth_id', { count: 'exact', head: true }).eq('club_id', clubId),
    supabase.from('teams').select('id', { count: 'exact', head: true }).eq('club_id', clubId),
  ])
  const countError = followersResult.error ?? teamsResult.error
  if (countError) throw new Error(`Database error: ${countError.message}`)

  return { club, news, profesores, followersCount: followersResult.count ?? 0, teamsCount: teamsResult.count ?? 0 }
}

const linkClass = "hover:text-foreground hover:underline"

export default async function ClubDetailPage({ params }: ClubDetailPageProps) {
  const clubId = parseClubId((await params).id)
  const data = clubId ? await loadClubData(clubId) : null
  if (!data) notFound()
  const { club, news, profesores, followersCount, teamsCount } = data
  const imageUrl = getImageUrlNullable(club.image)
  const partido = findLocality(club.address)?.partido

  return (
    <>
      <JsonLd
        data={[
          clubJsonLd(club, imageUrl),
          breadcrumbJsonLd([
            { name: 'Inicio', path: '/' },
            { name: 'Clubes', path: '/clubes' },
            { name: club.name, path: `/clubes/${club.id}` },
          ]),
        ]}
      />
      <section className="w-full pt-8 md:pt-12">
        <div className="container space-y-4 px-4 md:px-6">
          <Link
            href="/clubes"
            className="inline-flex items-center gap-1 text-sm font-semibold text-terracotta underline-offset-4 hover:underline"
          >
            <ChevronLeft className="h-4 w-4" />
            Clubes
          </Link>

          <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            <div className="flex h-28 w-28 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-white md:h-36 md:w-36">
              {imageUrl ? (
                <Image
                  src={imageUrl}
                  alt={`Imagen de ${club.name}`}
                  width={144}
                  height={144}
                  unoptimized
                  loading="eager"
                  className="h-full w-full object-contain p-2"
                />
              ) : (
                <ImageIcon className="h-10 w-10 text-muted-foreground" />
              )}
            </div>

            <div className="min-w-0 flex-1 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <h1 className="break-words text-3xl font-bold tracking-tight text-terracotta md:text-4xl">{club.name}</h1>
                <ClubFollowControl clubId={club.id} />
              </div>

              <ul className="space-y-1.5 text-sm text-muted-foreground">
                {club.address && (
                  <li className="flex items-start gap-2">
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-amber" />
                    <span className="break-words">{club.address}</span>
                  </li>
                )}
                {partido && (
                  <li className="flex items-center gap-2">
                    <MapIcon className="h-4 w-4 shrink-0 text-amber" />
                    <Link href={`/ajedrez/${partido.slug}`} className={linkClass}>
                      Más ajedrez en {partido.name}: clubes, clases y torneos
                    </Link>
                  </li>
                )}
                {club.schedule && (
                  <li className="flex items-start gap-2">
                    <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber" />
                    <span className="whitespace-pre-line break-words">{club.schedule}</span>
                  </li>
                )}
                {club.telephone && (
                  <li className="flex items-start gap-2">
                    <Phone className="mt-0.5 h-4 w-4 shrink-0 text-amber" />
                    <span className="break-words">
                      <PhoneLinks value={club.telephone} className={linkClass} />
                    </span>
                  </li>
                )}
                {club.mail && (
                  <li className="flex items-center gap-2">
                    <Mail className="h-4 w-4 shrink-0 text-amber" />
                    <a href={`mailto:${club.mail}`} className={`break-all ${linkClass}`}>{club.mail}</a>
                  </li>
                )}
                {teamsCount > 0 && (
                  <li className="flex items-center gap-2">
                    <Users className="h-4 w-4 shrink-0 text-amber" />
                    <Link href={`/clubes/${club.id}/equipos`} className={linkClass}>
                      {teamsCount} equipo{teamsCount !== 1 ? 's' : ''}
                    </Link>
                  </li>
                )}
                {followersCount > 0 && (
                  <li className="flex items-center gap-2">
                    <Heart className="h-4 w-4 shrink-0 text-amber" />
                    <span>{followersCount} seguidor{followersCount !== 1 ? 'es' : ''}</span>
                  </li>
                )}
              </ul>
            </div>
          </div>
        </div>
      </section>

      <div className="container space-y-10 px-4 pt-6 pb-12 md:px-6 md:pt-8 md:pb-16">
        {profesores.length > 0 && (
          <section className="space-y-4">
            <h2 className="text-2xl font-bold tracking-tight text-terracotta">Clases de ajedrez en {club.name}</h2>
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {profesores.map((profesor) => (
                <ProfesorCard key={profesor.id} profesor={profesor} />
              ))}
            </div>
          </section>
        )}

        {news.length > 0 && (
          <section>
            <div className="max-w-4xl">
              <div className="mb-4 flex items-end justify-between gap-4">
                <h2 className="text-2xl font-bold tracking-tight text-terracotta">Noticias</h2>
                <Link
                  href={`/noticias?club=${club.id}`}
                  className="flex shrink-0 items-center gap-1 text-sm font-bold text-terracotta underline-offset-4 hover:underline"
                >
                  Ver todas
                  <ChevronRight className="h-4 w-4" />
                </Link>
              </div>
              <ul className="space-y-3">
                {news.map((article) => (
                  <li
                    key={article.id}
                    className="group relative space-y-2 rounded-lg border bg-card p-4 transition-colors hover:border-amber"
                  >
                    <h3 className="text-lg font-semibold leading-tight">
                      <Link
                        href={`/noticias/${article.id}`}
                        className="break-words text-terracotta after:absolute after:inset-0 group-hover:underline"
                      >
                        {article.title}
                      </Link>
                    </h3>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
                      <span className="flex items-center gap-1.5">
                        <Calendar className="h-4 w-4" />
                        {formatArgentinaDateOnly(article.date)}
                      </span>
                      {article.author_name && (
                        <span className="flex items-center gap-1.5">
                          <User className="h-4 w-4" />
                          {article.author_name}
                        </span>
                      )}
                    </div>
                    {article.extract && (
                      <p className="line-clamp-3 text-sm text-muted-foreground">{article.extract}</p>
                    )}
                    {article.tags && article.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {article.tags.map((tag) => (
                          <InfoPill key={tag} icon={Tag}>{tag}</InfoPill>
                        ))}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          </section>
        )}
      </div>
    </>
  )
}
