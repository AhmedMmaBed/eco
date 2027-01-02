import { Locale, localePath } from "@i18n/config"
import { MESSAGES } from "@i18n/messages"
import { makeT } from "@i18n/translate"
import { listBrands } from "@lib/data/catalog"
import { listCategories } from "@lib/data/categories"
import { getStoreContent } from "@lib/data/content"
import { storeName } from "@lib/theme/store"
import { nonEmptyCategories } from "@lib/util/categories"
import { categoryName } from "@lib/util/category-name"
import { getBaseURL } from "@lib/util/env"
import { contactNumbers, localize } from "@lib/util/localize"

const COUNTRY = process.env.NEXT_PUBLIC_DEFAULT_REGION || "kw"

// Rendered per request from data that is itself cached for a minute.
export const dynamic = "force-dynamic"

/** A plain summary of the store for AI assistants (llmstxt.org). */
export async function GET() {
  const base = getBaseURL().replace(/\/$/, "")
  const [{ settings, pages = [] }, categories, brands] = await Promise.all([
    getStoreContent(),
    listCategories().catch(() => []),
    listBrands().catch(() => []),
  ])
  const link = (locale: Locale, name: string, path: string) => `- [${name}](${base}${localePath(COUNTRY, locale, path)})`
  const live = nonEmptyCategories(categories)
  const section = (locale: Locale, titles: { main: string; categories: string; brands: string; help: string }) => {
    const t = makeT([MESSAGES[locale]])
    return [
      `## ${titles.main}`,
      link(locale, t("pages.store_title"), "/store"),
      link(locale, t("catalog.categories"), "/categories"),
      link(locale, t("pages.contact_title"), "/contact"),
      "",
      `## ${titles.categories}`,
      ...live.map((c) => link(locale, categoryName(c, locale), `/categories/${c.handle}`)),
      "",
      `## ${titles.brands}`,
      ...brands.filter((b) => b.product_count !== 0).map((b) => link(locale, b.name, `/brands/${b.handle}`)),
      "",
      ...(pages.length
        ? [`## ${titles.help}`, ...pages.map((p) => link(locale, localize(p, "title", locale), `/${p.slug}`)), ""]
        : []),
    ]
  }
  const ar = makeT([MESSAGES.ar])
  const en = makeT([MESSAGES.en])
  const facts = (locale: Locale) =>
    [localize(settings, "address", locale), localize(settings, "hours", locale)].filter(Boolean).join(" · ")
  const body = [
    `# ${storeName("en")}`,
    "",
    `> ${en("layout.store_description")}`,
    `> ${ar("layout.store_description")}`,
    "",
    ...contactNumbers(settings).map((n) => `- Phone / WhatsApp: ${(n.tel ?? "").replace("tel:", "") || n.number}`),
    ...(settings.email ? [`- Email: ${settings.email}`] : []),
    `- ${facts("en")}`,
    `- ${facts("ar")}`,
    "- Currency: KWD. Every product page carries its price, stock and specifications.",
    `- All products: ${base}/sitemap.xml`,
    "",
    ...section("en", { main: "Store", categories: "Categories", brands: "Brands", help: "Help and policies" }),
    ...section("ar", { main: "المتجر", categories: "الأقسام", brands: "الماركات", help: "المساعدة والسياسات" }),
  ].join("\n")
  return new Response(body, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" },
  })
}
