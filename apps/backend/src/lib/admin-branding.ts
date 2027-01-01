// Puts the store's own name and mark on the admin dashboard. The dashboard ships
// as a prebuilt package with no setting for either, so its text and logos are
// swapped while the admin is bundled (`medusa build`). `medusa develop` serves a
// pre-bundled copy and keeps the original look. Every swap must match: after an
// upgrade that moves something, the build stops here instead of silently
// bringing the old branding back.

import { MedusaError } from "@medusajs/framework/utils"

const NAME = "Laly"
const TEAL = "#0E7C8A"
const SAND = "#E9B84C"
// The word "laly" as outlines (Poppins 800), for a 400x400 and a 36x36 box.
const WORD_400 =
  "M94.4 109.5V220.5H65V109.5ZM137.2 135.3Q146 135.3 152.2 138.7Q158.6 142.2 162 148V136.3H191.4V220.5H162V208.8Q158.6 214.6 152.2 218.1Q145.8 221.5 137.2 221.5Q127.2 221.5 119 216.3Q110.9 211 106.1 201.2Q101.4 191.4 101.4 178.3Q101.4 165.3 106.1 155.5Q110.9 145.8 119 140.5Q127.2 135.3 137.2 135.3ZM146.7 160.9Q140.1 160.9 135.8 165.5Q131.4 170.1 131.4 178.3Q131.4 186.4 135.8 191.2Q140.1 195.9 146.7 195.9Q153.2 195.9 157.6 191.2Q162 186.6 162 178.3Q162 170.2 157.6 165.6Q153.2 160.9 146.7 160.9ZM232.6 109.5V220.5H203.2V109.5ZM335 136.3 281.6 260.5H249.7L269.8 216.9L235.2 136.3H267.9L285.6 184L302.8 136.3Z"
const WORD_36 =
  "M4.7 7.5V21.5H1V7.5ZM10.1 10.7Q11.2 10.7 12 11.2Q12.8 11.6 13.2 12.3V10.9H16.9V21.5H13.2V20Q12.8 20.7 12 21.2Q11.2 21.6 10.1 21.6Q8.8 21.6 7.8 20.9Q6.8 20.3 6.2 19Q5.6 17.8 5.6 16.2Q5.6 14.5 6.2 13.3Q6.8 12.1 7.8 11.4Q8.8 10.7 10.1 10.7ZM11.3 14Q10.5 14 9.9 14.5Q9.4 15.1 9.4 16.2Q9.4 17.2 9.9 17.8Q10.5 18.4 11.3 18.4Q12.1 18.4 12.7 17.8Q13.2 17.2 13.2 16.2Q13.2 15.1 12.7 14.6Q12.1 14 11.3 14ZM22.1 7.5V21.5H18.4V7.5ZM35 10.9 28.3 26.5H24.3L26.8 21L22.4 10.9H26.6L28.8 16.9L30.9 10.9Z"
const SMILE = { d: "M150 312c24 30 76 30 100 0", width: 20 }

const FAVICON = `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><rect width="400" height="400" rx="88" fill="${TEAL}"/><path fill="#fff" d="${WORD_400}"/><path d="${SMILE.d}" fill="none" stroke="${SAND}" stroke-width="${SMILE.width}" stroke-linecap="round"/></svg>`
)}`

const MENU_ITEM = (url: string) =>
  `/\\* @__PURE__ \\*/ jsx\\d*\\(DropdownMenu\\d*\\.Item, \\{ asChild: true, children: /\\* @__PURE__ \\*/ jsxs\\d*\\(Link\\d*, \\{ to: "${url}"[\\s\\S]*?\\] \\}\\) \\}\\),\\s*`

const SWAPS: { name: string; find: RegExp; to: string }[] = [
  // Links to Medusa's documentation and changelog in the user menu.
  {
    name: "user menu links",
    find: new RegExp(
      MENU_ITEM("https://docs\\.medusajs\\.com") +
        MENU_ITEM("https://medusajs\\.com/changelog/") +
        "/\\* @__PURE__ \\*/ jsx\\d*\\(DropdownMenu\\d*\\.Separator, \\{\\}\\),"
    ),
    to: "",
  },
  { name: "page title", find: /var DEFAULT_TITLE = "Medusa"/, to: `var DEFAULT_TITLE = "${NAME}"` },
  {
    name: "login logo",
    find: /(jsx\d*)\("rect", \{ width: "400", height: "400", fill: "#18181B" \}\),(\s*\/\* @__PURE__ \*\/ jsx\d*\(\s*"path",\s*\{\s*d: )"M238\.088[^"]*",\s*fill: "[^"]*",\s*stroke: "[^"]*",\s*strokeWidth: "2"/,
    to: `$1("rect", { width: "400", height: "400", fill: "${TEAL}" }), $1("path", { d: "${SMILE.d}", stroke: "${SAND}", strokeWidth: "${SMILE.width}", strokeLinecap: "round" }),$2"${WORD_400}", fill: "white"`,
  },
  { name: "password reset logo", find: /d: "M30\.85 6\.16832[^"]*"/, to: `d: "${WORD_36}"` },
  { name: "recovery codes file", find: /"medusa-recovery-codes\.txt"/, to: `"laly-recovery-codes.txt"` },
]

const DASHBOARD = /@medusajs[\\/](dashboard[\\/]dist|draft-order[\\/]\.medusa)[\\/].*\.m?js(\?|$)/

/** The name inside texts; `import Medusa from` and `new Medusa(` are code. Non-Latin text is escaped (\\u7528Medusa). */
const rename = (code: string) => code.replace(/(?<!\bnew )(?<!\bimport )(?<=\b|\\u[\dA-Fa-f]{4}|\\x[\dA-Fa-f]{2})Medusa(?![A-Z_(])/g, NAME)

export function adminBranding() {
  const pending = new Set(SWAPS)
  return {
    name: "laly:admin-branding",
    enforce: "pre" as const,
    apply: "build" as const,
    transform(code: string, id: string) {
      if (!DASHBOARD.test(id)) return
      let out = code
      for (const swap of SWAPS) {
        if (swap.find.test(out)) {
          out = out.replace(swap.find, swap.to)
          pending.delete(swap)
        }
      }
      out = rename(out)
      return out === code ? undefined : { code: out, map: null }
    },
    transformIndexHtml(html: string) {
      return html.replace(
        /<link rel="icon"[^>]*>/,
        `<link rel="icon" type="image/svg+xml" href="${FAVICON}" />\n<title>${NAME}</title>`
      )
    },
    buildEnd(error?: Error) {
      if (!error && pending.size) {
        throw new MedusaError(
          MedusaError.Types.UNEXPECTED_STATE,
          `admin-branding: nothing matched for ${[...pending].map((s) => s.name).join(", ")}. The dashboard package changed: update src/lib/admin-branding.ts`
        )
      }
    },
  }
}
