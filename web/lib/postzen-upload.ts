export type PresignResponse = {
  ticket: string
  publicUrl: string
  mediaId: string
}

/**
 * Solicita URL presigned do PostZen para upload direto
 */
export async function requestPresignedUpload(
  filename: string,
  contentType: string,
  size: number
): Promise<PresignResponse> {
  const response = await fetch('/api/tiktok/presign', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ filename, contentType, size }),
  })

  if (!response.ok) {
    const error = await response.json()
    throw new Error(error.error || 'Falha ao solicitar URL de upload')
  }

  return response.json()
}

/**
 * Faz upload do arquivo via API route (proxy para PostZen)
 * Necessário por causa de problemas de CORS no Cloudflare R2
 */
export async function uploadToPostZen(
  file: File,
  ticket: string,
  onProgress?: (progress: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()

    // Monitorar progresso
    if (onProgress) {
      xhr.upload.addEventListener('progress', (e) => {
        if (e.lengthComputable) {
          const percentComplete = (e.loaded / e.total) * 100
          onProgress(Math.round(percentComplete))
        }
      })
    }

    xhr.addEventListener('load', () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve()
      } else {
        reject(new Error(`Upload falhou: ${xhr.status} ${xhr.statusText}`))
      }
    })

    xhr.addEventListener('error', () => {
      reject(new Error('Erro na conexão durante o upload'))
    })

    xhr.addEventListener('abort', () => {
      reject(new Error('Upload cancelado'))
    })

    // PUT via proxy para evitar CORS
    xhr.open('PUT', '/api/tiktok/presign')
    xhr.setRequestHeader('X-Upload-Ticket', ticket)
    xhr.send(file)
  })
}

/**
 * Função all-in-one: solicita presigned URL e faz upload
 */
export async function uploadVideoToPostZen(
  file: File,
  onProgress?: (progress: number) => void
): Promise<{ publicUrl: string; mediaId: string }> {
  // 1. Solicitar presigned URL
  const { ticket, publicUrl, mediaId } = await requestPresignedUpload(file.name, file.type, file.size)

  // 2. Upload via proxy para PostZen
  await uploadToPostZen(file, ticket, onProgress)

  // 3. Retornar URL pública
  return { publicUrl, mediaId }
}
