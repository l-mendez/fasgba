import { revalidatePath, revalidateTag } from 'next/cache'
import { revalidateClubPages } from './clubs'

// Invalidate the cached public news pages after a news mutation (create, edit,
// delete). Mirrors the 'news' tag used by getCachedAllNews/getCachedTags in
// app/(public)/noticias/page.tsx and getCachedNews on the home page. Every one
// of those routes is prerendered with `revalidate = false`, so this is their
// only invalidation path. revalidateTag uses the 'max' profile because
// updateTag only works inside Server Actions (it throws in Route Handlers, where
// news is created). Every article page is purged, not just the edited one: each
// links its older/newer neighbour and related news, which a new or deleted
// article changes. Route patterns must include the route group
// ('/(public)/…'): Next tags pages by their file path, so '/noticias/[id]'
// matches nothing.
export function revalidateNewsCache() {
  revalidateTag('news', 'max')
  revalidatePath('/')
  revalidatePath('/noticias')
  revalidatePath('/(public)/noticias/[id]', 'page')
  // Club pages list their latest news.
  revalidateClubPages()
}
