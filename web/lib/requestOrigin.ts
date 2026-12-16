// Appwrite can expose an internal URL to the server while the browser uses a public domain.
const publicOrigins = new Set([
  'https://arsenalexpress.app',
  'https://www.arsenalexpress.app',
  'https://arsenal-express-5il.appwrite.network',
])

export function isAllowedOrigin(request: Request): boolean {
  const origin = request.headers.get('origin')
  return !!origin && (origin === new URL(request.url).origin || publicOrigins.has(origin))
}
