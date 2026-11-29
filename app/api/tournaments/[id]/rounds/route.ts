import { getAdminClient } from '@/lib/supabase/admin'
import { NextRequest } from 'next/server'
import { apiSuccess, handleError, notFoundError, validationError, noContent, unauthorizedError, forbiddenError } from '@/lib/utils/apiResponse'
import { ERROR_MESSAGES } from '@/lib/utils/constants'
import { authenticateAndAuthorize } from '@/lib/middleware/tournamentAuth'
import { z } from 'zod'
import { revalidatePartidasCache } from '@/lib/cache/partidas'

// Validation schemas
const roundSchema = z.object({
  round_number: z.number().int().min(1, 'Round number must be at least 1').max(20, 'Too many rounds'),
})

interface RouteParams {
  params: Promise<{
    id: string
  }>
}

// GET /api/tournaments/[id]/rounds - Get all rounds for a tournament
export async function GET(request: NextRequest, { params }: RouteParams) {
  const serverSupabase = getAdminClient()
  try {
    const { id: tournamentId } = await params
    const tournamentIdNum = parseInt(tournamentId, 10)
    
    if (isNaN(tournamentIdNum) || tournamentIdNum <= 0) {
      return validationError('Invalid tournament ID')
    }

    // Check if tournament exists
    const { data: tournament, error: tournamentError } = await serverSupabase
      .from('tournaments')
      .select('id, tournament_type')
      .eq('id', tournamentIdNum)
      .single()

    if (tournamentError || !tournament) {
      return notFoundError(ERROR_MESSAGES.TOURNAMENT_NOT_FOUND)
    }

    // Get all rounds for the tournament
    const { data: rounds, error } = await serverSupabase
      .from('rounds')
      .select('*')
      .eq('tournament_id', tournamentIdNum)
      .order('round_number', { ascending: true })

    if (error) {
      console.error('Error fetching rounds:', error)
      throw new Error('Failed to fetch tournament rounds')
    }

    // Calculate total rounds count
    const totalRounds = rounds ? rounds.length : 0

    return apiSuccess({ 
      rounds: rounds || [], 
      totalRounds,
      tournament_id: tournamentIdNum,
      tournament_type: tournament.tournament_type 
    })
  } catch (error) {
    return handleError(error)
  }
}

// POST /api/tournaments/[id]/rounds - Create a new round for a tournament
export async function POST(request: NextRequest, { params }: RouteParams) {
  const serverSupabase = getAdminClient()
  try {
    const { id: tournamentId } = await params
    const tournamentIdNum = parseInt(tournamentId, 10)
    
    if (isNaN(tournamentIdNum) || tournamentIdNum <= 0) {
      return validationError('Invalid tournament ID')
    }

    // Authenticate and authorize user
    try {
      await authenticateAndAuthorize(request, tournamentIdNum)
    } catch (authError) {
      if (authError instanceof Error) {
        switch (authError.message) {
          case 'UNAUTHORIZED':
            return unauthorizedError(ERROR_MESSAGES.UNAUTHORIZED)
          case 'FORBIDDEN':
            return forbiddenError('No tienes permisos para gestionar este torneo')
          case 'TOURNAMENT_NOT_FOUND':
            return notFoundError(ERROR_MESSAGES.TOURNAMENT_NOT_FOUND)
          default:
            throw authError
        }
      }
      throw authError
    }

    const body = await request.json()
    const validatedData = roundSchema.parse(body)

    // Check if tournament exists (already done in auth, but keeping for consistency)
    const { data: tournament, error: tournamentError } = await serverSupabase
      .from('tournaments')
      .select('id')
      .eq('id', tournamentIdNum)
      .single()

    if (tournamentError || !tournament) {
      return notFoundError(ERROR_MESSAGES.TOURNAMENT_NOT_FOUND)
    }

    // Check if round number already exists for this tournament
    const { data: existingRound, error: checkError } = await serverSupabase
      .from('rounds')
      .select('id')
      .eq('tournament_id', tournamentIdNum)
      .eq('round_number', validatedData.round_number)
      .single()

    if (checkError && checkError.code !== 'PGRST116') {
      console.error('Error checking existing round:', checkError)
      throw new Error('Failed to check existing round')
    }

    if (existingRound) {
      return validationError(`Round ${validatedData.round_number} already exists for this tournament`)
    }

    // Create the round
    const { data: newRound, error: createError } = await serverSupabase
      .from('rounds')
      .insert([{
        tournament_id: tournamentIdNum,
        round_number: validatedData.round_number
      }])
      .select()
      .single()

    if (createError) {
      console.error('Error creating round:', createError)
      throw new Error('Failed to create round')
    }

    revalidatePartidasCache(tournamentIdNum, 'none')
    return apiSuccess(newRound, 201)
  } catch (error) {
    if (error instanceof z.ZodError) {
      const errorMessage = error.issues.map(err => `${err.path.join('.')}: ${err.message}`).join(', ')
      return validationError(`Validation error: ${errorMessage}`)
    }
    return handleError(error)
  }
}

// DELETE /api/tournaments/[id]/rounds - Delete all rounds for a tournament
export async function DELETE(request: NextRequest, { params }: RouteParams) {
  const serverSupabase = getAdminClient()
  try {
    const { id: tournamentId } = await params
    const tournamentIdNum = parseInt(tournamentId, 10)
    
    if (isNaN(tournamentIdNum) || tournamentIdNum <= 0) {
      return validationError('Invalid tournament ID')
    }

    // Authenticate and authorize user
    try {
      await authenticateAndAuthorize(request, tournamentIdNum)
    } catch (authError) {
      if (authError instanceof Error) {
        switch (authError.message) {
          case 'UNAUTHORIZED':
            return unauthorizedError(ERROR_MESSAGES.UNAUTHORIZED)
          case 'FORBIDDEN':
            return forbiddenError('No tienes permisos para gestionar este torneo')
          case 'TOURNAMENT_NOT_FOUND':
            return notFoundError(ERROR_MESSAGES.TOURNAMENT_NOT_FOUND)
          default:
            throw authError
        }
      }
      throw authError
    }

    // Check if tournament exists (already done in auth, but keeping for consistency)
    const { data: tournament, error: tournamentError } = await serverSupabase
      .from('tournaments')
      .select('id')
      .eq('id', tournamentIdNum)
      .single()

    if (tournamentError || !tournament) {
      return notFoundError(ERROR_MESSAGES.TOURNAMENT_NOT_FOUND)
    }

    // Delete all rounds for the tournament (this will cascade to delete games and matches)
    const { error: deleteError } = await serverSupabase
      .from('rounds')
      .delete()
      .eq('tournament_id', tournamentIdNum)

    if (deleteError) {
      console.error('Error deleting rounds:', deleteError)
      throw new Error('Failed to delete tournament rounds')
    }

    revalidatePartidasCache(tournamentIdNum, 'all')
    return noContent()
  } catch (error) {
    return handleError(error)
  }
} 