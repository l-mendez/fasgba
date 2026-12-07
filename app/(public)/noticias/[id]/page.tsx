import { cache } from "react"
import Image from "next/image"
import Link from "next/link"
import { Metadata } from "next"
import { notFound } from "next/navigation"
import { Building2, Calendar, ChevronLeft, Tag, User } from "lucide-react"

import { InfoPill } from "@/components/info-pill"
import { NewsCard } from "@/components/news-card"
import { getAdjacentNews, getNewsById, getRelatedNews } from "@/lib/newsUtils"
import { getImageUrlNullable } from "@/lib/imageUtils"
import { formatArgentinaDateOnly } from "@/lib/dateUtils"
import { buildNoticiasUrl, FEDERATION_NAME } from "@/lib/newsDisplay"
import { extractShortTextFromContentBlocks } from "@/lib/textUtils"
import { NewsContent } from "./news-content"
import { NewsPager } from "./news-pager"
import { JsonLd } from "@/components/json-ld"
import type { NewsDisplay } from "@/lib/newsUtils"
import { absoluteUrl, breadcrumbJsonLd, LOGO_URL, organizationRef, pageMetadata, withContext, type JsonLdObject } from "@/lib/seo"

// Rendered on the first visit, then cached indefinitely: the empty
// generateStaticParams opts the route into on-demand ISR (without it every
// article rendered per request, 1-13 s each). Never time-based.
// revalidateNewsCache and revalidateClubsCache purge every article, since each
// one shows its neighbours, related news and club name.
export const revalidate = false

export function generateStaticParams() {
  return []
}

// One article query per render, shared by generateMetadata and the page.
const getArticle = cache((id: number) => getNewsById(id, ['club', 'author']))

// Generate metadata for better link previews
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params
  const newsId = Number(id)
  const newsItem = Number.isInteger(newsId) ? await getArticle(newsId) : null

  if (!newsItem) {
    return { title: 'Noticia no encontrada' }
  }

  // Extract or plain text, extended with context when it is too short.
  const description = withContext(
    newsItem.extract || (newsItem.text ? extractShortTextFromContentBlocks(newsItem.text, 160) : ''),
    `${newsItem.title}: noticia de ajedrez de FASGBA, la federación de la zona sur.`
  )

  const metadata = pageMetadata({
    title: newsItem.title,
    description,
    path: `/noticias/${newsItem.id}`,
    image: getImageUrlNullable(newsItem.image),
    type: 'article',
  })
  return {
    ...metadata,
    authors: [{ name: newsAuthor(newsItem) }],
    openGraph: {
      ...metadata.openGraph,
      type: 'article',
      publishedTime: newsItem.date ?? undefined,
      modifiedTime: newsItem.updated_at ?? undefined,
      tags: newsItem.tags ?? undefined,
    },
  }
}

const newsAuthor = (newsItem: NewsDisplay) => newsItem.author_name || newsItem.club?.name || FEDERATION_NAME

function newsJsonLd(newsItem: NewsDisplay, imageUrl: string | null): JsonLdObject {
  const url = absoluteUrl(`/noticias/${newsItem.id}`)
  return {
    '@context': 'https://schema.org',
    '@type': 'NewsArticle',
    headline: newsItem.title.slice(0, 110),
    description: newsItem.extract || undefined,
    image: imageUrl ? [imageUrl] : [LOGO_URL],
    datePublished: newsItem.date ?? undefined,
    dateModified: newsItem.updated_at ?? newsItem.date ?? undefined,
    inLanguage: 'es-AR',
    mainEntityOfPage: url,
    url,
    keywords: newsItem.tags?.join(', ') || undefined,
    author: newsItem.author_name
      ? { '@type': 'Person', name: newsItem.author_name }
      : { '@type': 'Organization', name: newsAuthor(newsItem) },
    publisher: organizationRef,
  }
}

function BackLink() {
  return (
    <Link
      href="/noticias"
      className="inline-flex items-center gap-1 text-sm font-semibold text-terracotta underline-offset-4 hover:underline"
    >
      <ChevronLeft className="h-4 w-4" />
      Noticias
    </Link>
  )
}

export default async function NoticiaPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const newsId = Number(id)
  if (!Number.isInteger(newsId)) notFound()

  const newsItem = await getArticle(newsId)
  if (!newsItem) notFound()

  // Fetch related news (limit 3 since the util filters out current after limiting)
  const [related, adjacent] = await Promise.all([
    getRelatedNews(newsItem.id, newsItem.tags, 3),
    getAdjacentNews(newsItem.id, newsItem.date),
  ])
  const relatedNews = related.slice(0, 2)
  const imageUrl = getImageUrlNullable(newsItem.image)
  const tags = newsItem.tags ?? []

  return (
    <>
      <JsonLd
        data={[
          newsJsonLd(newsItem, imageUrl),
          breadcrumbJsonLd([
            { name: 'Inicio', path: '/' },
            { name: 'Noticias', path: '/noticias' },
            { name: newsItem.title, path: `/noticias/${newsItem.id}` },
          ]),
        ]}
      />
      <article className="container max-w-3xl px-4 pt-8 pb-12 md:px-6 md:pt-12 md:pb-16">
        <BackLink />

        <h1 className="mt-4 text-3xl font-bold leading-tight tracking-tight text-terracotta md:text-4xl">
          {newsItem.title}
        </h1>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <Calendar className="h-4 w-4 shrink-0" />
            {formatArgentinaDateOnly(newsItem.date)}
          </span>
          <span className="flex items-center gap-1.5">
            <Building2 className="h-4 w-4 shrink-0" />
            {newsItem.club ? (
              <Link href={`/clubes/${newsItem.club.id}`} className="hover:text-foreground hover:underline">
                {newsItem.club.name}
              </Link>
            ) : (
              FEDERATION_NAME
            )}
          </span>
          {newsItem.author_name && (
            <span className="flex items-center gap-1.5">
              <User className="h-4 w-4 shrink-0" />
              {newsItem.author_name}
            </span>
          )}
        </div>

        {tags.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {tags.map((tag) => (
              <Link
                key={tag}
                href={buildNoticiasUrl({ tag })}
                className="rounded-full hover:[&>span]:border-amber hover:[&>span]:text-foreground"
              >
                <InfoPill icon={Tag}>{tag}</InfoPill>
              </Link>
            ))}
          </div>
        )}

        {imageUrl && (
          <Image
            src={imageUrl}
            alt={newsItem.title}
            width={1200}
            height={800}
            sizes="(max-width: 768px) 100vw, 768px"
            priority
            unoptimized
            className="mt-6 h-auto max-h-[480px] w-full rounded-lg border bg-muted object-contain"
          />
        )}

        <div className="mt-6">
          <NewsContent text={newsItem.text} title={newsItem.title} coverUrl={imageUrl} />
        </div>

        <NewsPager older={adjacent.older} newer={adjacent.newer} />
      </article>

      {relatedNews.length > 0 && (
        <section className="w-full pb-12 md:pb-16">
          <div className="container max-w-3xl px-4 md:px-6">
            <h2 className="mb-4 text-2xl font-bold tracking-tight text-terracotta">Noticias relacionadas</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              {relatedNews.map((news) => (
                <NewsCard key={news.id} news={news} />
              ))}
            </div>
          </div>
        </section>
      )}
    </>
  )
}
