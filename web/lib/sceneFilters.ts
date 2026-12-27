export const SCENE_FILTERS = [
 {id:'none',name:'Sem efeito',description:'Sem filtro.'},
 {id:'gray',name:'Cinza',description:'Tons de cinza suaves, com contraste reduzido.'},
 {id:'black_white',name:'Preto e branco',description:'Monocromático com sombras e contraste marcantes.'},
 {id:'film',name:'Filme',description:'Tons quentes e cores suaves com aparência de cinema.'},
 {id:'neon',name:'Neon',description:'Cores intensas e contraste vibrante.'},
 {id:'dream',name:'Sonho',description:'Luz suave, cores delicadas e um leve desfoque.'},
 {id:'sunset',name:'Pôr do sol',description:'Realça tons dourados e aquece a pele.'},
 {id:'winter',name:'Inverno',description:'Luz fria e cores discretas.'},
 {id:'vintage',name:'Vintage',description:'Sépia suave e contraste baixo.'},
 {id:'drama',name:'Drama',description:'Sombras profundas e cores contidas.'},
 {id:'pastel',name:'Pastel',description:'Tons claros e contraste delicado.'},
 {id:'vivid',name:'Vívido',description:'Realça cores e detalhes com mais luminosidade.'},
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
 case 'sunset':return `sepia(${.48*intensity}) saturate(${n(1,1.55)}) hue-rotate(${-12*intensity}deg)`
 case 'winter':return `sepia(${.3*intensity}) hue-rotate(${165*intensity}deg) saturate(${n(1,.75)})`
 case 'vintage':return `sepia(${.7*intensity}) contrast(${n(1,.85)}) brightness(${n(1,1.06)})`
 case 'drama':return `contrast(${n(1,1.36)}) saturate(${n(1,.62)}) brightness(${n(1,.86)})`
 case 'pastel':return `brightness(${n(1,1.19)}) contrast(${n(1,.79)}) saturate(${n(1,.71)})`
 case 'vivid':return `saturate(${n(1,1.4)}) contrast(${n(1,1.1)}) brightness(${n(1,1.06)})`
 default:return 'none'
 }
}
