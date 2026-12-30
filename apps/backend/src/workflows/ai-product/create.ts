import { readFile } from "node:fs/promises"
import { basename, extname, join } from "node:path"

import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { updateProductsWorkflow, uploadFilesWorkflow } from "@medusajs/medusa/core-flows"

import { aiEditImage, aiStartVideo, aiVideoContent, aiVideoStatus } from "./ai"
import { fetchImage } from "./source"

// Media of an AI-made product: official photos copied to the store's storage,
// AI-edited photos, and an optional video. The product itself is saved by
// save-product.ts.

type Query = { graph: (q: Record<string, unknown>) => Promise<{ data: unknown[] }> }
const queryOf = (c: MedusaContainer) => c.resolve(ContainerRegistrationKeys.QUERY) as unknown as Query

const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "video/mp4": "mp4", "video/webm": "webm" }

/** Puts a file in the store's storage (S3 or local) and returns its public URL. */
export async function storeFile(container: MedusaContainer, name: string, file: { bytes: Buffer; type: string }) {
  const { result } = await uploadFilesWorkflow(container).run({
    input: {
      files: [{ filename: `${name}.${EXT[file.type] ?? "bin"}`, mimeType: file.type, content: file.bytes.toString("base64"), access: "public" }],
    },
  })
  return result[0].url
}

/** Copies official photos into the store's storage, so they never disappear with the vendor's site. */
export async function importImages(container: MedusaContainer, urls: string[], handle: string) {
  const out: { source: string; url?: string; error?: string }[] = []
  for (const [i, source] of urls.slice(0, 12).entries()) {
    try {
      out.push({ source, url: await storeFile(container, `${handle}-${i + 1}`, await fetchImage(source)) })
    } catch (error) {
      out.push({ source, error: (error as Error).message })
    }
  }
  return out
}

const ENHANCE: Record<"white" | "lifestyle", (title: string) => string> = {
  white: (title) =>
    `Product photo of "${title}" for an online store. Keep the product exactly as it is: same shape, ports, buttons, logo and text, no new parts. Remove the background and place it centered on a pure white background with a soft natural shadow. Square image.`,
  lifestyle: (title) =>
    `Marketing photo of "${title}". Keep the product exactly as it is: same shape, ports, buttons, logo and text, no new parts and no extra devices. Place it in a tasteful, realistic modern Kuwaiti home or office setting with soft daylight. No people, no text, no watermark.`,
}

const TYPES: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" }

/** Reads a photo for editing: from our own storage directly, or from a public site. */
export async function loadImage(url: string) {
  const local = `${(process.env.MEDUSA_BACKEND_URL ?? "http://localhost:9000").replace(/\/$/, "")}/static/`
  if (url.startsWith(local)) {
    // Local file storage: only a file name inside ./static, never a path.
    const name = basename(decodeURIComponent(url.slice(local.length).split("?")[0]))
    const type = TYPES[extname(name).slice(1).toLowerCase()]
    if (!type) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Not an image")
    return { bytes: await readFile(join(process.cwd(), "static", name)), type }
  }
  const bucket = (process.env.S3_FILE_URL ?? "").replace(/\/$/, "")
  if (bucket && url.startsWith(`${bucket}/`)) {
    const res = await fetch(url, { signal: AbortSignal.timeout(30_000) })
    const type = (res.headers.get("content-type") ?? "").split(";")[0]
    if (!res.ok || !type.startsWith("image/")) throw new MedusaError(MedusaError.Types.INVALID_DATA, `Could not read the image (${res.status})`)
    return { bytes: Buffer.from(await res.arrayBuffer()), type }
  }
  return fetchImage(url)
}

export async function enhanceImage(container: MedusaContainer, input: { image_url: string; style: "white" | "lifestyle"; title: string; handle: string }) {
  const edited = await aiEditImage(container, ENHANCE[input.style](input.title), await loadImage(input.image_url))
  return storeFile(container, `${input.handle}-${input.style}-${Date.now()}`, edited)
}

// --- video ---------------------------------------------------------------------

type VideoMeta = { job_id: string; status: string; url?: string; error?: string }

async function productMeta(container: MedusaContainer, id: string) {
  const { data } = await queryOf(container).graph({ entity: "product", fields: ["id", "title", "handle", "thumbnail", "metadata"], filters: { id } })
  const p = data[0] as { id: string; title: string; handle: string; thumbnail?: string | null; metadata?: Record<string, unknown> | null } | undefined
  if (!p) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Product not found")
  return p
}

const saveVideo = (container: MedusaContainer, p: { id: string; metadata?: Record<string, unknown> | null }, video: VideoMeta) =>
  updateProductsWorkflow(container).run({ input: { selector: { id: p.id }, update: { metadata: { ...(p.metadata ?? {}), ai_video: video } } } })

const VIDEO_PROMPT = (title: string) =>
  `Short product video of "${title}". Slow, smooth camera orbit around the product on a clean studio background with soft light. Keep the product exactly as in the image: same shape, ports, logo and text. No people, no text overlays.`

export async function startProductVideo(container: MedusaContainer, productId: string, imageUrl?: string | null) {
  const p = await productMeta(container, productId)
  const source = imageUrl || p.thumbnail
  if (!source) throw new MedusaError(MedusaError.Types.INVALID_DATA, "The product has no image to start the video from")
  const job = await aiStartVideo(container, VIDEO_PROMPT(p.title), await loadImage(source))
  const video = { job_id: job.id, status: job.status }
  await saveVideo(container, p, video)
  return video
}

/** Checks the job; when done, keeps the video in our storage and on the product. */
export async function refreshProductVideo(container: MedusaContainer, productId: string) {
  const p = await productMeta(container, productId)
  const current = p.metadata?.ai_video as VideoMeta | undefined
  if (!current?.job_id || current.status === "completed" || current.status === "failed") return current ?? null
  const job = await aiVideoStatus(container, current.job_id)
  let video: VideoMeta = { job_id: current.job_id, status: job.status, ...(job.error ? { error: job.error } : {}) }
  if (job.status === "completed") {
    const url = await storeFile(container, `${p.handle}-video-${Date.now()}`, await aiVideoContent(container, current.job_id))
    video = { ...video, url }
  }
  if (video.status !== current.status || video.url) await saveVideo(container, p, video)
  return video
}

/** Shows the reviewed video on the storefront product page, or hides it. */
export async function publishProductVideo(container: MedusaContainer, productId: string, publish: boolean) {
  const p = await productMeta(container, productId)
  const video = p.metadata?.ai_video as VideoMeta | undefined
  if (publish && !video?.url) throw new MedusaError(MedusaError.Types.INVALID_DATA, "The video is not ready yet")
  await updateProductsWorkflow(container).run({
    input: { selector: { id: p.id }, update: { metadata: { ...(p.metadata ?? {}), video_url: publish ? video!.url : null } } },
  })
  return { video_url: publish ? video!.url : null }
}
