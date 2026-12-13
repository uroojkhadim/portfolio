/**
 * Persistent Cloud File Storage Service
 * Priority:
 * 1. Vercel Blob (BLOB_READ_WRITE_TOKEN)
 * 2. Cloudinary (CLOUDINARY_CLOUD_NAME + CLOUDINARY_API_KEY + CLOUDINARY_API_SECRET)
 * 3. Local disk fallback (./uploads) for local development only
 */
import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const LOCAL_UPLOADS_DIR = process.env.UPLOADS_DIR
  ? path.resolve(process.env.UPLOADS_DIR)
  : path.join(__dirname, '..', '..', 'uploads')

export function getStorageProvider() {
  if (process.env.BLOB_READ_WRITE_TOKEN) return 'vercel-blob'
  if (
    process.env.CLOUDINARY_CLOUD_NAME &&
    process.env.CLOUDINARY_API_KEY &&
    process.env.CLOUDINARY_API_SECRET
  ) {
    return 'cloudinary'
  }
  return 'local'
}

export async function uploadFileBuffer({ buffer, originalName, mimeType, folder = 'portfolio' }) {
  const provider = getStorageProvider()
  const ext = path.extname(originalName || '').toLowerCase()
  const safeBase = path
    .basename(originalName || 'file', ext)
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 48)
  const uniqueName = `${safeBase}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}${ext}`

  if (provider === 'vercel-blob') {
    const { put } = await import('@vercel/blob')
    const blob = await put(`${folder}/${uniqueName}`, buffer, {
      access: 'public',
      contentType: mimeType,
      token: process.env.BLOB_READ_WRITE_TOKEN,
    })
    return {
      url: blob.url,
      storageProvider: 'vercel-blob',
      storageKey: blob.pathname || blob.url,
      fileName: originalName,
      fileSize: buffer.length,
      mimeType,
    }
  }

  if (provider === 'cloudinary') {
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME
    const apiKey = process.env.CLOUDINARY_API_KEY
    const apiSecret = process.env.CLOUDINARY_API_SECRET
    const timestamp = Math.floor(Date.now() / 1000)
    const publicId = `${folder}/${uniqueName.replace(ext, '')}`
    const sigPayload = `public_id=${publicId}&timestamp=${timestamp}${apiSecret}`
    const signature = crypto.createHash('sha1').update(sigPayload).digest('hex')

    const form = new FormData()
    form.append('file', new Blob([buffer], { type: mimeType }), originalName)
    form.append('api_key', apiKey)
    form.append('timestamp', String(timestamp))
    form.append('public_id', publicId)
    form.append('signature', signature)

    const resourceType = mimeType?.startsWith('image/') ? 'image' : 'raw'
    const res = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/${resourceType}/upload`, {
      method: 'POST',
      body: form,
    })
    if (!res.ok) {
      const errText = await res.text().catch(() => '')
      throw new Error(`Cloudinary upload failed (${res.status}): ${errText.slice(0, 200)}`)
    }
    const data = await res.json()
    return {
      url: data.secure_url,
      storageProvider: 'cloudinary',
      storageKey: data.public_id,
      fileName: originalName,
      fileSize: buffer.length,
      mimeType,
    }
  }

  // Local disk fallback
  if (process.env.VERCEL) {
    throw new Error(
      'Persistent cloud storage is required on Vercel. Set BLOB_READ_WRITE_TOKEN or CLOUDINARY_* environment variables.'
    )
  }
  const targetDir = path.join(LOCAL_UPLOADS_DIR, folder)
  if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true })
  const targetPath = path.join(targetDir, uniqueName)
  fs.writeFileSync(targetPath, buffer)

  return {
    url: `/uploads/${folder}/${uniqueName}`,
    storageProvider: 'local',
    storageKey: `${folder}/${uniqueName}`,
    fileName: originalName,
    fileSize: buffer.length,
    mimeType,
  }
}

export async function deleteUploadedFile({ url, storageProvider, storageKey }) {
  try {
    if (storageProvider === 'vercel-blob' && process.env.BLOB_READ_WRITE_TOKEN && url) {
      const { del } = await import('@vercel/blob')
      await del(url, { token: process.env.BLOB_READ_WRITE_TOKEN })
      return
    }
    if (storageProvider === 'local' && storageKey) {
      const targetPath = path.join(LOCAL_UPLOADS_DIR, storageKey)
      if (fs.existsSync(targetPath)) fs.unlinkSync(targetPath)
    }
  } catch (err) {
    console.warn('[File Storage] Delete warning:', err.message)
  }
}
