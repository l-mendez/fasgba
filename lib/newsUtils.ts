import { getAdminClient } from '@/lib/supabase/admin'
import { createClient as createServerClient } from './supabase/server'
import { deleteNewsImages } from './imageUtils.server'
import { getArgentinaDateInputValue } from './dateUtils'
import type { NewsRow } from './db-types'

// Types for News operations
export type News = NewsRow

export interface NewsWithAuthor extends News {
  author_name?: string
  author_email?: string
}

export interface NewsWithClub extends News {
  club?: {
    id: number
    name: string
    address: string | null
  } | null
}

export interface NewsDisplay extends NewsWithAuthor, NewsWithClub {}

export interface CreateNewsInput {
  title: string
  date?: string
  extract?: string
  text: string
  image?: string
  tags?: string[]
  club_id?: number
  created_by_auth_id: string
}

export interface UpdateNewsInput {
  title?: string
  date?: string
  extract?: string
  text?: string
  image?: string | null
  tags?: string[]
  club_id?: number | null
}

// Same columns PostgREST receives as before (it strips whitespace from select).
const NEWS_SELECT = 'id, title, date, image, extract, text, tags, club_id, created_by_auth_id, created_at, updated_at'
const NEWS_WITH_CLUB_SELECT = `${NEWS_SELECT}, club:clubs(id, name, address)` as const
// Cards never show the body, and fetching all of them with it is megabytes of egress.
const NEWS_CARD_WITH_CLUB_SELECT =
  'id, title, date, image, extract, tags, club_id, created_by_auth_id, created_at, updated_at, club:clubs(id, name, address)'

type NewsSelect = typeof NEWS_SELECT | typeof NEWS_WITH_CLUB_SELECT | typeof NEWS_CARD_WITH_CLUB_SELECT

