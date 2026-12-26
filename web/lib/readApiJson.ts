export async function readApiJson(response: Response, action: string) {
  const data = await response.json().catch(() => null)
  if (!response.ok || data === null) {
    throw Error(typeof data?.error === 'string' ? data.error : `${action} (HTTP ${response.status}). Tente novamente.`)
  }
  return data
}
