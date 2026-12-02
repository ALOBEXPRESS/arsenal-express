export const SCENE_FILTERS = [
 {id:'none',name:'Original',description:'Sem filtro.'},
 {id:'gray',name:'Cinza',description:'Tons de cinza suaves, com contraste reduzido.'},
 {id:'black_white',name:'Preto e branco',description:'Monocromático com sombras e contraste marcantes.'},
 {id:'film',name:'Filme',description:'Tons quentes e cores suaves com aparência de cinema.'},
 {id:'neon',name:'Neon',description:'Cores intensas e contraste vibrante.'},
 {id:'dream',name:'Sonho',description:'Luz suave, cores delicadas e um leve desfoque.'},
] as const
export function sceneFilterCss(metadata: Record<string, any> | null | undefined, height = 1080): string {
 const value=metadata?.scene_filter
 const intensity=typeof value?.intensity==='number'&&Number.isFinite(value.intensity)?Math.max(0,Math.min(1,value.intensity)):1
 if(!intensity)return 'none'
 const n=(base:number,target:number)=>base+(target-base)*intensity
 switch(value?.id){
 case 'gray':return `grayscale(${intensity}) contrast(${n(1,.88)}) brightness(${n(1,1.06)})`
 case 'black_white':return `grayscale(${intensity}) contrast(${n(1,1.45)}) brightness(${n(1,.95)})`
 case 'film':return `sepia(${.32*intensity}) saturate(${n(1,.82)}) contrast(${n(1,1.12)}) brightness(${n(1,1.04)})`
 case 'neon':return `saturate(${n(1,1.9)}) contrast(${n(1,1.22)}) hue-rotate(${10*intensity}deg) brightness(${n(1,1.08)})`
 case 'dream':return `saturate(${n(1,.78)}) contrast(${n(1,.86)}) brightness(${n(1,1.15)}) blur(${Math.max(0,height)/1080*.8*intensity}px)`
 default:return 'none'
 }
}
