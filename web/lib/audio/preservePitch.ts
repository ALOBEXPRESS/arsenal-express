import { frameHold, type TimedScene } from '../timeline'
import { Stretch } from '@soundtouchjs/core'

/** WSOLA changes tempo while retaining the source pitch and stereo alignment. */
export async function stretchStereo(samples: Float32Array, sampleRate: number, rate: number, signal?: AbortSignal): Promise<Float32Array> {
  if (!Number.isFinite(rate) || rate <= 0) throw new Error('Velocidade de áudio inválida.')
  if (rate === 1) return samples.slice()
  const frames = samples.length / 2
  const target = Math.max(1, Math.round(frames / rate))
  const output = new Float32Array(target * 2)
  const stretch = new Stretch({ sampleRate, createBuffers: true })
  const inputBuffer = stretch.inputBuffer, outputBuffer = stretch.outputBuffer
  if (!inputBuffer || !outputBuffer) throw new Error('Não foi possível iniciar o processamento de áudio.')
  stretch.tempo = rate
  stretch.quickSeek = false
  const chunk = 8192
  // Flush the final processing window with silence; never stretch beyond the clip trim.
  const padding = Math.ceil(sampleRate * 0.5 * Math.max(1, rate))
  let written = 0
  const channel = new MessageChannel()
  try {
    for (let position = 0; position < frames + padding && written < target; position += chunk) {
      signal?.throwIfAborted()
      const count = Math.min(chunk, frames + padding - position)
      const input = new Float32Array(count * 2)
      if (position < frames) input.set(samples.subarray(position * 2, Math.min(frames, position + count) * 2))
      inputBuffer.putSamples(input)
      stretch.process()
      const available = Math.min(outputBuffer.frameCount, target - written)
      if (available) {
        const processed = new Float32Array(available * 2)
        outputBuffer.extract(processed, 0, available)
        outputBuffer.receive(available)
        output.set(processed, written * 2)
        written += available
      }
      // Background tabs throttle timers. Yield through the message queue instead.
      if (written < target) await new Promise<void>(resolve => {
        channel.port1.onmessage = () => resolve()
        channel.port2.postMessage(null)
      })
    }
  } finally {
    channel.port1.close()
    channel.port2.close()
  }
  if (written < target) throw new Error('Não foi possível processar toda a duração do áudio.')
  return output
}

/** Return a trimmed, tempo-corrected buffer scheduled at normal playback rate. */
export async function pitchPreservedClip(context: BaseAudioContext, buffer: AudioBuffer, offset: number, duration: number, rate: number, signal?: AbortSignal) {
  const available = Math.min(duration * rate, Math.max(0, buffer.duration - offset))
  if (rate === 1 || available <= 0) return { buffer, offset, duration: available }
  const start = Math.max(0, Math.round(offset * buffer.sampleRate))
  const frames = Math.min(buffer.length - start, Math.round(available * buffer.sampleRate))
  const stereo = new Float32Array(frames * 2)
  const left = buffer.getChannelData(0), right = buffer.getChannelData(Math.min(1, buffer.numberOfChannels - 1))
  for (let i = 0; i < frames; i++) { stereo[i * 2] = left[start + i]; stereo[i * 2 + 1] = right[start + i] }
  const processed = await stretchStereo(stereo, buffer.sampleRate, rate, signal)
  const result = context.createBuffer(2, processed.length / 2, buffer.sampleRate)
  for (let channel = 0; channel < 2; channel++) {
    const data = result.getChannelData(channel)
    for (let i = 0; i < data.length; i++) data[i] = processed[i * 2 + channel]
  }
  return { buffer: result, offset: 0, duration: Math.min(duration, result.duration) }
}

/** Schedule the clip in two parts when its picture pauses. */
export async function scheduleSceneAudio(context: OfflineAudioContext, buffer: AudioBuffer, scene: TimedScene, target: AudioNode, start: number, signal?: AbortSignal) {
  const hold = frameHold(scene.scene, scene.duration)
  const duration = scene.duration - (hold?.duration ?? 0)
  if (duration <= 0 || scene.trim >= buffer.duration) return
  const prepared = await pitchPreservedClip(context, buffer, scene.trim, duration, scene.rate, signal)
  function play(at: number, offset: number, length: number) {
    if (length <= 0) return
    const source = context.createBufferSource()
    source.buffer = prepared.buffer
    source.connect(target)
    source.start(start + at, prepared.offset + offset, length)
  }
  if (!hold) return play(0, 0, prepared.duration)
  play(0, 0, Math.min(hold.start, prepared.duration))
  play(hold.start + hold.duration, hold.start, prepared.duration - hold.start)
}
