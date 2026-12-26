type Metadata = Record<string, any> | null | undefined
export type GradientEffect = { enabled?: boolean; color?: string; direction?: string; intensity?: number; start?: number }

const clamp = (value: unknown, fallback = 0) => typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : fallback
function normalizeGradient(gradient: GradientEffect) {
 const color = /^#[0-9a-f]{6}$/i.test(gradient.color || '') ? gradient.color! : '#000000'
 const rgb = [1,3,5].map(i=>parseInt(color.slice(i,i+2),16)).join(',')
 const direction = ['top','bottom','left','right'].includes(gradient.direction || '') ? gradient.direction! : 'bottom'
 return { gradient: gradient.enabled ? clamp(gradient.intensity, .6) : 0, color, rgb, direction, start: Math.min(.99, clamp(gradient.start)) }
}
export function sceneEffects(meta: Metadata) {
 const vignette = meta?.vignette || {}
 const gradients = [meta?.gradient || {}, ...(Array.isArray(meta?.gradients) ? meta.gradients.filter(g => g && typeof g === 'object') : [])].map(normalizeGradient).filter(g => g.gradient > 0)
 return { ...normalizeGradient(meta?.gradient || {}), gradients, vignette:vignette.enabled?clamp(vignette.intensity,.5):0,inner:clamp(vignette.softness,.5)*.85}
}
export function sceneEffectsBackground(meta: Metadata) {
 const effect=sceneEffects(meta), layers:string[]=[]
 if(effect.vignette)layers.push(`radial-gradient(ellipse farthest-corner at center, transparent ${effect.inner*100}%, rgba(0,0,0,${effect.vignette}) 100%)`)
 for(const e of [...effect.gradients].reverse())layers.push(`linear-gradient(to ${e.direction}, rgba(${e.rgb},0) ${e.start*100}%, rgba(${e.rgb},${e.gradient}))`)
 return layers.join(',') || undefined
}
export function drawSceneEffects(ctx:OffscreenCanvasRenderingContext2D,width:number,height:number,meta:Metadata) {
 const effect=sceneEffects(meta);ctx.save()
 for(const e of effect.gradients){
 const horizontal=e.direction==='left'||e.direction==='right'
 const reverse=e.direction==='left'||e.direction==='top'
 const gradient=ctx.createLinearGradient(horizontal?(reverse?width:0):0,horizontal?0:(reverse?height:0),horizontal?(reverse?0:width):0,horizontal?0:(reverse?0:height))
 gradient.addColorStop(e.start,`rgba(${e.rgb},0)`);gradient.addColorStop(1,`rgba(${e.rgb},${e.gradient})`)
 ctx.fillStyle=gradient;ctx.fillRect(0,0,width,height)
 }
 if(effect.vignette){
 ctx.translate(width/2,height/2);ctx.scale(width/2,height/2)
 const gradient=ctx.createRadialGradient(0,0,effect.inner*Math.SQRT2,0,0,Math.SQRT2)
 gradient.addColorStop(0,'rgba(0,0,0,0)');gradient.addColorStop(1,`rgba(0,0,0,${effect.vignette})`)
 ctx.fillStyle=gradient;ctx.fillRect(-1,-1,2,2)
 }
 ctx.restore()
}
