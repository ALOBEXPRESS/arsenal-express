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
 ]).and(z.object({account:z.string().regex(/^elevenlabs(:[A-Za-z0-9_-]{1,40})?$/)})).safeParse(await request.json().catch(()=>null))
 if(!parsed.success)return fail('Confira a conta e os parâmetros.',400)
 try {
   const data=parsed.data,key=await effectiveApiKey(user.id,data.account,user.isAdmin)
   if(!key)return fail('Configure a chave ElevenLabs.',428)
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
 }catch{return fail('ElevenLabs indisponível. Tente novamente.',502)}
}
