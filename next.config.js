/** @type {import('next').NextConfig} */
const nextConfig = {
  // Commit desplegado, horneado en el JavaScript del navegador — AppVersionCheck lo compara con
  // /api/version para saber si el panel abierto quedó en una versión vieja.
  env: {
    NEXT_PUBLIC_APP_BUILD: process.env.VERCEL_GIT_COMMIT_SHA || process.env.VERCEL_DEPLOYMENT_ID || ''
  },
  // ffmpeg se usa solo en /api/media/compress-video (comprimir videos de Medios para WhatsApp): el
  // binario no puede empaquetarse, así que se deja externo y se incluye explícitamente en esa ruta.
  serverExternalPackages: ['@ffmpeg-installer/ffmpeg'],
  outputFileTracingIncludes: {
    '/api/media/compress-video': ['./node_modules/@ffmpeg-installer/**/*']
  },
  experimental: {
    workerThreads: false, // Evita la creación de múltiples hilos en la compilación
    cpus: 1
  }
}

module.exports = nextConfig
