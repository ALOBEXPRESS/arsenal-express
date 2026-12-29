import JSZip from 'jszip'
import { compareMediaNames } from './mediaOrder'

import { MAX_MEDIA_UPLOAD, MAX_MEDIA_UPLOAD_BY_TYPE, MIB } from './storage/uploadLimits'

const MAX_TOTAL = 500 * MIB
const mime = (name: string) => /\.mp4$/i.test(name) ? 'video/mp4' : /\.webm$/i.test(name) ? 'video/webm' : /\.mov$/i.test(name) ? 'video/quicktime' : /\.jpe?g$/i.test(name) ? 'image/jpeg' : /\.png$/i.test(name) ? 'image/png' : /\.webp$/i.test(name) ? 'image/webp' : ''
const entryLimit = (name: string) => mime(name).startsWith('image/') ? MAX_MEDIA_UPLOAD_BY_TYPE.image : MAX_MEDIA_UPLOAD
const filename = (name: string) => name.split(/[\\/]/).pop() || name

/** Extract supported videos and images in memory, preserving archive modification timestamps. */
export async function extractMediaArchive(archive: File, imagesOnly = false): Promise<File[]> {
  if (archive.size > MAX_TOTAL) throw new Error('Arquivo compactado acima de 500 MB.')
  const supported = (name: string) => imagesOnly ? mime(name).startsWith('image/') : !!mime(name)
  const data = await archive.arrayBuffer()
  const result: File[] = []
  if (/\.rar$/i.test(archive.name)) {
    const { createExtractorFromData } = await import('node-unrar-js')
    const response = await fetch('/unrar.wasm')
    if (!response.ok) throw new Error('Não foi possível carregar o leitor RAR.')
    const extractor = await createExtractorFromData({ data, wasmBinary: await response.arrayBuffer() })
    const headers = [...extractor.getFileList().fileHeaders]
    const selected = headers.filter(h => !h.flags.directory && supported(h.name))
    if (selected.some(h => h.flags.encrypted)) throw new Error('Arquivos protegidos por senha não são suportados.')
    if (selected.some(h => h.unpSize > entryLimit(h.name)) || selected.reduce((n, h) => n + h.unpSize, 0) > MAX_TOTAL) throw new Error('Conteúdo acima do limite de 250 MB por vídeo, 10 MB por imagem ou 500 MB no total.')
    if (selected.length) {
      for (const entry of extractor.extract({ files: selected.map(h => h.name) }).files) {
        if (!entry.extraction) continue
        const h = entry.fileHeader
        const bytes = Uint8Array.from(entry.extraction)
        result.push(new File([bytes.buffer], filename(h.name), { type: mime(h.name), lastModified: Date.parse(h.time) || archive.lastModified }))
      }
    }
  } else {
    const zip = await JSZip.loadAsync(data)
    const entries = Object.values(zip.files).filter(e => !e.dir && supported(e.name))
    let total = 0
    for (const entry of entries) {
      const size = (entry as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize
      if (size == null || size > entryLimit(entry.name) || (total += size) > MAX_TOTAL) throw new Error('Conteúdo acima do limite de 250 MB por vídeo, 10 MB por imagem ou 500 MB no total.')
      const bytes = await entry.async('arraybuffer')
      result.push(new File([bytes], filename(entry.name), { type: mime(entry.name), lastModified: entry.date?.getTime() || archive.lastModified }))
    }
  }
  if (!result.length) throw new Error(imagesOnly ? 'Nenhuma imagem JPG, PNG ou WebP encontrada.' : 'Nenhum vídeo ou imagem compatível encontrado no arquivo.')
  return result.sort((a, b) => compareMediaNames(a.name, b.name))
}
