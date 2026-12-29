'use client'

import { MAX_MEDIA_UPLOAD_BY_TYPE as MAX_SIZES, MIB } from '@/lib/storage/uploadLimits'
import { useCallback, useState, useRef, useEffect } from 'react'
import { toast } from 'sonner'
import { extractMediaArchive } from '@/lib/archive'
import type { AssetType } from '@/types/project'

interface AssetUploadProps {
  projectId: string
  type: AssetType
  onUpload: (file: File, type: AssetType, signal?: AbortSignal, sequenceId?: string, replaceNarration?: boolean) => Promise<void>
  onArchive?: (name: string, index: number) => Promise<string>
  onVideoSequence?: (name: string) => Promise<string>
  /** Called once after the whole batch finishes */
  allowNarrationReplacement?: boolean
  onBatchEnd: () => void
  onComplete?: () => void
}

const ACCEPT_TYPES: Record<AssetType, string> = {
  video: 'video/mp4,video/webm,video/quicktime',
  audio: 'audio/mpeg,audio/wav,audio/x-m4a',
  image: 'image/jpeg,image/png,image/webp',
  asset: 'image/gif,image/jpeg,image/jpg,video/quicktime,application/json,.lottie,.json,image/png,image/svg+xml',
}

export function AssetUpload({ projectId, type, onUpload, onArchive, onVideoSequence, onComplete, onBatchEnd, allowNarrationReplacement }: AssetUploadProps) {
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])
  const [uploading, setUploading] = useState(false)
  const [uploadCount, setUploadCount] = useState({ current: 0, total: 0 })
  const [dragActive, setDragActive] = useState(false)
  const [replaceNarration, setReplaceNarration] = useState(false)
  const [separateVideos, setSeparateVideos] = useState(false)

  const handleFiles = useCallback(
    async (files: FileList) => {
      if (controller.current && !controller.current.signal.aborted) return
      if (replaceNarration && files.length !== 1) {
        toast.error('Escolha um único áudio para substituir a narração.')
        return
      }
      const batch = new AbortController()
      controller.current = batch
      
      setUploading(true)
      const expanded: { file: File; mediaType: AssetType; archive?: number }[] = []
      const archives: string[] = []
      const ordered = Array.from(files)
      if (type === 'video' && ordered.every(file => /\.(zip|rar)$/i.test(file.name))) {
        ordered.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { numeric: true, sensitivity: 'base' }))
      }
      for (const file of ordered) {
        if (batch.signal.aborted) return
        if ((type === 'video' || type === 'image') && /\.(zip|rar)$/i.test(file.name)) {
          try {
            const media = await extractMediaArchive(file, type === 'image')
            if (type === 'image') {
              expanded.push(...media.map(file => ({ file, mediaType: type })))
              continue
            }
            const index = archives.push(file.name) - 1
            expanded.push(...media.map(file => ({ file, mediaType: file.type.startsWith('image/') ? 'image' as const : 'video' as const, archive: index })))
          }
          catch (error) { toast.error(`Não foi possível abrir ${file.name}`, { description: error instanceof Error ? error.message : String(error) }) }
        } else expanded.push({ file, mediaType: type })
      }
      if (batch.signal.aborted) return
      // Validate all files first
      const validFiles: typeof expanded = []
      const badType: string[] = []
      const tooBig: string[] = []
      for (let i = 0; i < expanded.length; i++) {
        const { file, mediaType } = expanded[i]
        const acceptTypes = ACCEPT_TYPES[mediaType].split(',')
        if (!acceptTypes.some((t) => file.type.match(t))) badType.push(file.name)
        else if (file.size > MAX_SIZES[mediaType]) tooBig.push(`${file.name} (${MAX_SIZES[mediaType] / MIB} MB)`)
        else validFiles.push(expanded[i])
      }
      if (badType.length) toast.error(`${badType.length} arquivo(s) com formato não suportado`, { description: badType.join('\n') })
      if (tooBig.length) toast.error(`${tooBig.length} arquivo(s) acima do limite`, { description: tooBig.join('\n') })

      if (validFiles.length === 0) { controller.current = null; setUploading(false); return }

      setUploading(true)
      setUploadCount({ current: 0, total: validFiles.length })
      
      const failed: string[] = []
      const targets = new Map<number, string>()
      const failedArchives = new Set<number>()
      // Upload files sequentially to avoid overwhelming the server; one failure doesn't stop the batch
      let deferred = false
      try {
        for (let i = 0; i < validFiles.length; i++) {
          if (batch.signal.aborted) return
          const { file, archive, mediaType } = validFiles[i]
          setUploadCount({ current: i + 1, total: validFiles.length })
          try {
            if (archive !== undefined && onArchive && !targets.has(archive) && !failedArchives.has(archive)) {
              try { targets.set(archive, await onArchive(archives[archive], archive)) }
              catch (error) { failedArchives.add(archive); throw error }
            }
            if (archive !== undefined && failedArchives.has(archive)) throw new Error('Não foi possível preparar a sequência deste arquivo.')
            if (batch.signal.aborted) return
            const target = archive === undefined && separateVideos && onVideoSequence ? await onVideoSequence(file.name) : archive === undefined ? undefined : targets.get(archive)
            if (target || type === 'image') deferred = true
            await onUpload(file, mediaType, batch.signal, target, replaceNarration)
          } catch (error) {
            if (batch.signal.aborted) return
            console.error(`Upload failed for ${file.name}:`, error)
            console.error('Error type:', typeof error)
            console.error('Error keys:', error ? Object.keys(error) : 'null')
            console.error('Error string:', String(error))
            const reason = error instanceof Error ? error.message : (error as { message?: string })?.message
            failed.push(`${file.name} — ${reason || 'Falha no envio ou na criação da cena'}`)
          }
        }
      } finally {
        if (deferred) onBatchEnd()
      }
      if (batch.signal.aborted) return
      controller.current = null
      setUploading(false)
      setUploadCount({ current: 0, total: 0 })

      const ok = validFiles.length - failed.length
      if (failed.length > 0) {
        toast.warning(`${ok} enviado(s), ${failed.length} falharam`, { description: failed.join('\n') })
      } else {
        toast.success(`${ok} arquivo(s) enviado(s)`, {
          description: type === 'audio' ? 'Narração pronta pra juntar com as cenas.' : 'Arraste da biblioteca pra timeline ou use “Juntar com áudio”.',
        })
        onComplete?.()
      }
    },
    [type, onUpload, onArchive, onVideoSequence, onComplete, onBatchEnd, separateVideos, replaceNarration]
  )

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault()
      e.stopPropagation()
      setDragActive(false)

      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        handleFiles(e.dataTransfer.files)
      }
    },
    [handleFiles]
  )

  const handleDrag = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true)
    } else if (e.type === 'dragleave') {
      setDragActive(false)
    }
  }, [])

  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      if (e.target.files && e.target.files.length > 0) {
        handleFiles(e.target.files)
      }
    },
    [handleFiles]
  )

  return (
    <>
    {type === 'audio' && allowNarrationReplacement && (
      <label className="mb-4 flex items-start gap-2 text-sm">
        <input type="checkbox" checked={replaceNarration} disabled={uploading}
          onChange={event => setReplaceNarration(event.target.checked)} className="mt-1 accent-primary" />
        <span>
          Substituir narração
          <span className="block text-xs text-muted-foreground">Troca a narração desta sequência por um único arquivo, a partir de 0:00.</span>
        </span>
      </label>
    )}
    <div
      className={`relative border-2 border-dashed rounded-xl p-8 text-center transition-colors ${
        dragActive
          ? 'border-primary bg-primary/10'
          : 'border-border hover:border-primary/50 bg-surface-0'
      }`}
      onDragEnter={handleDrag}
      onDragLeave={handleDrag}
      onDragOver={handleDrag}
      onDrop={handleDrop}
    >
      <input
        type="file"
        id={`upload-${type}-${projectId}`}
        className="hidden"
        accept={type === 'image' || type === 'video' ? `${ACCEPT_TYPES[type]},.zip,.rar` : ACCEPT_TYPES[type]}
        onChange={handleChange}
        disabled={uploading}
        multiple={!replaceNarration}
      />

      <label
        htmlFor={`upload-${type}-${projectId}`}
        className="cursor-pointer block"
      >
        {uploading ? (
          <div className="flex flex-col items-center gap-2">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
            <p className="text-sm text-muted-foreground">
              Enviando {uploadCount.current} de {uploadCount.total}...
            </p>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2">
            <svg
              className="w-8 h-8 text-muted-foreground"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12"
              />
            </svg>
            <p className="text-sm text-muted-foreground">
              Arraste aqui ou clique pra escolher
            </p>
            <p className="text-xs text-muted-foreground">
              {type === 'video' ? 'Vídeos ou arquivo ZIP/RAR · ' : type === 'image' ? 'Imagens ou ZIP/RAR (até 500 MB) · ' : replaceNarration ? 'Um arquivo · ' : 'Vários arquivos · '}até {MAX_SIZES[type] / MIB} MB por arquivo
            </p>
          </div>
        )}
      </label>
    </div>
    </>
  )
}
