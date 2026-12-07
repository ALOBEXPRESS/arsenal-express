import 'server-only'
import {storageAdmin} from '@/lib/storage/admin'

export async function personalApiKey(userId:string,provider:string):Promise<string|null> {
  const {data,error}=await storageAdmin().rpc('read_user_api_credential',{p_user_id:userId,p_provider:provider})
  if(error)throw Error('Não foi possível consultar sua chave de API. Tente novamente.')
  return data || null
}

export function adminApiKey(provider: string): string | null {
  if (provider !== 'google' && provider !== 'openai') return null
  return (provider === 'openai' ? process.env.OPENAI_API_KEY : process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY) || null
}

/** The settings page and feature endpoints resolve the same effective credential. */
export async function effectiveApiKey(userId: string, provider: string, isAdmin: boolean) {
  return await personalApiKey(userId, provider) || (isAdmin ? adminApiKey(provider) : null)
}
