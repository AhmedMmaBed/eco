"use client"

import Image, { ImageProps } from "next/image"
import { useState } from "react"

import hosts from "../../../../../image-hosts.json"

const BACKEND = process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL

// next/image answers 400 for a host that next.config.js doesn't list.
const canResize = (src: string) => {
  if (src.startsWith("/")) return true
  try {
    const url = new URL(src)
    return (
      hosts.includes(url.hostname) ||
      (!!BACKEND && url.origin === new URL(BACKEND).origin && url.pathname.startsWith("/static/"))
    )
  } catch {
    return false
  }
}

/**
 * A catalogue photo, resized to the space it fills and sent as WebP. A photo
 * from an unknown host, or one the resizer can't deliver, is shown as it is.
 */
export default function ProductImage({ src, ...props }: Omit<ImageProps, "src"> & { src: string }) {
  const [failed, setFailed] = useState<string | null>(null)
  return (
    <Image
      {...props}
      alt={props.alt}
      src={src}
      unoptimized={failed === src || !canResize(src)}
      onError={() => setFailed(src)}
    />
  )
}
