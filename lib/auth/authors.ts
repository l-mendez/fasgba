import type { DbClient } from '@/lib/db-types'

export type Author = { email?: string; name?: string }

/**
 * Email and display name (user_metadata nombre/apellido) for each distinct
 * auth id, one Auth lookup per author. Needs a service-role client. Authors
 * that can't be loaded are left out, so callers fall back to their default.
 */
export async function getAuthorsById(
  supabase: DbClient,
  authIds: Iterable<string | null | undefined>
): Promise<Map<string, Author>> {
  const ids = [...new Set([...authIds].filter((id): id is string => !!id))]
  const authors = new Map<string, Author>()

  await Promise.all(ids.map(async (id) => {
    try {
      const { data, error } = await supabase.auth.admin.getUserById(id)
      if (error || !data.user) return
      const nombre = data.user.user_metadata?.nombre || ''
      const apellido = data.user.user_metadata?.apellido || ''
      authors.set(id, {
        email: data.user.email || undefined,
        name: nombre && apellido ? `${nombre} ${apellido}` : (nombre || apellido || undefined),
      })
    } catch (error) {
      console.warn(`Could not fetch author ${id}:`, error)
    }
  }))

  return authors
}
