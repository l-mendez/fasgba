// Keeps the "images" bucket within Supabase's free-plan storage (1 GB).
// Dry run by default; pass --apply to change anything.
//
//   pnpm storage:maintain orphans            # list images no DB row references
//   pnpm storage:maintain orphans --apply    # delete them
//   pnpm storage:maintain compress [--min-kb=250] [--apply]
//                                            # re-encode large images in place
//
// Orphans are recomputed from the live DB on every run, so a stale list can
// never delete an image that is in use. Compression keeps each path and format
// (URLs stored in news blocks stay valid) and only replaces a file when the
// result is at least 10% smaller.
import { createClient } from '@supabase/supabase-js'
import sharp from 'sharp'

const BUCKET = 'images'
const MAX_SIDE = 1600
const CACHE_CONTROL = '31536000'

const [command] = process.argv.slice(2)
const apply = process.argv.includes('--apply')
const minKb = Number(process.argv.find((a) => a.startsWith('--min-kb='))?.split('=')[1] ?? 250)

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const key = process.env.SUPABASE_SECRET_KEY
if (!url || !key) throw new Error('NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY are required (.env.local)')
const db = createClient(url, key, { auth: { persistSession: false } })

const mb = (bytes) => `${(bytes / 1e6).toFixed(1)} MB`

async function listAll(prefix = '') {
  const files = []
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await db.storage.from(BUCKET).list(prefix, { limit: 1000, offset })
    if (error) throw new Error(`list ${prefix}: ${error.message}`)
    for (const item of data) {
      const path = prefix ? `${prefix}/${item.name}` : item.name
      if (item.id === null) files.push(...(await listAll(path)))
      else if (item.name !== '.emptyFolderPlaceholder') files.push({ path, size: item.metadata?.size ?? 0 })
    }
    if (data.length < 1000) return files
  }
}

async function selectAll(table, columns) {
  const rows = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from(table).select(columns).range(from, from + 999)
    if (error) throw new Error(`${table}: ${error.message}`)
    rows.push(...data)
    if (data.length < 1000) return rows
  }
}

// Every column that can hold an image path or URL (news blocks store either).
async function referencedText() {
  const sources = [
    ['news', 'image, text, extract'],
    ['clubs', 'image'],
    ['tournaments', 'image'],
    ['arbitros', 'photo'],
    ['profesores', 'foto'],
    ['courses', 'image'],
  ]
  const rows = (await Promise.all(sources.map(([t, c]) => selectAll(t, c)))).flat()
  const text = rows.flatMap((row) => Object.values(row)).filter(Boolean).join('\n')
  // Decode %XX runs one at a time: news text can contain a bare "%".
  const decoded = text.replace(/(%[0-9A-Fa-f]{2})+/g, (run) => {
    try { return decodeURIComponent(run) } catch { return run }
  })
  return `${text}\n${decoded}`
}

async function orphans() {
  const [files, refs] = await Promise.all([listAll(), referencedText()])
  const unused = files.filter((f) => !refs.includes(f.path) && !refs.includes(f.path.split('/').pop()))
  console.log(`${unused.length} of ${files.length} images unreferenced, ${mb(unused.reduce((a, f) => a + f.size, 0))}`)
  if (!apply) {
    for (const f of unused.slice(0, 20)) console.log(`  ${f.path} (${mb(f.size)})`)
    console.log('Dry run. Re-run with --apply to delete.')
    return
  }
  for (let i = 0; i < unused.length; i += 100) {
    const batch = unused.slice(i, i + 100).map((f) => f.path)
    const { error } = await db.storage.from(BUCKET).remove(batch)
    if (error) throw new Error(`remove: ${error.message}`)
    console.log(`deleted ${Math.min(i + 100, unused.length)}/${unused.length}`)
  }
}

const ENCODERS = {
  jpeg: (img) => img.jpeg({ quality: 82, mozjpeg: true }),
  png: (img) => img.png({ compressionLevel: 9, palette: true }),
  webp: (img) => img.webp({ quality: 82 }),
}

async function compress() {
  const large = (await listAll()).filter((f) => f.size >= minKb * 1000)
  console.log(`${large.length} images of ${minKb} KB or more, ${mb(large.reduce((a, f) => a + f.size, 0))}`)
  let saved = 0
  for (const [i, file] of large.entries()) {
    const { data, error } = await db.storage.from(BUCKET).download(file.path)
    if (error) { console.warn(`skip ${file.path}: ${error.message}`); continue }
    const input = Buffer.from(await data.arrayBuffer())
    const { format } = await sharp(input).metadata()
    const encode = ENCODERS[format]
    if (!encode) { console.warn(`skip ${file.path}: ${format}`); continue }
    const output = await encode(
      sharp(input).rotate().resize(MAX_SIDE, MAX_SIDE, { fit: 'inside', withoutEnlargement: true })
    ).toBuffer()
    if (output.length > input.length * 0.9) continue
    saved += input.length - output.length
    console.log(`[${i + 1}/${large.length}] ${file.path}: ${mb(input.length)} -> ${mb(output.length)}`)
    if (!apply) continue
    const { error: upError } = await db.storage
      .from(BUCKET)
      .upload(file.path, output, { upsert: true, contentType: `image/${format}`, cacheControl: CACHE_CONTROL })
    if (upError) throw new Error(`upload ${file.path}: ${upError.message}`)
  }
  console.log(`${apply ? 'Saved' : 'Would save'} ${mb(saved)}${apply ? '' : '. Re-run with --apply to replace.'}`)
}

if (command === 'orphans') await orphans()
else if (command === 'compress') await compress()
else console.log('Usage: pnpm storage:maintain <orphans|compress> [--min-kb=250] [--apply]')
