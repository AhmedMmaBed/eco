import type { MetadataRoute } from "next"

import { storeName } from "@lib/theme/store"
import theme from "@theme/theme.json"

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: storeName("ar"),
    short_name: storeName("ar"),
    lang: "ar",
    dir: "rtl",
    start_url: "/",
    display: "browser",
    background_color: theme.tokens.colors.bg,
    theme_color: theme.tokens.colors.teal,
    icons: [
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
    ],
  }
}
