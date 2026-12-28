import { randomUUID } from 'node:crypto'
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { isAllowedOrigin } from '@/lib/requestOrigin'
import { storageAdmin } from '@/lib/storage/admin'
import { client, herokuSettings, type R2Config } from '@/lib/storage/r2'

const headers = { 'Cache-Control': 'private, no-store' }
const reply = (data: unknown, status = 200) => Response.json(data, { status, headers })
const input = z.discriminatedUnion('action', [
  z.object({ action: z.literal('import') }),
  z.object({
    action: z.literal('save'),
    name: z.string().trim().min(1).max(80),
    account: z.string().trim().regex(/^[a-f0-9]{32}$/),
    bucket: z.string().trim().regex(/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/),
    accessKeyId: z.string().trim().regex(/^[a-fA-F0-9]{32}$/),
    secretAccessKey: z.string().trim().regex(/^[a-fA-F0-9]{64}$/),
  }),
  z.object({ action: z.literal('select'), projectId: z.string().uuid(), destinationId: z.string().uuid().nullable() }),
])

async function administrator() {
  const db = await createClient()
  const { data: { user } } = await db.auth.getUser()
  if (!user) return null
  const { data } = await db.rpc('system_access_status')
  return data?.allowed && data.isAdmin ? user.id : null
}

export async function GET() {
  const userId = await administrator()
  if (!userId) return reply({ error: 'Acesso restrito ao administrador.' }, 403)
  const db = storageAdmin()
  const [destinations, projects] = await Promise.all([
    db.from('r2_destinations').select('id,name,account,bucket,legacy').order('name'),
    db.from('projects').select('id,name,config,project_r2_destinations(destination_id)').eq('user_id', userId).order('name'),
  ])
  if (destinations.error || projects.error) return reply({ error: 'Falha ao consultar os destinos.' }, 503)
  return reply({ destinations: destinations.data, projects: projects.data.filter(project => !project.config?.archived_into).map(project => {
    const pref = project.project_r2_destinations
    return { id: project.id, title: project.name, destinationId: (Array.isArray(pref) ? pref[0] : pref)?.destination_id ?? null }
  }) })
}

async function verifyBucket(config: R2Config) {
  const { s3, bucket } = client(config)
  const object = { Bucket: bucket, Key: 'connection-tests/' + randomUUID() }
  try {
    await s3.send(new PutObjectCommand({ ...object, Body: 'ok' }))
    try {
      const result = await s3.send(new GetObjectCommand(object))
      if (await result.Body?.transformToString() !== 'ok') throw Error()
    } finally {
      await s3.send(new DeleteObjectCommand(object))
    }
  } finally {
    s3.destroy()
  }
}

export async function POST(request: Request) {
  if (!isAllowedOrigin(request)) return reply({ error: 'Origem inválida.' }, 403)
  const userId = await administrator()
  if (!userId) return reply({ error: 'Acesso restrito ao administrador.' }, 403)
  const parsed = input.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return reply({ error: 'Confira os dados do bucket e as credenciais S3 do R2.' }, 400)
  const command = parsed.data
  const db = storageAdmin()
  if (command.action === 'select') {
    const { data } = await db.from('projects').select('id,config').eq('id', command.projectId).eq('user_id', userId).single()
    if (!data || data.config?.archived_into) return reply({ error: 'Projeto indisponível.' }, 404)
    const prefs = db.from('project_r2_destinations')
    const { error } = command.destinationId
      ? await prefs.upsert({ project_id: data.id, destination_id: command.destinationId })
      : await prefs.delete().eq('project_id', data.id)
    return error ? reply({ error: 'Falha ao escolher o destino.' }, 409) : reply({ ok: true })
  }

  let config: R2Config
  try {
    config = command.action === 'import' ? herokuSettings() : command
    await verifyBucket(config)
  } catch {
    return reply({ error: 'Falha no teste de gravação, leitura ou exclusão. Confira o bucket e as permissões do token R2.' }, 422)
  }
  const { error } = await db.rpc('save_r2_destination', {
    p_name: command.action === 'import' ? 'Conta original' : command.name,
    p_account: config.account, p_bucket: config.bucket, p_legacy: command.action === 'import',
    p_credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
  })
  return error ? reply({ error: 'Não foi possível salvar a conta R2.' }, 503) : reply({ ok: true })
}
