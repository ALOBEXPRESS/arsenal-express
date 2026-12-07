import {NextResponse} from 'next/server'
import {z} from 'zod'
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
 if(request.headers.get('origin')!==new URL(request.url).origin)return fail('Origem inválida.',403)
 const user=await account()
 if(!user)return fail('Entre na sua conta.',401)
 const parsed=z.discriminatedUnion('action',[
   z.object({action:z.literal('music'),prompt:z.string().trim().min(1).max(2000),seconds:z.number().int().min(3).max(60)}),
   z.object({action:z.literal('usage')})
 ]).and(z.object({account:z.string().regex(/^(elevenlabs|google)(:[A-Za-z0-9_-]{1,40})?$/)})).safeParse(await request.json().catch(()=>null))
 if(!parsed.success)return fail('Confira a conta e os parâmetros.',400)
 try {
   const data=parsed.data,key=await effectiveApiKey(user.id,data.account,user.isAdmin)
   if(!key)return fail('Configure a chave da conta escolhida.',428)
   if(data.account.split(':')[0]==='google'){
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
   const response=await fetch('https://api.elevenlabs.io/v1/'+(music?'music':'user/subscription'),{
     method:music?'POST':'GET',headers:{'xi-api-key':key,'Content-Type':'application/json'},
     body:data.action==='music'?JSON.stringify({prompt:data.prompt,music_length_ms:data.seconds*1000,force_instrumental:true}):undefined,
     signal:request.signal,cache:'no-store'
   })
   if(!response.ok)return fail('Confira o saldo e as permissões da chave ElevenLabs.',response.status)
   if(music)return new Response(response.body,{headers:{'Content-Type':'audio/mpeg','Cache-Control':'no-store'}})
   const subscription=await response.json()
   return NextResponse.json({used:subscription.character_count,limit:subscription.character_limit})
 }catch{return fail('Serviço de música indisponível. Tente novamente.',502)}
}
