import 'server-only'
import { storageAdmin } from './admin'
import { S3Client, GetObjectCommand, PutObjectCommand, DeleteObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

/** Server-side access only. Never expose these credentials to the browser. */
export function herokuSettings() {
  const account = process.env.R2_ACCOUNT_ID
  const bucket = process.env.R2_BUCKET_NAME
  const accessKeyId = process.env.R2_ACCESS_KEY_ID
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY
  if (!account || !bucket || !accessKeyId || !secretAccessKey) throw new Error('Armazenamento R2 não configurado no servidor.')
  return { account, bucket, accessKeyId, secretAccessKey }
}

export type R2Config = ReturnType<typeof herokuSettings>

export async function resolveDestination(id: string | null): Promise<R2Config> {
  const { data, error } = await storageAdmin().rpc('read_r2_destination', { p_id: id })
  if (error) throw new Error('Falha ao consultar o destino R2.')
  if (data) return data
  if (id !== null) throw new Error('Destino R2 indisponível.')
  return herokuSettings()
}

export function client(config: R2Config) {
  return { bucket: config.bucket, s3: new S3Client({ region: 'auto', endpoint: `https://${config.account}.r2.cloudflarestorage.com`, credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey } }) }
}

export async function signR2Read(key: string, id: string | null = null) {
  const { s3, bucket } = client(await resolveDestination(id))
  return getSignedUrl(s3, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: 3600 })
}

export async function signR2Upload(key: string, contentType: string, contentLength: number, id: string | null = null) {
  const { s3, bucket } = client(await resolveDestination(id))
  return getSignedUrl(s3, new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: contentType, ContentLength: contentLength }), { expiresIn: 300, signableHeaders: new Set(['content-length']) })
}

export async function statR2Object(key: string, id: string | null = null) {
  const { s3, bucket } = client(await resolveDestination(id))
  return s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }))
}

export async function deleteR2Object(key: string, id: string | null = null) {
  const { s3, bucket } = client(await resolveDestination(id))
  await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }))
}

export async function signR2Batch(rows: { asset_id: string; object_key: string; destination_id: string | null }[]) {
  const groups = new Map<string | null, typeof rows>()
  for (const row of rows) {
    if (!groups.has(row.destination_id)) groups.set(row.destination_id, [])
    groups.get(row.destination_id)!.push(row)
  }
  const urls: Record<string, string> = {}
  await Promise.all([...groups].map(async ([id, entries]) => {
    const { s3, bucket } = client(await resolveDestination(id))
    try {
      await Promise.all(entries.map(async row => {
        urls[row.asset_id] = await getSignedUrl(s3, new GetObjectCommand({ Bucket: bucket, Key: row.object_key }), { expiresIn: 3600 })
      }))
    } finally { s3.destroy() }
  }))
  return urls
}
