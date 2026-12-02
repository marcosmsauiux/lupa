import sharp from 'sharp'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

export const runtime = 'nodejs'

const allowedSizes = new Set([180, 192, 512])

export async function GET(request: Request) {
  const requested = Number(new URL(request.url).searchParams.get('size'))
  const size = allowedSizes.has(requested) ? requested : 192
  const source = await readFile(join(process.cwd(),'public','lupa-icon.png'))
  const png = await sharp(source).resize(size,size,{fit:'cover'}).png().toBuffer()
  return new Response(new Uint8Array(png), {
    headers: {
      'Content-Type': 'image/png',
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
