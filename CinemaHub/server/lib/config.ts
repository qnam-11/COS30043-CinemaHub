export function getConfig() {
  const accessTokenSecret = process.env.ACCESS_TOKEN_SECRET
  const refreshTokenSecret = process.env.REFRESH_TOKEN_SECRET
  if (!accessTokenSecret || !refreshTokenSecret) {
    throw new Error('ACCESS_TOKEN_SECRET and REFRESH_TOKEN_SECRET must be set')
  }
  return {
    accessTokenSecret,
    refreshTokenSecret,
    frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',
    googleClientId: process.env.GOOGLE_CLIENT_ID || '',
    port: Number(process.env.PORT || 3000)
  }
}
