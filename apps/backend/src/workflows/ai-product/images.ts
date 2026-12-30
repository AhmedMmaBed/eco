import { MedusaContainer } from "@medusajs/framework/types"
import { uploadFilesWorkflow } from "@medusajs/medusa/core-flows"

import { fetchImage } from "./source"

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
