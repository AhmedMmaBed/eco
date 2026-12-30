import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { createProductsWorkflow } from "@medusajs/medusa/core-flows"

import { updateProductCatalogWorkflow } from "../catalog/product-catalog"

// Saves a product the AI wrote and the admin approved (as a draft by default):
// from the "product with AI" page, or a proposal of the admin assistant.

type Query = { graph: (q: Record<string, unknown>) => Promise<{ data: unknown[] }> }
const queryOf = (c: MedusaContainer) => c.resolve(ContainerRegistrationKeys.QUERY) as unknown as Query

export const slugify = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)

export type CreateInput = {
  handle: string
  status: "draft" | "published"
  category_id: string | null
  brand_id: string | null
  addon_group_ids: string[]
  price_kwd: number
  sku?: string | null
  variants: { option_ar: string; values: { value: string; price_kwd: number; sku?: string | null }[] } | null
  images: string[]
  content: {
    title_ar: string
    title_en?: string
    subtitle_ar?: string
    subtitle_en?: string
    description_ar?: string
    description_en?: string
    highlights_ar?: string[]
    highlights_en?: string[]
    faq?: { question_ar: string; answer_ar: string; question_en: string; answer_en: string }[]
    seo_title_ar?: string
    seo_title_en?: string
    seo_description_ar?: string
    seo_description_en?: string
    mpn?: string | null
    warranty_months?: number | null
  }
  specs: Record<string, unknown>
  source_url?: string | null
}

/** The handle, or the first free `-2`, `-3`... after it. */
export async function freeHandle(query: Query, handle: string) {
  for (let n = 1; n < 50; n++) {
    const candidate = n === 1 ? handle : `${handle}-${n}`
    const { data } = await query.graph({ entity: "product", fields: ["id"], filters: { handle: candidate } })
    if (!data.length) return candidate
  }
  return `${handle}-${Date.now()}`
}

export async function createAiProduct(container: MedusaContainer, input: CreateInput) {
  const query = queryOf(container)
  const handle = await freeHandle(query, input.handle)
  const { data: stores } = await query.graph({ entity: "store", fields: ["default_sales_channel_id"] })
  // Without a shipping profile checkout could not offer delivery for it.
  const { data: profiles } = await query.graph({ entity: "shipping_profile", fields: ["id"], filters: { type: "default" } })
  const shippingProfileId = (profiles[0] as { id: string } | undefined)?.id
  const channel = (stores[0] as { default_sales_channel_id?: string | null } | undefined)?.default_sales_channel_id

  const option = input.variants?.option_ar || "Default"
  const values = input.variants?.values.length ? input.variants.values : [{ value: "Default", price_kwd: input.price_kwd, sku: input.sku }]
  const c = input.content

  const { result } = await createProductsWorkflow(container).run({
    input: {
      products: [
        {
          title: c.title_ar,
          subtitle: c.subtitle_ar || undefined,
          description: c.description_ar || undefined,
          handle,
          status: input.status,
          ...(input.category_id ? { category_ids: [input.category_id] } : {}),
          images: input.images.map((url) => ({ url })),
          thumbnail: input.images[0],
          options: [{ title: option, values: values.map((v) => v.value) }],
          variants: values.map((v) => ({
            title: v.value,
            sku: v.sku || undefined,
            manage_inventory: false,
            options: { [option]: v.value },
            prices: [{ amount: v.price_kwd, currency_code: "kwd" }],
          })),
          ...(shippingProfileId ? { shipping_profile_id: shippingProfileId } : {}),
          ...(channel ? { sales_channels: [{ id: channel }] } : {}),
          metadata: { created_with_ai: true, ...(input.source_url ? { source_url: input.source_url } : {}) },
        },
      ],
    },
  })
  const product = result[0]

  await updateProductCatalogWorkflow(container).run({
    input: {
      product_id: product.id,
      brand_id: input.brand_id ?? undefined,
      addon_group_ids: input.addon_group_ids,
      detail: {
        title_en: c.title_en || null,
        subtitle_ar: c.subtitle_ar || null,
        subtitle_en: c.subtitle_en || null,
        description_en: c.description_en || null,
        highlights_ar: c.highlights_ar?.length ? c.highlights_ar : null,
        highlights_en: c.highlights_en?.length ? c.highlights_en : null,
        specs: Object.keys(input.specs).length ? input.specs : null,
        faq: c.faq?.length ? c.faq : null,
        seo_title_ar: c.seo_title_ar || null,
        seo_title_en: c.seo_title_en || null,
        seo_description_ar: c.seo_description_ar || null,
        seo_description_en: c.seo_description_en || null,
        mpn: c.mpn || null,
        warranty_months: c.warranty_months ?? null,
        source_url: input.source_url?.startsWith("https://") ? input.source_url : null,
      },
    },
  })
  return { id: product.id, handle }
}
