import { deleteMedia } from '@/lib/storage/media'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { createClient } from '@/lib/supabase/client'
import type { Project, CreateProjectInput, UpdateProjectInput } from '@/types/project'

const supabase = createClient()

// Fetch all projects for current user
export function useProjects() {
  return useQuery({
    queryKey: ['projects'],
    queryFn: async () => {
      // Only what the project cards render (skips script/outline/reference_text blobs).
      // RLS adds user_id = auth.uid() → served by idx_projects_user_updated (migration 002).
      const { data, error } = await supabase
        .from('projects')
        .select('id, user_id, name, mode_id, status, config, created_at, updated_at')
        .order('updated_at', { ascending: false })

      if (error) throw error
      
      // Map database fields to frontend type
      return (data || []).filter(project=>!project.config?.archived_into).map(project => ({
        ...project,
        title: project.name,
        mode: project.mode_id === 'news' ? 'script-to-prompt' : 'upload',
        settings: project.config,
      })) as Project[]
    },
  })
}

// Fetch single project by ID
export function useProject(id: string) {
  return useQuery({
    queryKey: ['project', id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('projects')
        .select('*')
        .eq('id', id)
        .single()

      if (error) throw error
      
      // Map database fields to frontend type
      return {
        ...data,
        title: data.name,
        mode: data.mode_id === 'news' ? 'script-to-prompt' : 'upload',
        settings: data.config,
      } as Project
    },
    enabled: !!id,
  })
}

// Create new project
export function useCreateProject() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (input: CreateProjectInput) => {
      // Get current user
      const { data: { user } } = await supabase.auth.getUser()

      if (!user) {
        throw new Error('User not authenticated')
      }

      // Map frontend fields to database fields
      const insertData = {
        name: input.title, // 'title' -> 'name' no schema
        user_id: user.id,
        mode_id: input.mode === 'upload' ? 'custom' : 'news', // map mode
        aspect_ratio: input.settings.output_format === '9:16' ? '9:16' : '16:9', // DB only allows 16:9|9:16; real frame lives in config.output_format
        status: 'draft',
        config: {...input.settings,sequence_creation_required:true,subprojects:[]}, // 'settings' -> 'config' no schema
      }

      const { data, error } = await supabase
        .from('projects')
        .insert([insertData])
        .select()
        .single()

      if (error) {
        throw error // throw the full error object, not just message
      }
      
      // Map database fields back to frontend type
      return {
        ...data,
        title: data.name,
        mode: input.mode,
        settings: data.config,
      } as unknown as Project
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['projects'] })
    },
    onError: (error: { message?: string; hint?: string; details?: string; code?: string }) => {
      const errorMessage = error?.message || error?.hint || error?.details || 'erro desconhecido'
      const errorCode = error?.code ? ` (código ${error.code})` : ''
      toast.error('Não foi possível criar o projeto', { description: `${errorMessage}${errorCode}` })
    },
  })
}

// Update existing project
export function useUpdateProject() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({ id, updates }: { id: string; updates: UpdateProjectInput }) => {
      const { data, error } = await supabase
        .from('projects')
        .update(updates)
        .eq('id', id)
        .select()
        .single()

      if (error) throw error
      return data as Project
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['projects'] })
      queryClient.invalidateQueries({ queryKey: ['project', data.id] })
    },
  })
}

// Delete project
export function useDeleteProject(afterDelete?: (id: string) => Promise<void>) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (id: string) => {
      // Remove the project's media from Storage first (DB rows cascade, files don't)
      const { data: files, error: listError } = await supabase.from('assets').select('id').eq('project_id', id)
      if (listError) throw listError
      for (const file of files || []) await deleteMedia(file.id)

      const { error } = await supabase
        .from('projects')
        .delete()
        .eq('id', id)

      if (error) throw error
    },
    onSuccess: async (_, id) => {
      try {
        await afterDelete?.(id)
      } finally {
        queryClient.setQueryData<Project[]>(['projects'], rows => rows?.filter(row => row.id !== id))
        void queryClient.invalidateQueries({ queryKey: ['projects'] })
      }
    },
  })
}

/** Save only the canvas format, preserving timeline and assembly settings. */
export function useSetOutputFormat() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, format, subId }: { id: string; format: import('@/types/project').OutputFormat; subId?: string }) => {
      const { patchProjectConfig } = await import('./useScenes')
      if (subId) {
        const { data, error } = await supabase.from('projects').select('config').eq('id', id).single()
        if (error) throw error
        const { getSubprojects } = await import('@/lib/subprojects')
        await patchProjectConfig(id, {
          subprojects: getSubprojects(data.config).map(s => s.id === subId
            ? { ...s, source_settings: { ...s.source_settings, output_format: format } } : s),
        })
      } else await patchProjectConfig(id, { output_format: format })
      return { id, format }
    },
    onSuccess: ({ id }) => {
      queryClient.invalidateQueries({queryKey:['project',id]})
      queryClient.invalidateQueries({ queryKey: ['projects'] })
    },
  })
}
