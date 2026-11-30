import { Suspense } from "react"
import Link from "next/link"
import { Plus } from "lucide-react"
import { createClient } from "@/lib/supabase/server"
import { getAdminClient } from "@/lib/supabase/admin"
import { getAuthorsById } from "@/lib/auth/authors"

// Mark this page as dynamic since it requires server-side authentication
export const dynamic = 'force-dynamic'

import { Button } from "@/components/ui/button"
import { AdminContentSkeleton } from "@/components/admin-loading-skeletons"
import { AdminPageHeader } from "@/components/admin-page-header"
import { NewsTable, type News } from "@/components/news-table"
import { ErrorAlert } from "@/components/error-alert"

// Server-side function to fetch news data
async function fetchNews(): Promise<News[]> {
  try {
    const supabase = await createClient()
    
    // Check if the current user is an admin
    const { data: { user }, error: authError } = await supabase.auth.getUser()
    
    if (authError || !user) {
      throw new Error('No tienes acceso a esta información')
    }

    // Check if user is an admin
    const { data: adminData, error: adminError } = await supabase
      .from('admins')
      .select('auth_id')
      .eq('auth_id', user.id)
      .single()

    if (adminError || !adminData) {
      throw new Error('No tienes permisos de administrador para ver esta información')
    }

    // Fetch all news with club information
    const { data: newsData, error: newsError } = await supabase
      .from('news')
      .select(`
        id,
        title,
        date,
        image,
        extract,
        tags,
        club_id,
        clubs(id, name),
        created_by_auth_id,
        created_at,
        updated_at
      `)
      .order('date', { ascending: false })

    if (newsError) {
      console.error('Error fetching news:', newsError)
      throw new Error('Error al obtener las noticias')
    }

    if (!newsData) {
      return []
    }

    const authorMap = await getAuthorsById(getAdminClient(), newsData.map((news) => news.created_by_auth_id))

    // Transform the news data to match our News interface
    const transformedNews: News[] = newsData.map((item) => {
      const author = item.created_by_auth_id ? authorMap.get(item.created_by_auth_id) : null
      
      return {
        id: item.id,
        title: item.title,
        date: item.date,
        image: item.image,
        extract: item.extract,
        tags: item.tags || [],
        club_id: item.club_id,
        club: item.clubs ? { id: item.clubs.id, name: item.clubs.name } : null,
        created_by_auth_id: item.created_by_auth_id,
        author_email: author?.email,
        author_name: author?.name,
        created_at: item.created_at,
        updated_at: item.updated_at,
      }
    })

    return transformedNews
  } catch (error) {
    console.error('Error fetching news:', error)
    throw error
  }
}

export default function AdminNoticiasPage() {
  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Noticias"
        action={
          <Button asChild>
            <Link href="/noticias/nueva?source=admin">
              <Plus className="h-4 w-4" />
              Nueva noticia
            </Link>
          </Button>
        }
      />
      <Suspense fallback={<AdminContentSkeleton rows={6} />}>
        <AdminNoticiasContent />
      </Suspense>
    </div>
  )
}

async function AdminNoticiasContent() {
  let news: News[] = []
  let error: string | null = null

  try {
    news = await fetchNews()
  } catch (err) {
    error = err instanceof Error ? err.message : "Error al cargar las noticias"
  }

  if (error) {
    return (
      <ErrorAlert message={error} />
    )
  }

  return <NewsTable initialNews={news} />
}
