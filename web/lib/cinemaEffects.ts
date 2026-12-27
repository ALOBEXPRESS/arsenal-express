export const CINEMA_EFFECTS = [
  { id: 'film', name: 'Filme 35 mm', collection: 'Cinema' },
  { id: 'soft-lens', name: 'Lente suave', collection: 'Cinema' },
  { id: 'handheld', name: 'Câmera na mão', collection: 'Cinema' },
  { id: 'mist', name: 'Névoa de primeiro plano', collection: 'Cinema' },
  { id: 'memory', name: 'Lembrança', collection: 'Novela' },
  { id: 'reveal', name: 'Revelação dramática', collection: 'Novela' },
  { id: 'romance', name: 'Romance em contraluz', collection: 'Novela' },
  { id: 'focus', name: 'Mudança de foco', collection: 'Novela' },
  { id: 'himalayan-gold', name: 'Picos dourados', collection: 'Mestre da Montanha' },
  { id: 'valley-fog', name: 'Bruma do vale', collection: 'Mestre da Montanha' },
  { id: 'mountain-snow', name: 'Neve de altitude', collection: 'Mestre da Montanha' },
  { id: 'master-lamplight', name: 'À luz da lamparina', collection: 'Mestre da Montanha' },
] as const

export interface CinemaEffect {
  id: typeof CINEMA_EFFECTS[number]['id']
  intensity: number
  hidden?: boolean
  fadeIn?: number
  fadeOut?: number
  focusFrom?: number
  focusTo?: number
}

interface EffectLayer {
  duration: number
  time: number
  effects?: CinemaEffect[]
}

export function activeCinemaEffects(layers: EffectLayer[]) {
  return layers.flatMap(({ effects, time, duration }) => {
    if (!Array.isArray(effects) || time < 0 || time >= duration) return []
    return effects.flatMap(effect => {
      if (!effect || effect.hidden || !Number.isFinite(effect.intensity)) return []
      const entry = effect.fadeIn ? Math.min(1, time / effect.fadeIn) : 1
      const exit = effect.fadeOut ? Math.min(1, (duration - time) / effect.fadeOut) : 1
      const strength = Math.min(1, effect.intensity) * Math.min(entry, exit)
      return strength > 0 ? [{ ...effect, strength, time, progress: time / duration }] : []
    })
  })
}

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
type Pose = { x: number; y: number; scale: number; rotation: number }
const buffers = new WeakMap<Context, OffscreenCanvas>()

function frameCopy(ctx: Context, width: number, height: number) {
  let canvas = buffers.get(ctx)
  if (!canvas) {
    canvas = new OffscreenCanvas(width, height)
    buffers.set(ctx, canvas)
  }
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
  const copy = canvas.getContext('2d')!
  copy.clearRect(0, 0, width, height)
  copy.drawImage(ctx.canvas, 0, 0)
  return canvas
}

