import { isAllowedOrigin } from '@/lib/requestOrigin'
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
const provider=z.string().regex(/^(openai|(google|elevenlabs|daydream|musicapi)(:[A-Za-z0-9_@.+-]{1,128})?)$/)
export async function GET(){
 const user=await account();if(!user)return NextResponse.json({error:'Acesso não autorizado.'},{status:401})
 const {data,error}=await storageAdmin().from('user_api_credentials').select('provider,last_four,updated_at').eq('user_id',user.id)
 if(error)return NextResponse.json({error:'Não foi possível carregar suas configurações.'},{status:503})
 const keys = (['openai', 'google'] as const).flatMap(provider => {
   const personal = data?.find(key => key.provider === provider)
   if (personal) return [{ ...personal, source: 'personal' }]
   const fallback = user.isAdmin ? adminApiKey(provider) : null
   return fallback ? [{ provider, last_four: fallback.slice(-4), updated_at: null, source: 'server' }] : []
 })
 const accounts = (data || []).filter(row => row.provider !== 'openai' && row.provider !== 'google').map(row => ({ ...row, source: 'personal' }))
 return NextResponse.json({keys: [...keys, ...accounts], isAdmin: user.isAdmin},{headers:{'Cache-Control':'private, no-store'}})
}
/** A fresh password check is required for each reveal. The current session is untouched. */
export async function POST(request: Request) {
 const headers = { 'Cache-Control': 'private, no-store', Pragma: 'no-cache' }
 const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers })
 if (!isAllowedOrigin(request)) return fail('Origem inválida.', 403)
 const user = await account()
 if (!user?.email) return fail('Acesso não autorizado.', 401)
 const input = z.object({ provider, password: z.string().min(1).max(1024) }).safeParse(await request.json().catch(() => null))
 if (!input.success) return fail('Informe sua senha para revelar a chave.', 400)
 try {
   const auth = createAuthClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
     auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
   })
   const { data, error } = await auth.auth.signInWithPassword({ email: user.email, password: input.data.password })
   if (error?.status === 429) return fail('Muitas tentativas. Aguarde antes de tentar novamente.', 429)
   if (error || data.user?.id !== user.id) return fail('Não foi possível confirmar sua senha.', 403)
   const key = await effectiveApiKey(user.id, input.data.provider, user.isAdmin)
   if (!key) return fail('Nenhuma chave configurada para este provedor.', 404)
   return NextResponse.json({ key }, { headers })
 } catch {
   return fail('Não foi possível revelar a chave. Tente novamente.', 503)
 }
}
async function mutate(request:Request,remove:boolean){
 if(!isAllowedOrigin(request))return NextResponse.json({error:'Origem inválida.'},{status:403})
 const user=await account();if(!user)return NextResponse.json({error:'Acesso não autorizado.'},{status:401})
 const parsed=z.object({provider,key:z.string().trim().min(20).max(1024).regex(/^\S+$/).optional()}).safeParse(await request.json().catch(()=>null))
 if(!parsed.success||(!remove&&!parsed.data.key))return NextResponse.json({error:'Confira o provedor e informe uma chave válida.'},{status:400})
 const args={p_user_id:user.id,p_provider:parsed.data.provider,...(!remove?{p_key:parsed.data.key}: {})}
 const {error}=await storageAdmin().rpc(remove?'remove_user_api_credential':'save_user_api_credential',args)
 if(error)return NextResponse.json({error:'Não foi possível salvar suas configurações. Tente novamente.'},{status:503})
 return NextResponse.json({ok:true},{headers:{'Cache-Control':'private, no-store'}})
}
export async function PUT(request:Request){return mutate(request,false)}
export async function DELETE(request:Request){return mutate(request,true)}
