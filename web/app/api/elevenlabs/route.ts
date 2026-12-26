import { streamMusicSubmission } from '@/lib/musicSubmission'
import { isAllowedOrigin } from '@/lib/requestOrigin'
import { fitDaydreamPrompt } from '@/lib/musicPrompt'
import {NextResponse} from 'next/server'
import {z} from 'zod'
import { elevenLabsRequest } from '@/lib/elevenlabsAccounts'
import {createClient} from '@/lib/supabase/server'
import {storageAdmin} from '@/lib/storage/admin'
import { createClient as createAuthClient } from '@supabase/supabase-js'
import { adminApiKey, effectiveApiKey } from '@/lib/apiCredentials'

async function account(){
 const db=await createClient(),{data:{user}}=await db.auth.getUser()
 if(!user)return null
 const {data,error}=await db.rpc('system_access_status')
 return !error&&data?.allowed?{id:user.id,email:user.email,isAdmin:!!data.isAdmin}:null
}
export const maxDuration = 180
export async function POST(request: Request) {
 const fail = (error:string,status:number)=>NextResponse.json({error},{status})
 if(!isAllowedOrigin(request))return fail('Origem inválida.',403)
 const user=await account()
 if(!user)return fail('Entre na sua conta.',401)
 const parsed=z.discriminatedUnion('action',[
   z.object({action:z.literal('music'),prompt:z.string().trim().min(1).max(2000),seconds:z.number().int().min(3).max(60)}),
   z.object({action:z.literal('music-status'),taskId:z.string().min(1).max(256)}),
   z.object({action:z.literal('usage')})
 ]).and(z.object({account:z.string().regex(/^(elevenlabs|google|daydream|musicapi)(:[A-Za-z0-9_@.+-]{1,128})?$/)})).safeParse(await request.json().catch(()=>null))
 if(!parsed.success)return fail('Confira a conta e os parâmetros.',400)
 try {
   const data=parsed.data,key=await effectiveApiKey(user.id,data.account,user.isAdmin)
   if(data.action==='music-status' && data.account.split(':')[0]!=='musicapi')return fail('Provedor inválido.',400)
   const musicapiMusic = data.account.split(':')[0]==='musicapi' && data.action==='music'
   const daydreamMusic = data.account.split(':')[0]==='daydream' && data.action==='music'
   if(!key && !daydreamMusic && !musicapiMusic && !(data.account.startsWith('elevenlabs') && data.action==='music'))return fail('Configure a chave da conta escolhida.',428)
   if(data.account.split(':')[0]==='musicapi'){
     const api='https://api.musicapi.ai/api/v1'
     if(data.action==='usage'){
       if(!key)return fail('Configure a chave MusicAPI.',428)
       const response=await fetch(api+'/get-credits',{headers:{Authorization:'Bearer '+key},signal:request.signal,cache:'no-store'})
       if(!response.ok)return fail('Não foi possível consultar os créditos MusicAPI.',response.status)
       const balance=await response.json()
       return NextResponse.json({remaining:Number(balance.credits||0)+Number(balance.extra_credits||0)})
     }
     if(data.action==='music-status'){
       if(!key)return fail('Configure a chave MusicAPI.',428)
       const response=await fetch(api+'/producer/task/'+encodeURIComponent(data.taskId),{headers:{Authorization:'Bearer '+key},signal:AbortSignal.any([request.signal, AbortSignal.timeout(8000)]),cache:'no-store'})
       const result=await response.json().catch(()=>null)
       if(response.status===202 || result?.code===202)return NextResponse.json({pending:true},{status:202})
       if ([429, 500, 502, 503, 504].includes(response.status)) return NextResponse.json({ pending: true }, { status: 202 })
       if (!response.ok) return fail('Não foi possível consultar o pedido MusicAPI (HTTP '+response.status+').', response.status)
       if (result?.type === 'failed') return NextResponse.json({ error: 'O MusicAPI informou que esta geração falhou.' }, { status: 422, headers: { 'X-Music-Task-State': 'failed' } })
       const clip=Array.isArray(result?.data)?result.data[0]:null
       if(clip?.state==='failed')return NextResponse.json({error:'O MusicAPI informou que esta geração falhou.'},{status:422,headers:{'X-Music-Task-State':'failed'}})
       if(!clip?.audio_url || clip.state === 'running')return NextResponse.json({pending:true},{status:202})
       const audioUrl=new URL(clip.audio_url)
       if(audioUrl.protocol!=='https:' || audioUrl.username || audioUrl.password || !['storage.googleapis.com', 'files.musicapi.ai'].includes(audioUrl.host))return fail('O endereço do áudio MusicAPI não é reconhecido.',502)
       const audio=await fetch(audioUrl,{signal:AbortSignal.any([request.signal, AbortSignal.timeout(12000)]),redirect:'error'})
       if(!audio.ok)return fail('Não foi possível baixar a música gerada.',502)
       const bytes = await audio.arrayBuffer()
       return new Response(bytes,{headers:{'Content-Type':audio.headers.get('content-type')?.startsWith('audio/') ? audio.headers.get('content-type')! : (audioUrl.pathname.endsWith('.mp3') ? 'audio/mpeg' : 'audio/mp4'),'Cache-Control':'no-store'}})
     }

     return streamMusicSubmission(async submissionRequestSignal => {
     const {data:accounts,error}=await storageAdmin().from('user_api_credentials').select('provider').eq('user_id',user.id).or('provider.eq.musicapi,provider.like.musicapi:%').order('provider')
     if(error)return fail('Não foi possível consultar as contas MusicAPI.',503)
     let taskId='', selectedAccount=''
     for(const candidate of [...new Set([data.account,...accounts.map(row=>String(row.provider)), 'musicapi'])]){
       const credential=await effectiveApiKey(user.id,candidate,user.isAdmin)
       if(!credential)continue
       const submissionSignal = AbortSignal.any([submissionRequestSignal, AbortSignal.timeout(60000)])
       const response=await fetch(api+'/producer/create',{method:'POST',headers:{Authorization:'Bearer '+credential,'Content-Type':'application/json'},body:JSON.stringify({task_type:'create_music',sound:'instrumental, no vocals. '+data.prompt,lyrics:'',length:data.seconds}),signal:submissionSignal})
       const result=await response.json().catch(()=>null)
       if(response.ok && result?.task_id){taskId=result.task_id;selectedAccount=candidate;break}
       // Only switch after an explicit rejection. A timeout may already have created a task.
       const creditError = /(?:insufficient|out of|not enough|no remaining)[ _-]+credits?|credits?.{0,40}(?:not enough|insufficient|exhausted|depleted)/i.test(JSON.stringify(result))
       if (!result?.task_id && (response.status === 402 || ([400, 403, 422].includes(response.status) && creditError))) continue
       if (response.status === 403 && !result?.task_id) {
         const balance = await fetch(api+'/get-credits', {
           headers: { Authorization: 'Bearer '+credential },
           signal: submissionSignal,
           cache: 'no-store',
         }).then(res => res.ok ? res.json() : null).catch(() => null)
         const credits = z.object({ credits: z.number().nonnegative(), extra_credits: z.number().nonnegative().default(0) }).safeParse(balance)
         if (credits.success && credits.data.credits + credits.data.extra_credits === 0) continue
       }
       return fail('MusicAPI recusou a geração. Confira a conta e os parâmetros.',response.ok?502:response.status)
     }
     if(!taskId)return fail('Nenhuma conta MusicAPI possui créditos suficientes.',402)
     return NextResponse.json({ taskId, account: selectedAccount }, { status: 202 })
     }, request.signal)
   }
   if(data.action==='music-status')return fail('Provedor inválido.',400)
   if(data.account.split(':')[0]==='daydream'){
     const api = 'https://gen.daydream.live/v1'
     const options = {headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'}, signal:request.signal, cache:'no-store' as const}
     if(data.action==='usage'){
       const result = await fetch(api+'/usage',options)
       if(!result.ok)return fail('Não foi possível consultar o saldo Daydream.',result.status)
       const usage = z.object({used:z.number(),limit:z.number(),songs_left:z.number()}).parse(await result.json())
       return NextResponse.json({used:usage.used,limit:usage.limit,remaining:usage.songs_left})
     }
     const prompt = fitDaydreamPrompt(data.prompt)
     if (!prompt) return fail('Informe a descrição da música.',400)
     const {data:accounts,error} = await storageAdmin().from('user_api_credentials')
       .select('provider').eq('user_id',user.id).or('provider.eq.daydream,provider.like.daydream:%').order('provider')
     if(error)return fail('Não foi possível consultar as contas Daydream.',503)
     const candidates = [...new Set([data.account,...accounts.map(row=>String(row.provider)), 'musicapi'])]
     let created: Response | undefined
     let verifiedEmpty = true
     for(const candidate of candidates){
       const credential = candidate===data.account ? key : await effectiveApiKey(user.id,candidate,user.isAdmin)
       if(!credential)continue
       options.headers.Authorization = 'Bearer '+credential
       created = await fetch(api+'/songs',{...options,method:'POST',body:JSON.stringify({prompt,duration:data.seconds,variations:1})})
       if(created.ok)break
       if(created.status!==402)return fail('O Daydream recusou a geração (HTTP '+created.status+').',created.status)
       const usageResponse = await fetch(api+'/usage',options).catch(() => null)
       const usage = usageResponse?.ok ? await usageResponse.json().catch(()=>null) : null
       if (usage?.songs_left !== 0) verifiedEmpty = false
     }
     if(!created)return fail('Configure uma conta Daydream em Chaves API.',428)
     if(!created.ok)return fail(verifiedEmpty
       ? 'O Daydream confirmou zero gerações restantes nas contas consultadas.'
       : 'O Daydream recusou a geração por faturamento (HTTP 402). Não foi possível confirmar saldo esgotado em todas as contas.',402)
     let song = await created.json()
     const id = encodeURIComponent(z.string().min(1).parse(song.id))
     const deadline = Date.now()+145000
     while(['queued','rendering'].includes(song.status) && Date.now()<deadline){
       await new Promise(resolve=>setTimeout(resolve,2000))
       const status = await fetch(api+'/songs/'+id,options)
       if(!status.ok)return fail('Falha ao consultar a música. Verifique a biblioteca Daydream.',502)
       song = await status.json()
     }
     if(song.status!=='done')return fail('Confira o estado da faixa na biblioteca Daydream antes de gerar novamente.',502)
     const audio = await fetch(api+'/songs/'+id+'/1.mp3',options)
     if(!audio.ok)return fail('Falha ao baixar a faixa da biblioteca Daydream.',502)
     return new Response(audio.body,{headers:{'Content-Type':'audio/mpeg','Cache-Control':'no-store'}})
   }
   if(data.account.split(':')[0]==='google'){
     if(!key)return fail('Configure a chave da conta escolhida.',428)
     if(data.action!=='music')return fail('Consulta disponível apenas para ElevenLabs.',400)
     const response=await fetch('https://generativelanguage.googleapis.com/v1beta/interactions',{
       method:'POST', signal:request.signal,
       headers:{'Content-Type':'application/json','Api-Revision':'2026-05-20','x-goog-api-key':key},
       body:JSON.stringify({model:'lyria-3.5',input:`Crie uma única trilha instrumental de ${data.seconds} segundos, sem voz nem letra. ${data.prompt}`})
     })
     if (!response.ok) {
       const result = await response.json().catch(() => null)
       const reason = typeof result?.error?.status === 'string' ? result.error.status : ''
       const messages: Record<string, string> = {
         UNAUTHENTICATED: 'A chave Google desta conta foi recusada. Confira a chave em Chaves de API.',
         PERMISSION_DENIED: 'Esta chave não tem acesso ao Lyria. Confira as permissões e o faturamento do projeto Google.',
         RESOURCE_EXHAUSTED: 'A cota do Google Lyria desta conta foi atingida. Confira os limites e o faturamento do projeto.',
         NOT_FOUND: 'O modelo Lyria não está disponível para esta conta ou região.',
         INVALID_ARGUMENT: 'O Google não aceitou os dados enviados para criar a música.',
       }
       if (response.status === 429) return fail('O Google informou que a cota do Lyria está indisponível ou foi atingida. O Lyria exige faturamento ativo no projeto da chave. Confira o nível e os limites no Google AI Studio.', 429)
       return fail(messages[reason] || `O Google recusou a geração (HTTP ${response.status}${reason ? ', ' + reason : ''}).`, response.status)
     }
     const output=z.object({steps:z.array(z.object({type:z.string(),content:z.array(z.object({type:z.string(),data:z.string().optional()})).optional()}))}).parse(await response.json())
     const audio=output.steps.filter(s=>s.type==='model_output').flatMap(s=>s.content||[]).find(p=>p.type==='audio'&&p.data)
     if(!audio?.data)return fail('O Google não retornou áudio.',502)
     return new Response(Buffer.from(audio.data,'base64'),{headers:{'Content-Type':'audio/mpeg','Cache-Control':'no-store'}})
   }
   const music=data.action==='music'
   const url='https://api.elevenlabs.io/v1/'+(music?'music':'user/subscription')
   const options = {
     method:music?'POST':'GET',headers:{'Content-Type':'application/json'},
     body:data.action==='music'?JSON.stringify({prompt:data.prompt,music_length_ms:data.seconds*1000,force_instrumental:true}):undefined,
     signal:request.signal,cache:'no-store' as const
   }
   const response = music
     ? await elevenLabsRequest(user.id,data.account,user.isAdmin,url,options)
     : key ? await fetch(url,{...options,headers:{...options.headers,'xi-api-key':key}}) : undefined
   if(!response)return fail('Configure uma conta ElevenLabs em Chaves API.',428)
   if (!response.ok) {
     const body = await response.json().catch(() => null)
     const reason = body?.detail?.code ?? body?.detail?.status
     const messages: Record<string,string> = {
       feature_not_available: 'O plano desta conta não inclui este recurso da API ElevenLabs.',
       paid_plan_required: 'O ElevenLabs exige um plano pago para este recurso.',
       missing_permissions: 'A chave ElevenLabs não tem permissão para esta operação.',
       invalid_api_key: 'O ElevenLabs não reconheceu a chave desta conta.',
       quota_exceeded: 'O ElevenLabs informou que a cota disponível não cobre este pedido.',
       rate_limit_exceeded: 'O limite de pedidos do ElevenLabs foi atingido. Tente novamente em instantes.',
       concurrent_limit_exceeded: 'Aguarde a geração em andamento no ElevenLabs antes de tentar novamente.',
     }
     const code = typeof reason === 'string' && /^[a-z0-9_]{1,80}$/.test(reason) ? reason : ''
     return fail(messages[code] || `O ElevenLabs recusou o pedido (HTTP ${response.status}${code ? ', '+code : ''}).`, response.status)
   }
   if(music)return new Response(response.body,{headers:{'Content-Type':'audio/mpeg','Cache-Control':'no-store'}})
   const subscription=await response.json()
   return NextResponse.json({used:subscription.character_count,limit:subscription.character_limit})
 } catch (cause) {
   const name = cause instanceof Error ? cause.name : 'UnknownError'
   console.error('music service request failed', { action: parsed.data.action, provider: parsed.data.account.split(':')[0], name })
   if (parsed.data.action === 'music-status' && !request.signal.aborted && ['TimeoutError', 'AbortError', 'TypeError'].includes(name)) {
     return NextResponse.json({ pending: true }, { status: 202 })
   }
   if (name === 'TimeoutError' || name === 'AbortError') {
     return fail('A consulta ao serviço de música excedeu o tempo de espera. Se já iniciou uma geração, confira o histórico no provedor antes de repetir.', 504)
   }
   if (cause instanceof Error && cause.message === 'Não foi possível consultar sua chave de API. Tente novamente.') {
     return fail(cause.message, 503)
   }
   return fail('Falha de comunicação ao processar o pedido de música. Confira o histórico no provedor antes de repetir.', 502)
 }
}
