// PCM WAV encoder shared by full-project and per-scene audio export.
export function audioBufferToWav(buffer: AudioBuffer): ArrayBuffer {
  const numberOfChannels = buffer.numberOfChannels
  const sampleRate = buffer.sampleRate
  const format = 1 // PCM
  const bitDepth = 16

  const bytesPerSample = bitDepth / 8
  const blockAlign = numberOfChannels * bytesPerSample

  const data = new Float32Array(buffer.length * numberOfChannels)
  for (let i = 0; i < buffer.numberOfChannels; i++) {
    const channelData = buffer.getChannelData(i)
    for (let j = 0; j < buffer.length; j++) {
      data[j * numberOfChannels + i] = channelData[j]
    }
  }

  const dataLength = data.length * bytesPerSample
  const bufferLength = 44 + dataLength
  const arrayBuffer = new ArrayBuffer(bufferLength)
  const view = new DataView(arrayBuffer)

  // WAV header
  const writeString = (offset: number, string: string) => {
    for (let i = 0; i < string.length; i++) {
      view.setUint8(offset + i, string.charCodeAt(i))
    }
  }

  writeString(0, 'RIFF')
  view.setUint32(4, bufferLength - 8, true)
  writeString(8, 'WAVE')
  writeString(12, 'fmt ')
  view.setUint32(16, 16, true) // fmt chunk size
  view.setUint16(20, format, true)
  view.setUint16(22, numberOfChannels, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * blockAlign, true)
  view.setUint16(32, blockAlign, true)
  view.setUint16(34, bitDepth, true)
  writeString(36, 'data')
  view.setUint32(40, dataLength, true)

  // Write PCM samples
  let offset = 44
  for (let i = 0; i < data.length; i++) {
    const sample = Math.max(-1, Math.min(1, data[i]))
    view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true)
    offset += 2
  }

  return arrayBuffer
}
/** Join decoded clips end-to-end at the decoding context's sample rate. */
export function concatenateAudioBuffers(context: BaseAudioContext, clips: AudioBuffer[]): AudioBuffer {
  const channels = Math.max(...clips.map(clip => clip.numberOfChannels))
  const frames = clips.reduce((total, clip) => total + clip.length, 0)
  const output = context.createBuffer(channels, frames, context.sampleRate)
  let offset = 0
  for (const clip of clips) {
    for (let channel = 0; channel < channels; channel++) {
      const source = clip.numberOfChannels === 1 ? 0 : channel
      if (source < clip.numberOfChannels) {
        output.getChannelData(channel).set(clip.getChannelData(source), offset)
      }
    }
    offset += clip.length
  }
  return output
}
