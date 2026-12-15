import { spawn } from 'child_process'
import { copyFileSync, chmodSync, existsSync, statSync } from 'fs'

export const WHATSAPP_VIDEO_MAX_BYTES = 16 * 1024 * 1024

const TARGET_BYTES = Math.floor(WHATSAPP_VIDEO_MAX_BYTES * 0.88)
const AUDIO_KBPS = 96

export const MAX_VIDEO_SECONDS = 180

let cachedFfmpeg: string | null = null

export function getFfmpegPath(): string {
  if (cachedFfmpeg) return cachedFfmpeg
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const original: string = require('@ffmpeg-installer/ffmpeg').path
  const target = '/tmp/ffmpeg-bin'
  try {
    if (!existsSync(target)) copyFileSync(original, target)
    chmodSync(target, 0o755)
    cachedFfmpeg = target
  } catch {
    cachedFfmpeg = original
  }
  return cachedFfmpeg
}

function runFfmpeg(args: string[], timeoutMs: number): Promise<{ code: number | null; stderr: string }> {
  return new Promise((resolve, reject) => {
    const proc = spawn(getFfmpegPath(), args, { stdio: ['ignore', 'ignore', 'pipe'] })
    let stderr = ''
    proc.stderr.on('data', d => { stderr = (stderr + d.toString()).slice(-20000) })
    const timer = setTimeout(() => { proc.kill('SIGKILL'); reject(new Error('El video tardó demasiado en comprimirse.')) }, timeoutMs)
    proc.on('error', err => { clearTimeout(timer); reject(err) })
    proc.on('close', code => { clearTimeout(timer); resolve({ code, stderr }) })
  })
}

export async function probeDurationSeconds(inPath: string): Promise<number | null> {
  const { stderr } = await runFfmpeg(['-hide_banner', '-i', inPath], 30_000)
  const m = stderr.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/)
  if (!m) return null
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])
}

export function pickVideoSettings(durationSeconds: number, targetBytes = TARGET_BYTES): { videoKbps: number; maxWidth: number } {
  const totalKbps = (targetBytes * 8) / durationSeconds / 1000
  const videoKbps = Math.max(300, Math.min(4000, Math.floor(totalKbps - AUDIO_KBPS)))
  const maxWidth = videoKbps >= 2500 ? 1280 : videoKbps >= 1000 ? 960 : 640
  return { videoKbps, maxWidth }
}

async function encode(inPath: string, outPath: string, videoKbps: number, maxWidth: number): Promise<void> {
  const args = [
    '-hide_banner', '-y', '-i', inPath,
    '-map', '0:v:0', '-map', '0:a:0?',
    '-vf', `scale='min(${maxWidth},iw)':-2`,
    '-c:v', 'libx264', '-preset', 'veryfast', '-profile:v', 'main', '-pix_fmt', 'yuv420p',
    '-b:v', `${videoKbps}k`, '-maxrate', `${videoKbps}k`, '-bufsize', `${videoKbps * 2}k`,
    '-c:a', 'aac', '-b:a', `${AUDIO_KBPS}k`, '-ac', '2',
    '-movflags', '+faststart',
    outPath
  ]
  const { code, stderr } = await runFfmpeg(args, 240_000)
  if (code !== 0) throw new Error(`No se pudo comprimir el video: ${stderr.split('\n').slice(-4).join(' ').slice(0, 300)}`)
}

export async function compressVideoForWhatsApp(inPath: string, outPath: string): Promise<{ bytes: number; durationSeconds: number }> {
  const duration = await probeDurationSeconds(inPath)
  if (!duration || duration <= 0) throw new Error('No se pudo leer el video (¿está dañado o no es un video?).')
  if (duration > MAX_VIDEO_SECONDS) {
    throw new Error(`El video dura ${Math.round(duration)} s y WhatsApp solo acepta 16 MB: el máximo para comprimirlo con buena calidad es ${MAX_VIDEO_SECONDS / 60} minutos. Recórtalo y vuelve a subirlo.`)
  }
  let { videoKbps, maxWidth } = pickVideoSettings(duration)
  await encode(inPath, outPath, videoKbps, maxWidth)
  let bytes = statSync(outPath).size

  if (bytes > WHATSAPP_VIDEO_MAX_BYTES) {
    videoKbps = Math.max(250, Math.floor(videoKbps * 0.7))
    await encode(inPath, outPath, videoKbps, Math.min(maxWidth, 960))
    bytes = statSync(outPath).size
  }
  if (bytes > WHATSAPP_VIDEO_MAX_BYTES) throw new Error('No se logró comprimir el video a menos de 16 MB. Recórtalo y vuelve a subirlo.')
  return { bytes, durationSeconds: duration }
}