// Maps a news query row to the DTO, keeping the column order of the select and
// only adding `club` when the query joined it.
function toNewsWithClub(
  row: Omit<News, 'text'> & { text?: News['text']; club?: NewsWithClub['club'] }
): NewsWithClub {
  const news: NewsWithClub = {
    id: row.id,
    title: row.title,
    date: row.date,
    image: row.image,
    extract: row.extract,
    text: row.text ?? '',
    tags: row.tags || [],
    club_id: row.club_id,
    created_by_auth_id: row.created_by_auth_id,
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
  if ('club' in row) news.club = row.club
  return news
}

export interface NewsQueryOptions {
  page?: number
  limit?: number
  orderBy?: 'date' | 'title' | 'created_at' | 'updated_at'
  order?: 'asc' | 'desc'
  search?: string
  clubScope?: 'all' | 'federation' | 'clubs' | 'club'
  clubId?: number
  authorId?: string // Now string (UUID) instead of number
  tags?: string[]
  include?: Array<'author' | 'club'>
  /** false skips the article body (returned as ''); only applies with the club join. */
  withText?: boolean
  offset?: number
}

// Generic over the select literal so each call site gets its inferred row type.
function buildNewsListQuery<S extends NewsSelect>(
  select: S,
  filters: Required<Pick<NewsQueryOptions, 'clubScope' | 'orderBy' | 'order' | 'offset' | 'limit'>> &
    Pick<NewsQueryOptions, 'search' | 'clubId' | 'authorId' | 'tags'>
) {
  const { search, clubScope, clubId, authorId, tags, orderBy, order, offset, limit } = filters
  let query = getAdminClient()
    .from('news')
    .select(select, { count: 'exact' })

  // Apply filters
  if (search) {
    query = query.or(`title.ilike.%${search}%,extract.ilike.%${search}%,text.ilike.%${search}%`)
  }

  if (clubScope === 'federation') {
    query = query.is('club_id', null)
  } else if (clubScope === 'club') {
    if (!clubId) {
      throw new Error('clubId is required when clubScope is "club"')
    }
    query = query.eq('club_id', clubId)
  } else if (clubScope === 'clubs') {
    query = query.not('club_id', 'is', null)
  }

  if (authorId) {
    query = query.eq('created_by_auth_id', authorId)
  }

  if (tags && tags.length > 0) {
    query = query.overlaps('tags', tags)
  }

  // Apply ordering and pagination. The 'id' tiebreaker keeps ordering stable
  // across page boundaries when the primary key (e.g. day-granular date) ties.
  query = query
    .order(orderBy, { ascending: order === 'asc' })
    .order('id', { ascending: order === 'asc' })
    .range(offset, offset + limit - 1)

  return query
}

/**
 * Gets all news with filtering and pagination options
 */
export async function getAllNews(options: NewsQueryOptions = {}): Promise<{ data: NewsDisplay[], total: number }> {
  const supabase = getAdminClient()
  const {
    page = 1,
    limit = 10,
    orderBy = 'date',
    order = 'desc',
    search,
    clubScope = 'all',
    clubId,
    authorId,
    tags,
    include = ['author', 'club'],
    withText = true,
    offset: explicitOffset,
  } = options

  const offset = explicitOffset ?? (page - 1) * limit

  const filters = { search, clubScope, clubId, authorId, tags, orderBy, order, offset, limit }
  const { data, error, count } = !include.includes('club')
    ? await buildNewsListQuery(NEWS_SELECT, filters)
    : withText
      ? await buildNewsListQuery(NEWS_WITH_CLUB_SELECT, filters)
      : await buildNewsListQuery(NEWS_CARD_WITH_CLUB_SELECT, filters)

  if (error) {
    console.error('Error fetching news:', error)
    throw new Error('Failed to fetch news')
  }

  // Process the data and fetch author information if needed
  let processedData: NewsDisplay[] = (data || []).map(toNewsWithClub)

  // Fetch author information if included - BATCH fetch to avoid N+1 queries
  if (include.includes('author')) {
    // Collect unique author IDs
    const authorIds = [...new Set(
      processedData
        .map(item => item.created_by_auth_id)
        .filter((id): id is string => id !== null && id !== undefined)
    )]

    // Batch fetch all authors in one call (max 50 at a time to avoid limits)
    const authorMap = new Map<string, { email?: string; name?: string }>()

    if (authorIds.length > 0) {
      try {
        // Fetch users in batches of 50
        const batchSize = 50
        for (let i = 0; i < authorIds.length; i += batchSize) {
          const batchIds = authorIds.slice(i, i + batchSize)
          const { data: usersData } = await supabase.auth.admin.listUsers({
            page: 1,
            perPage: batchSize
          })

          // Filter to only our needed users and map them
          if (usersData?.users) {
            for (const user of usersData.users) {
              if (batchIds.includes(user.id)) {
                const nombre = user.user_metadata?.nombre || ''
                const apellido = user.user_metadata?.apellido || ''
                authorMap.set(user.id, {
                  email: user.email,
                  name: nombre && apellido ? `${nombre} ${apellido}` : (nombre || apellido || undefined)
                })
              }
            }
          }
        }
      } catch (error) {
        console.warn('Could not batch fetch author info:', error)
      }
    }

    // Map author info to news items
    processedData = processedData.map(item => {
      const authorInfo = item.created_by_auth_id ? authorMap.get(item.created_by_auth_id) : undefined
      return {
        ...item,
        author_email: authorInfo?.email,
        author_name: authorInfo?.name
      }
    })
  } else {
    // Add undefined author fields if not including author info
    processedData = processedData.map(item => ({
      ...item,
      author_email: undefined,
      author_name: undefined
    }))
  }

  return {
    data: processedData,
    total: count || 0
  }
}

/**
 * Gets a single news item by ID
 */
export async function getNewsById(id: number, include: Array<'author' | 'club'> = ['author', 'club']): Promise<NewsDisplay | null> {
  const supabase = getAdminClient()
  const { data, error } = include.includes('club')
    ? await supabase.from('news').select(NEWS_WITH_CLUB_SELECT).eq('id', id).single()
    : await supabase.from('news').select(NEWS_SELECT).eq('id', id).single()

  if (error) {
    if (error.code === 'PGRST116') {
      return null // Not found
    }
    console.error('Error fetching news by ID:', error)
    throw new Error('Failed to fetch news')
  }

  const newsData: NewsDisplay = toNewsWithClub(data)

  // Fetch author information if included
  if (include.includes('author')) {
    let author_email: string | undefined = undefined
    let author_name: string | undefined = undefined

    if (newsData.created_by_auth_id) {
      try {
        const { data: userData, error: userError } = await supabase.auth.admin.getUserById(newsData.created_by_auth_id)

        if (!userError && userData.user) {
          author_email = userData.user.email || undefined
          const nombre = userData.user.user_metadata?.nombre || ''
          const apellido = userData.user.user_metadata?.apellido || ''
          author_name = nombre && apellido ? `${nombre} ${apellido}` : (nombre || apellido || undefined)
        }
      } catch (error) {
        console.warn(`Could not fetch author info for news ${newsData.id}:`, error)
      }
    }

    newsData.author_email = author_email
    newsData.author_name = author_name
  }

  return newsData
}

/**
 * Creates a new news item (initially without images, to be updated after creation)
 */
export async function createNews(input: CreateNewsInput): Promise<News> {
  const supabase = getAdminClient()
  // Create news item first without images to get the ID
  const { data, error } = await supabase
    .from('news')
    .insert({
      title: input.title,
      extract: input.extract,
      text: input.text,
      image: null, // Will be updated after processing
      tags: input.tags || [],
      club_id: input.club_id,
      created_by_auth_id: input.created_by_auth_id,
      date: input.date ?? getArgentinaDateInputValue(),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    })
    .select()
    .single()

  if (error) {
    console.error('Error creating news:', error)
    throw new Error('Failed to create news')
  }

  return data
}

/**
 * Updates a news item (regular update for other operations)
 */
export async function updateNews(id: number, input: UpdateNewsInput): Promise<boolean> {
  const supabase = getAdminClient()
  const updateData: UpdateNewsInput & { updated_at: string } = {
    ...input,
    updated_at: new Date().toISOString()
  }

  const { error } = await supabase
    .from('news')
    .update(updateData)
    .eq('id', id)

  if (error) {
    console.error('Error updating news:', error)
    throw new Error('Failed to update news')
  }

  return true
}

/**
 * Deletes a news item and its associated images from storage
 */
export async function deleteNews(id: number): Promise<boolean> {
  const supabase = getAdminClient()
  try {
    // Check if news exists
    const { data: news, error: fetchError } = await supabase
      .from('news')
      .select('id')
      .eq('id', id)
      .single()

    if (fetchError) {
      console.error('Error fetching news for deletion:', fetchError)
      throw new Error('Failed to fetch news for deletion')
    }

    if (!news) {
      throw new Error('News item not found')
    }

    // Delete all images for this news item using the new organized structure
    await deleteNewsImages(id)

    // Delete the news item from database
    const { error: deleteError } = await supabase
      .from('news')
      .delete()
      .eq('id', id)

    if (deleteError) {
      console.error('Error deleting news from database:', deleteError)
      throw new Error('Failed to delete news')
    }

    return true
  } catch (error) {
    console.error('Error in deleteNews:', error)
    throw error
  }
}

/**
 * Checks if a user can edit/delete a specific news item
 */
export async function canUserEditNews(newsId: number, authId: string): Promise<boolean> {
  const supabase = getAdminClient()
  const { data: news, error } = await supabase
    .from('news')
    .select('created_by_auth_id, club_id')
    .eq('id', newsId)
    .single()

  if (error || !news) {
    return false
  }

  // Check if user is the author
  if (news.created_by_auth_id === authId) {
    return true
  }

  // Check if user is a site admin
  const { data: admin, error: adminError } = await supabase
    .from('admins')
    .select('auth_id')
    .eq('auth_id', authId)
    .single()

  if (!adminError && admin) {
    return true
  }

  // Check if user is a club admin for the club associated with this news
  if (news.club_id) {
    const { data: clubAdmin, error: clubAdminError } = await supabase
      .from('club_admins')
      .select('auth_id')
      .eq('auth_id', authId)
      .eq('club_id', news.club_id)
      .single()

    if (!clubAdminError && clubAdmin) {
      return true
    }
  }

  return false
}

/**
 * Gets news count for statistics
 */
export async function getNewsCount(filters: Partial<NewsQueryOptions> = {}): Promise<number> {
  const supabase = getAdminClient()
  let query = supabase
    .from('news')
    .select('*', { count: 'exact', head: true })

  const clubScope = filters.clubScope ?? 'all'

  if (clubScope === 'federation') {
    query = query.is('club_id', null)
  } else if (clubScope === 'club') {
    if (!filters.clubId) {
      console.error('clubId is required when clubScope is "club"')
      return 0
    }
    query = query.eq('club_id', filters.clubId)
  } else if (clubScope === 'clubs') {
    query = query.not('club_id', 'is', null)
  }

  if (filters.authorId) {
    query = query.eq('created_by_auth_id', filters.authorId)
  }

  if (filters.tags && filters.tags.length > 0) {
    query = query.overlaps('tags', filters.tags)
  }

  const { count, error } = await query

  if (error) {
    console.error('Error getting news count:', error)
    return 0
  }

  return count || 0
}

/**
 * Gets related news based on tags
 */
export async function getRelatedNews(newsId: number, limit: number = 4): Promise<NewsDisplay[]> {
  // First get the current news item to find its tags
  const currentNews = await getNewsById(newsId, [])
  if (!currentNews || !currentNews.tags || currentNews.tags.length === 0) {
    return []
  }

  const { data } = await getAllNews({
    limit,
    tags: currentNews.tags,
    include: ['club']
  })

  // Filter out the current news item
  return data.filter(news => news.id !== newsId)
}

export type AdjacentNews = Pick<NewsRow, 'id' | 'title'>

/**
 * The chronologically older and newer article (by date, then id). Linking every
 * article to its neighbours keeps the whole archive reachable by crawlers: the
 * /noticias listing paginates on the client, so older articles have no other link.
 */
export async function getAdjacentNews(
  newsId: number,
  date: string | null
): Promise<{ older: AdjacentNews | null; newer: AdjacentNews | null }> {
  if (!date) return { older: null, newer: null }
  const supabase = getAdminClient()
  const [older, newer] = await Promise.all([
    supabase
      .from('news')
      .select('id, title')
      .or(`date.lt.${date},and(date.eq.${date},id.lt.${newsId})`)
      .order('date', { ascending: false })
      .order('id', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('news')
      .select('id, title')
      .or(`date.gt.${date},and(date.eq.${date},id.gt.${newsId})`)
      .order('date', { ascending: true })
      .order('id', { ascending: true })
      .limit(1)
      .maybeSingle(),
  ])
  if (older.error || newer.error) {
    console.error('Error fetching adjacent news:', older.error ?? newer.error)
  }
  return { older: older.data ?? null, newer: newer.data ?? null }
}

/**
 * Gets unique tags from all news
 */
export async function getAllNewsTags(): Promise<string[]> {
  const supabase = getAdminClient()
  try {
    const { data, error } = await supabase
      .from('news')
      .select('tags')

    if (error) {
      console.error('Error fetching news tags with service client:', error)
      
      // Try with server client as fallback
      try {
        const serverClient = await createServerClient()
        const { data: serverData, error: serverError } = await serverClient
          .from('news')
          .select('tags')
        
        if (serverError) {
          console.error('Error fetching news tags with server client:', serverError)
          return []
        }
        
        const allTags = new Set<string>()
        serverData?.forEach(item => {
          if (item.tags && Array.isArray(item.tags)) {
            item.tags.forEach(tag => allTags.add(tag))
          }
        })

        return Array.from(allTags).sort()
      } catch (serverError) {
        console.error('Server client fallback failed:', serverError)
        return []
      }
    }

    const allTags = new Set<string>()
    data?.forEach(item => {
      if (item.tags && Array.isArray(item.tags)) {
        item.tags.forEach(tag => allTags.add(tag))
      }
    })

    return Array.from(allTags).sort()
  } catch (error) {
    console.error('Error in getAllNewsTags:', error)
    
    // Try with server client as final fallback
    try {
      const serverClient = await createServerClient()
      const { data: serverData, error: serverError } = await serverClient
        .from('news')
        .select('tags')
      
      if (serverError) {
        console.error('Final fallback failed:', serverError)
        return []
      }
      
      const allTags = new Set<string>()
      serverData?.forEach(item => {
        if (item.tags && Array.isArray(item.tags)) {
          item.tags.forEach(tag => allTags.add(tag))
        }
      })

      return Array.from(allTags).sort()
    } catch (finalError) {
      console.error('All fallbacks failed:', finalError)
      return []
    }
  }
}
