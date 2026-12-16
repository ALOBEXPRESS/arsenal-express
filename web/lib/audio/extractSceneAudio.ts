import { scheduleSceneAudio } from '@/lib/audio/preservePitch'
import { loadAssetAudio } from './loadAssetAudio'
import { audioBufferToWav } from './wav'
import type { TimedScene } from '@/lib/timeline'

/** Bake scene trim and speed into the extracted WAV so its timeline duration is unchanged. */
export async function extractSceneAudio(scene: TimedScene): Promise<File> {
  if (!scene.videoAsset) throw new Error('Esta cena não contém um clipe de vídeo.')
  const sampleRate = 48000
  const context = new OfflineAudioContext(2, Math.ceil(scene.duration * sampleRate), sampleRate)
  const buffer = await loadAssetAudio(scene.videoAsset, context)
  if (!buffer) throw new Error('Este clipe não contém uma faixa de áudio.')
  if (scene.trim >= buffer.duration) throw new Error('O trecho selecionado está fora do áudio do clipe.')
  await scheduleSceneAudio(context, buffer, scene, context.destination, 0)
  const output = await context.startRendering()
  return new File([audioBufferToWav(output)], `Áudio - ${scene.videoAsset.filename.replace(/\.[^.]+$/, '')}.wav`, { type: 'audio/wav' })
}
