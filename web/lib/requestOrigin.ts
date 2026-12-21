// Reverse proxies can expose an internal URL to the server.
const publicOrigins = new Set([
  'https://arsenalexpress.app',
  'https://www.arsenalexpress.app',
  'https://arsenal-express-5il.appwrite.network',
  'https://arsenal-express-38ea1cdf5142.herokuapp.com',
])

export function isAllowedOrigin(request: Request): boolean {
  const origin = request.headers.get('origin')
  return !!origin && (origin === new URL(request.url).origin || publicOrigins.has(origin))
}
