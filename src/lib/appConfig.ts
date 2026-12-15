const configuredUrl = process.env.NEXT_PUBLIC_APP_URL
  || (process.env.NEXT_PUBLIC_VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.NEXT_PUBLIC_VERCEL_PROJECT_PRODUCTION_URL}` : '')
  || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '')

export const APP_BASE_URL = configuredUrl.replace(/\/+$/, '') || 'http://localhost:3000'