/** Paint one reframed scene and its effects with the same normalized values in preview and MP4. */
export function drawCinemaFrame(ctx: Context, media: CanvasImageSource, sourceWidth: number, sourceHeight: number,
  width: number, height: number, pose: Pose, filter: string | undefined, effects: ReturnType<typeof activeCinemaEffects>) {
  const unit = Math.min(width, height)
  let x = 0, y = 0, zoom = 1
  for (const effect of effects) {
    const { id, strength, time, progress } = effect
    if (id === 'handheld') {
      x += Math.sin(time * 15) * unit * .015 * strength
      y += Math.sin(time * 19) * unit * .011 * strength
      zoom *= 1 + .06 * strength
    }
    if (id === 'reveal') {
      const approach = Math.min(1, progress * 2)
      zoom *= 1 + .22 * strength * approach * (2 - approach)
    }
  }
  const scale = Math.max(width / sourceWidth, height / sourceHeight) * pose.scale * zoom
  ctx.clearRect(0, 0, width, height)
  ctx.save()
  ctx.translate(width / 2 * (1 + pose.x) + x, height / 2 * (1 - pose.y) + y)
  ctx.rotate(pose.rotation * Math.PI / 180)
  ctx.scale(scale, scale)
  ctx.filter = filter || 'none'
  ctx.drawImage(media, -sourceWidth / 2, -sourceHeight / 2, sourceWidth, sourceHeight)
  ctx.restore()

  for (const { id, strength, time, progress, focusFrom, focusTo } of effects) {
    ctx.save()
    if (id === 'film' || id === 'soft-lens' || id === 'memory') {
      const frame = frameCopy(ctx, width, height)
      ctx.filter = `blur(${unit * (id === 'film' ? .009 : .018) * strength}px)`
      ctx.globalAlpha = strength * (id === 'film' ? .13 : .32)
      ctx.globalCompositeOperation = 'screen'
      ctx.drawImage(frame, 0, 0)
      ctx.globalCompositeOperation = 'source-over'
      ctx.globalAlpha = 1
      ctx.filter = 'none'
    }
    if (id === 'film') {
      let seed = 1 + Math.floor(time * 24)
      const random = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
        return seed / 4294967296
      }
      ctx.globalAlpha = strength * .22
      for (let i = 0; i < 700; i++) {
        ctx.fillStyle = i % 2 ? '#fff' : '#000'
        ctx.fillRect(random() * width, random() * height, unit * .0025, unit * .0025)
      }
    }
    if (id === 'mist' || id === 'romance' || id === 'memory') {
      const center = id === 'mist' ? [width * (.35 + .2 * Math.sin(time)), height] :
        id === 'romance' ? [width * progress, height * .32] : [width / 2, height / 2]
      const radius = Math.hypot(width, height) * (id === 'memory' ? .55 : .65)
      const glow = ctx.createRadialGradient(center[0], center[1], 0, center[0], center[1], radius)
      if (id === 'memory') {
        glow.addColorStop(.35, 'rgba(255,232,209,0)')
        glow.addColorStop(1, `rgba(255,232,209,${strength * .65})`)
      } else {
        const opacity = id === 'mist' ? .42 : .65 * Math.sin(Math.PI * progress)
        glow.addColorStop(0, id === 'mist' ? `rgba(218,232,241,${strength * opacity})` : `rgba(255,160,67,${strength * opacity})`)
        glow.addColorStop(1, 'rgba(255,230,196,0)')
      }
      ctx.fillStyle = glow
      ctx.fillRect(0, 0, width, height)
    }
    if (id === 'himalayan-gold') {
      const light = ctx.createLinearGradient(0, 0, 0, height)
      light.addColorStop(0, `rgba(255,186,93,${strength * .48})`)
      light.addColorStop(.55, 'rgba(255,218,155,0)')
      light.addColorStop(1, `rgba(34,60,89,${strength * .23})`)
      ctx.fillStyle = light
      ctx.fillRect(0, 0, width, height)
    }
    if (id === 'valley-fog') {
      for (let bank = 0; bank < 3; bank++) {
        ctx.save()
        ctx.translate(width * (.18 + bank * .33 + .13 * Math.sin(time * .32 + bank * 1.7)), height * (.77 + bank * .09))
        ctx.scale(width * .65, height * (.14 + bank * .045))
        const fog = ctx.createRadialGradient(0, 0, .08, 0, 0, 1)
        fog.addColorStop(0, `rgba(194,214,229,${strength * (.16 + bank * .055)})`)
        fog.addColorStop(1, 'rgba(194,214,229,0)')
        ctx.fillStyle = fog
        ctx.fillRect(-1, -1, 2, 2)
        ctx.restore()
      }
    }
    if (id === 'mountain-snow') {
      ctx.fillStyle = '#eef6ff'
      for (let flake = 0; flake < Math.round(85 * strength); flake++) {
        const depth = (flake % 5) / 4
        const x = (flake * .61803398875 + time * (.012 + depth * .022)) % 1
        const y = (flake * .41421356237 + time * (.045 + depth * .12)) % 1
        ctx.globalAlpha = .2 + depth * .42
        ctx.beginPath()
        ctx.arc(x * width, y * height, unit * (.0008 + depth * .0022), 0, Math.PI * 2)
        ctx.fill()
      }
    }
    if (id === 'master-lamplight') {
      const x = width * .36
      const y = height * .48
      const glow = ctx.createRadialGradient(x, y, 0, x, y, Math.hypot(width, height) * .62)
      const flicker = .88 + .07 * Math.sin(time * 6) + .05 * Math.sin(time * 11)
      glow.addColorStop(0, `rgba(255,174,87,${strength * .34 * flicker})`)
      glow.addColorStop(.58, 'rgba(255,174,87,0)')
      glow.addColorStop(1, `rgba(25,14,14,${strength * .33})`)
      ctx.fillStyle = glow
      ctx.fillRect(0, 0, width, height)
    }
    if (id === 'focus') {
      const frame = frameCopy(ctx, width, height)
      const from = focusFrom ?? .25
      const to = focusTo ?? .75
      const focusX = width * (from + (to - from) * progress)
      ctx.filter = `blur(${unit * .021 * strength}px)`
      ctx.drawImage(frame, 0, 0)
      ctx.filter = 'none'
      const sharp = frame.getContext('2d')!
      sharp.save()
      sharp.globalCompositeOperation = 'destination-in'
      const mask = sharp.createRadialGradient(focusX, height / 2, unit * .12, focusX, height / 2, unit * .48)
      mask.addColorStop(0, '#fff')
      mask.addColorStop(1, 'transparent')
      sharp.fillStyle = mask
      sharp.fillRect(0, 0, width, height)
      sharp.restore()
      ctx.drawImage(frame, 0, 0)
    }
    ctx.restore()
  }
}
