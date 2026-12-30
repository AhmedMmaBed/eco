import { MedusaContainer } from "@medusajs/framework/types"
import { z } from "@medusajs/framework/zod"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import {
  batchLinkProductsToCollectionWorkflow,
  createCollectionsWorkflow,
  createPriceListsWorkflow,
  createProductCategoriesWorkflow,
  createPromotionsWorkflow,
  deleteProductsWorkflow,
  updateCollectionsWorkflow,
  updatePriceListsWorkflow,
  updateProductCategoriesWorkflow,
  updateProductsWorkflow,
  updateProductVariantsWorkflow,
  updatePromotionsWorkflow,
} from "@medusajs/medusa/core-flows"

import {
  CreateAddonGroup,
  CreateBrand,
  CreateSpecTemplate,
  UpdateAddonGroup,
  UpdateBrand,
  UpdateInstallRequest,
  UpdateProductCatalog,
  UpdateQuoteRequest,
  UpdateSpecTemplate,
} from "../../api/admin/catalog/validators"
import {
  CreateHeroSlide,
  CreateTrustBadge,
  SavePage,
  UpdateHeroSlide,
  UpdateSiteSettings,
  UpdateTrustBadge,
} from "../../api/admin/content/validators"
import { CATALOG_MODULE } from "../../modules/catalog"
import CatalogModuleService from "../../modules/catalog/service"
import { STORE_CONTENT_MODULE } from "../../modules/store-content"
import { CONTENT_PAGES, knownSlug } from "../../modules/store-content/pages"
import StoreContentModuleService from "../../modules/store-content/service"
import { importImages } from "../ai-product/images"
import { createAiProduct, freeHandle, slugify } from "../ai-product/save-product"
import { createAddonGroupWorkflow, updateAddonGroupWorkflow } from "../catalog/addon-groups"
import { createBrandWorkflow, updateBrandWorkflow } from "../catalog/brands"
import { updateInstallRequestWorkflow } from "../catalog/install-requests"
import { updateProductCatalogWorkflow } from "../catalog/product-catalog"
import { updateQuoteRequestWorkflow } from "../catalog/quote-requests"
import { createSpecTemplateWorkflow, updateSpecTemplateWorkflow } from "../catalog/spec-templates"
import { productAttributes } from "../catalog/steps/product-attributes"
import { createHeroSlideWorkflow, updateHeroSlideWorkflow } from "../store-content/hero-slides"
import { publishPageWorkflow, savePageDraftWorkflow, unpublishPageWorkflow } from "../store-content/pages"
import { createTrustBadgeWorkflow, updateTrustBadgeWorkflow } from "../store-content/trust-badges"
import { updateSiteSettingsWorkflow } from "../store-content/update-site-settings"
import { setVariantStockWorkflow, variantStock } from "./stock"

// Everything the admin assistant can add or edit besides prices, one entry per
// kind of record. Fields are checked with the same validators as the admin
// API and saved with the same workflows. Two generic tools (read_records,
// save_record) serve all kinds, so a new kind adds nothing to the text sent
// with every request. Not here on purpose: deleting, orders and refunds,
// messages to customers, keys and payment settings.

type Row = Record<string, unknown>
type Query = { graph: (q: Record<string, unknown>) => Promise<{ data: unknown[] }> }
type Actor = { user_id?: string | null }

type Kind = {
  /** Arabic name shown to the staff member. */
  label: string
  /** What the model must know beyond the field names. */
  hint?: string
  create?: z.ZodType
  update?: z.ZodType
  /** Short rows: id, a name, and what tells them apart. */
  list: (c: MedusaContainer) => Promise<Row[]>
  /** The current values, under the same names as the fields. */
  get: (c: MedusaContainer, id: string) => Promise<Row>
  /** What identifies a record to people; a second one with the same is refused. */
  nameOf: (data: Row) => string
  /** Checks references and fills in computed values before the proposal. */
  prepare?: (c: MedusaContainer, data: Row, current: Row | null) => Promise<Row>
  /** Replaces ids by names in the summary. */
  show?: (c: MedusaContainer, data: Row) => Promise<Row>
  insert?: (c: MedusaContainer, data: Row) => Promise<string>
  save?: (c: MedusaContainer, id: string, data: Row, current: Row, actor: Actor) => Promise<unknown>
}

const queryOf = (c: MedusaContainer) => c.resolve(ContainerRegistrationKeys.QUERY) as unknown as Query
const catalogOf = (c: MedusaContainer) => c.resolve<CatalogModuleService>(CATALOG_MODULE)
const contentOf = (c: MedusaContainer) => c.resolve<StoreContentModuleService>(STORE_CONTENT_MODULE)
const invalid = (message: string) => new MedusaError(MedusaError.Types.INVALID_DATA, message)
const missing = (message: string) => new MedusaError(MedusaError.Types.NOT_FOUND, message)
const refused = (message: string) => new MedusaError(MedusaError.Types.NOT_ALLOWED, message)

const pick = (row: Row, keys: string[]): Row => Object.fromEntries(keys.map((k) => [k, row[k] ?? null]))
const plain = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T
const same = (a: unknown, b: unknown) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase()
const shapeKeys = (schema: z.ZodType) => Object.keys((schema as unknown as { shape: Record<string, unknown> }).shape)
/** Dates travel as text inside a signed proposal. */
const withDates = (data: Row): Row => ({
  ...data,
  ...(data.starts_at ? { starts_at: new Date(String(data.starts_at)) } : {}),
  ...(data.ends_at ? { ends_at: new Date(String(data.ends_at)) } : {}),
})

async function rows<T = Row>(c: MedusaContainer, entity: string, fields: string[], filters: Row = {}, take = 500) {
  const { data } = await queryOf(c).graph({ entity, fields, filters, pagination: { take } })
  return data as T[]
}
async function one<T = Row>(c: MedusaContainer, entity: string, fields: string[], id: string) {
  const [row] = await rows<T>(c, entity, fields, { id }, 1)
  if (!row) throw missing(`No ${entity} "${id}". Read the list first and use an id from it.`)
  return row
}

// --- products -------------------------------------------------------------------

const text = (max: number) => z.string().trim().min(1).max(max)
const handle = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "lowercase-with-dashes").max(100)
const dateTime = z.iso.datetime({ offset: true })

const detailFields = UpdateProductCatalog.shape.detail.unwrap().shape
const detailKeys = Object.keys(detailFields)
const productFields = {
  title_ar: text(200),
  description_ar: z.string().trim().max(20000),
  status: z.enum(["published", "draft"]).describe("draft hides it from the store"),
  categories: z.array(z.string()).min(1).max(10).describe("handles; replaces the list"),
  collection: z.string().nullable().describe("handle"),
  brand: z.string().nullable().describe("brand name"),
  addon_groups: z.array(z.string()).max(20).describe("addon_group ids; replaces the list"),
  images: z.array(z.string().url().startsWith("https://")).min(1).max(12).describe("full list, main photo first; only links staff gave or current ones"),
  sku: text(80).describe("only for a product with one variant"),
  ...detailFields,
}
const UpdateProduct = z.object(productFields).partial().strict()
const CreateProduct = z
  .object({
    ...UpdateProduct.shape,
    title_ar: productFields.title_ar,
    title_en: text(300),
    categories: productFields.categories,
    price_kwd: z.number().positive().max(100_000).describe("only a price staff gave"),
    quantity: z.number().int().min(0).max(100_000).optional().describe("units in stock; leave out to not track stock"),
  })
  .strict()

type ProductRow = {
  id: string
  title: string
  handle: string
  status: string
  description?: string | null
  images?: { url: string }[]
  categories?: { id: string; handle: string }[]
  collection?: { id: string; handle: string } | null
  brand?: { id: string; name: string } | null
  addon_groups?: { id: string }[]
  product_detail?: Row | null
  variants?: { id: string; sku?: string | null }[]
}

const findRef = async (c: MedusaContainer, entity: "product_category" | "product_collection", ref: string) => {
  const label = entity === "product_category" ? "name" : "title"
  const all = await rows<{ id: string; handle: string } & Row>(c, entity, ["id", "handle", label])
  const hit = all.find((r) => r.id === ref || same(r.handle, ref) || same(r[label], ref))
  if (!hit) throw invalid(`No ${entity} "${ref}". Use one of: ${all.map((r) => `${r.handle} (${r[label]})`).join(", ")}`)
  return hit
}
const findBrand = async (c: MedusaContainer, name: string) => {
  const brands = await catalogOf(c).listBrands({}, { take: 500 })
  const hit = brands.find((b) => b.id === name || same(b.name, name))
  if (!hit) throw invalid(`No brand "${name}". Known brands: ${brands.map((b) => b.name).join(", ")}`)
  return hit
}
const productTitles = async (c: MedusaContainer, ids: string[]) => {
  const found = ids.length ? await rows<{ id: string; title: string }>(c, "product", ["id", "title"], { id: ids }) : []
  const gone = ids.filter((id) => !found.some((p) => p.id === id))
  if (gone.length) throw invalid(`No product ${gone.join(", ")}. Get ids from search_products.`)
  return new Map(found.map((p) => [p.id, p.title]))
}

async function getProduct(c: MedusaContainer, id: string): Promise<Row> {
  const p = await one<ProductRow>(
    c,
    "product",
    ["id", "title", "handle", "status", "description", "images.url", "categories.id", "categories.handle", "collection.handle", "brand.name", "addon_groups.id", "product_detail.*", "variants.id", "variants.sku"],
    id
  )
  return {
    ...pick(p.product_detail ?? {}, detailKeys),
    title_ar: p.title,
    description_ar: p.description ?? null,
    status: p.status,
    categories: (p.categories ?? []).map((x) => x.handle).sort(),
    collection: p.collection?.handle ?? null,
    brand: p.brand?.name ?? null,
    addon_groups: (p.addon_groups ?? []).filter(Boolean).map((g) => g.id).sort(),
    images: (p.images ?? []).map((i) => i.url),
    sku: p.variants?.length === 1 ? (p.variants[0].sku ?? null) : null,
    handle: p.handle,
    variants: (p.variants ?? []).map((v) => ({ id: v.id, sku: v.sku })),
  }
}

async function prepareProduct(c: MedusaContainer, data: Row, current: Row | null) {
  const out = { ...data }
  if (data.categories) out.categories = (await Promise.all((data.categories as string[]).map((r) => findRef(c, "product_category", r)))).map((r) => r.handle).sort()
  if (data.collection) out.collection = (await findRef(c, "product_collection", String(data.collection))).handle
  if (data.brand) out.brand = (await findBrand(c, String(data.brand))).name
  if (data.addon_groups) {
    const known = (await catalogOf(c).listAddonGroups({}, { take: 200 })).map((g) => g.id)
    const wrong = (data.addon_groups as string[]).filter((id) => !known.includes(id))
    if (wrong.length) throw invalid(`No addon_group ${wrong.join(", ")}. Use ids from read_records addon_group.`)
    out.addon_groups = [...(data.addon_groups as string[])].sort()
  }
  if (data.sku) {
    if (current && (current.variants as unknown[]).length !== 1) throw invalid("This product has several variants; their SKUs are edited on the product page.")
    const own = current ? (current.variants as { id: string }[])[0].id : null
    const used = await rows<{ id: string; product?: { id: string; title: string } }>(c, "product_variant", ["id", "product.id", "product.title"], { sku: data.sku })
    const other = used.find((v) => v.id !== own)
    if (other) throw invalid(`SKU ${data.sku} is already used by "${other.product?.title}" (${other.product?.id}).`)
  }
  if (data.specs) {
    // Only the given keys change; null removes one.
    const merged = { ...((current?.specs as Row | null) ?? {}), ...(data.specs as Row) }
    out.specs = Object.fromEntries(Object.entries(merged).filter(([, v]) => v !== null))
  }
  if (!current) out.handle = await freeHandle(queryOf(c), slugify(String(data.title_en)) || slugify(String(data.sku ?? "")) || `product-${Date.now()}`)
  return out
}

async function saveProduct(c: MedusaContainer, id: string, data: Row, current: Row) {
  const update: Row = {}
  if (data.title_ar !== undefined) update.title = data.title_ar
  if (data.subtitle_ar !== undefined) update.subtitle = data.subtitle_ar
  if (data.description_ar !== undefined) update.description = data.description_ar
  if (data.status !== undefined) update.status = data.status
  if (data.categories) update.category_ids = (await Promise.all((data.categories as string[]).map((r) => findRef(c, "product_category", r)))).map((r) => r.id)
  if (data.collection !== undefined) update.collection_id = data.collection ? (await findRef(c, "product_collection", String(data.collection))).id : null
  if (data.images) {
    // Photos from outside are copied to the store's storage; current ones stay as they are.
    const urls = data.images as string[]
    const added = urls.filter((u) => !(current.images as string[]).includes(u))
    const imported = await importImages(c, added, String(current.handle))
    const failed = imported.find((i) => !i.url)
    if (failed) throw invalid(`الصورة ما اتحملتش: ${failed.source} (${failed.error}). ما اتنفذش التعديل.`)
    const images = urls.map((u) => imported.find((i) => i.source === u)?.url ?? u)
    update.images = images.map((url) => ({ url }))
    update.thumbnail = images[0]
  }
  const detail = Object.fromEntries(Object.entries(data).filter(([k]) => detailKeys.includes(k)))
  const catalog = {
    ...(Object.keys(detail).length ? { detail } : {}),
    ...(data.brand !== undefined ? { brand_id: data.brand ? (await findBrand(c, String(data.brand))).id : null } : {}),
    ...(data.addon_groups ? { addon_group_ids: data.addon_groups as string[] } : {}),
  }
  if (Object.keys(update).length) await updateProductsWorkflow(c).run({ input: { selector: { id }, update } })
  // After the categories: they decide which specs are allowed.
  if (Object.keys(catalog).length) await updateProductCatalogWorkflow(c).run({ input: { product_id: id, ...catalog } })
  if (data.sku) {
    const [variant] = current.variants as { id: string }[]
    await updateProductVariantsWorkflow(c).run({ input: { product_variants: [{ id: variant.id, sku: String(data.sku) }] } })
  }
}

async function insertProduct(c: MedusaContainer, data: Row) {
  const { price_kwd, quantity, handle: wanted, sku, ...fields } = data
  const taken = await rows(c, "product", ["id"], { handle: wanted }, 1)
  if (taken.length) throw refused("المنتج ده اتضاف قبل كده. ما اتعملش نسخة تانية.")
  const { id } = await createAiProduct(c, {
    handle: String(wanted),
    status: "draft",
    category_id: null,
    brand_id: null,
    addon_group_ids: [],
    price_kwd: Number(price_kwd),
    sku: (sku as string | undefined) ?? null,
    variants: null,
    images: [],
    content: { title_ar: String(data.title_ar) },
    specs: {},
  })
  try {
    const current = await getProduct(c, id)
    await saveProduct(c, id, { ...(sku ? { mpn: sku } : {}), ...fields }, current)
    if (quantity !== undefined) {
      await setVariantStockWorkflow(c).run({ input: { variant_id: (current.variants as { id: string }[])[0].id, quantity: Number(quantity) } })
    }
  } catch (error) {
    // Half a product is worse than none.
    await deleteProductsWorkflow(c).run({ input: { ids: [id] } })
    throw error
  }
  return id
}

// --- offers and coupons ------------------------------------------------------------

const CreateOffer = z
  .object({
    title: text(120).describe("Arabic, shown in the store"),
    description: z.string().trim().max(300).optional(),
    starts_at: dateTime.optional().describe("now if left out"),
    ends_at: dateTime.describe("Kuwait is +03:00"),
    items: z
      .array(z.object({ product_id: z.string(), sale_price_kwd: z.number().positive().optional(), discount_percent: z.number().min(1).max(90).optional() }).strict())
      .min(1)
      .max(100)
      .describe("each with either sale_price_kwd or discount_percent"),
  })
  .strict()
const UpdateOffer = z
  .object({ title: text(120), description: z.string().trim().max(300), starts_at: dateTime, ends_at: dateTime, status: z.enum(["active", "draft"]).describe("draft pauses it") })
  .partial()
  .strict()
type OfferItem = { variant_id: string; name: string; from: number; to: number }

const kwdPrice = (v: { prices?: { amount: number; currency_code: string }[] }) => v.prices?.find((p) => p.currency_code === "kwd")?.amount
const checkDates = (data: Row, current: Row | null) => {
  const from = data.starts_at ?? current?.starts_at
  const to = data.ends_at ?? current?.ends_at
  if (from && to && Date.parse(String(to)) <= Date.parse(String(from))) throw invalid("ends_at must be after starts_at.")
  if (!current && to && Date.parse(String(to)) <= Date.now()) throw invalid("ends_at is in the past.")
}

async function prepareOffer(c: MedusaContainer, data: Row, current: Row | null) {
  checkDates(data, current)
  if (current) return data
  const items: OfferItem[] = []
  for (const i of data.items as { product_id: string; sale_price_kwd?: number; discount_percent?: number }[]) {
    if ((i.sale_price_kwd === undefined) === (i.discount_percent === undefined)) throw invalid(`${i.product_id}: give exactly one of sale_price_kwd or discount_percent.`)
    const p = await one<{ title: string; variants?: { id: string; title?: string; prices?: { amount: number; currency_code: string }[] }[] }>(
      c,
      "product",
      ["id", "title", "variants.id", "variants.title", "variants.prices.amount", "variants.prices.currency_code"],
      i.product_id
    )
    for (const v of p.variants ?? []) {
      const from = kwdPrice(v)
      if (!from) throw invalid(`"${p.title}" has no KWD price.`)
      const to = Number((i.sale_price_kwd ?? from * (1 - i.discount_percent! / 100)).toFixed(3))
      if (to >= from) throw invalid(`"${p.title}": the sale price ${to} is not below the regular ${from}.`)
      items.push({ variant_id: v.id, name: `${p.title}${(p.variants?.length ?? 0) > 1 ? ` (${v.title})` : ""}`, from: Number(from), to })
    }
  }
  return { ...data, items }
}

const CreateCoupon = z
  .object({
    code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,30}$/, "3-30 letters, digits, - or _"),
    type: z.enum(["percentage", "fixed"]),
    value: z.number().positive().describe("percent (max 90), or KWD off the order"),
    usage_limit: z.number().int().min(1).optional().describe("total uses; unlimited if left out"),
    ends_at: dateTime.optional(),
  })
  .strict()
const UpdateCoupon = z.object({ status: z.enum(["active", "inactive"]) }).strict()

// --- categories and collections --------------------------------------------------------

const categoryFields = {
  name_ar: text(100),
  name_en: text(100),
  description_ar: z.string().trim().max(2000),
  description_en: z.string().trim().max(2000),
  handle,
  parent: z.string().nullable().describe("parent category handle; null for a main category"),
  is_active: z.boolean(),
  rank: z.number().int().min(0),
}
const UpdateCategory = z.object(categoryFields).partial().strict()
const CreateCategory = z.object({ ...UpdateCategory.shape, name_ar: categoryFields.name_ar, name_en: categoryFields.name_en }).strict()

async function categoryInput(c: MedusaContainer, data: Row, metadata: Row) {
  return {
    ...(data.name_ar !== undefined ? { name: String(data.name_ar) } : {}),
    ...(data.description_ar !== undefined ? { description: String(data.description_ar) } : {}),
    ...(data.handle !== undefined ? { handle: String(data.handle) } : {}),
    ...(data.is_active !== undefined ? { is_active: Boolean(data.is_active) } : {}),
    ...(data.rank !== undefined ? { rank: Number(data.rank) } : {}),
    ...(data.parent !== undefined ? { parent_category_id: data.parent ? (await findRef(c, "product_category", String(data.parent))).id : null } : {}),
    metadata: {
      ...metadata,
      ...(data.name_en !== undefined ? { name_en: data.name_en } : {}),
      ...(data.description_en !== undefined ? { description_en: data.description_en } : {}),
    },
  }
}

const collectionFields = {
  title_ar: text(150),
  title_en: text(150),
  handle,
  add_products: z.array(z.string()).max(100).describe("product ids"),
  remove_products: z.array(z.string()).max(100).describe("product ids"),
}
const UpdateCollection = z.object(collectionFields).partial().strict()
const CreateCollection = z
  .object({ title_ar: collectionFields.title_ar, title_en: collectionFields.title_en, handle, add_products: collectionFields.add_products.optional() })
  .strict()

const linkProducts = async (c: MedusaContainer, id: string, data: Row) => {
  const add = (data.add_products as string[] | undefined) ?? []
  const remove = (data.remove_products as string[] | undefined) ?? []
  if (add.length || remove.length) await batchLinkProductsToCollectionWorkflow(c).run({ input: { id, add, remove } })
}

const UpdatePage = SavePage.partial().extend({ published: z.boolean().optional().describe("true puts the saved text live, false hides the page") }).strict()
const Stock = z.object({ quantity: z.number().int().min(0).max(100_000) }).strict()

const requestKind = (label: string, entity: string, schema: z.ZodType, save: NonNullable<Kind["save"]>, extra: string[]): Kind => ({
  label,
  update: schema,
  list: (c) => rows(c, entity, ["id", "status", "created_at", ...extra], {}, 50),
  get: (c, id) => one(c, entity, ["*"], id),
  nameOf: (d) => String(d.customer_name ?? d.id ?? ""),
  save,
})

const kinds = {
  product: {
    label: "منتج",
    hint: "A new product is saved as a draft unless staff asked to publish. specs: only keys of spec_fields; only the given keys change. Prices of existing products: set_price.",
    create: CreateProduct,
    update: UpdateProduct,
    list: async () => {
      throw invalid("Use search_products to find products, then read_records with the id.")
    },
    get: async (c, id) => ({ ...(await getProduct(c, id)), spec_fields: (await productAttributes(c, id)).map((a) => ({ key: a.key, label: a.label_ar, type: a.type, unit: a.unit ?? undefined, options: a.options?.map((o) => o.value) })) }),
    nameOf: (d) => String(d.title_ar ?? ""),
    prepare: prepareProduct,
    show: async (c, d) => {
      if (!d.addon_groups) return d
      const groups = await catalogOf(c).listAddonGroups({}, { take: 200 })
      return { ...d, addon_groups: (d.addon_groups as string[]).map((id) => groups.find((g) => g.id === id)?.name_ar ?? id) }
    },
    insert: insertProduct,
    save: saveProduct,
  },
  stock: {
    label: "مخزون",
    hint: "id is a variant id (variant_...). Setting a quantity turns stock tracking on: at 0 it cannot be bought.",
    update: Stock,
    list: async () => {
      throw invalid("Read stock with a variant id from search_products.")
    },
    get: variantStock,
    nameOf: (d) => String(d.product ?? ""),
    save: (c, id, d) => setVariantStockWorkflow(c).run({ input: { variant_id: id, quantity: Number(d.quantity) } }),
  },
  category: {
    label: "قسم",
    create: CreateCategory,
    update: UpdateCategory,
    list: async (c) => rows(c, "product_category", ["id", "handle", "name"]),
    get: async (c, id) => {
      const r = await one<Row & { metadata?: Row | null; parent_category?: { handle: string } | null }>(
        c,
        "product_category",
        ["id", "name", "handle", "description", "is_active", "rank", "metadata", "parent_category.handle"],
        id
      )
      return {
        name_ar: r.name,
        name_en: r.metadata?.name_en ?? r.metadata?.en_name ?? null,
        description_ar: r.description ?? null,
        description_en: r.metadata?.description_en ?? null,
        ...pick(r, ["handle", "is_active", "rank"]),
        parent: r.parent_category?.handle ?? null,
      }
    },
    nameOf: (d) => String(d.name_ar ?? d.name ?? ""),
    prepare: async (c, d, current) => ({
      ...d,
      ...(d.parent ? { parent: (await findRef(c, "product_category", String(d.parent))).handle } : {}),
      ...(!current && !d.handle ? { handle: slugify(String(d.name_en)) } : {}),
      ...(!current && d.is_active === undefined ? { is_active: true } : {}),
    }),
    insert: async (c, d) => {
      const input = await categoryInput(c, d, {})
      const { result } = await createProductCategoriesWorkflow(c).run({ input: { product_categories: [{ ...input, name: String(d.name_ar) }] } })
      return result[0].id
    },
    save: async (c, id, d) => {
      const { metadata } = await one<{ metadata?: Row | null }>(c, "product_category", ["id", "metadata"], id)
      await updateProductCategoriesWorkflow(c).run({ input: { selector: { id }, update: await categoryInput(c, d, metadata ?? {}) } })
    },
  },
  collection: {
    label: "مجموعة منتجات",
    hint: 'handle "best-sellers" is the best sellers section of the homepage (first 8 products, hidden under 4). A product is in one collection at most.',
    create: CreateCollection,
    update: UpdateCollection,
    list: (c) => rows(c, "product_collection", ["id", "handle", "title"]),
    get: async (c, id) => {
      const r = await one<Row & { metadata?: Row | null }>(c, "product_collection", ["id", "title", "handle", "metadata"], id)
      const products = await rows<{ id: string; title: string }>(c, "product", ["id", "title"], { collection_id: id }, 100)
      return { title_ar: r.title, title_en: r.metadata?.en_title ?? null, handle: r.handle, products }
    },
    nameOf: (d) => String(d.title_ar ?? d.title ?? ""),
    prepare: async (c, d) => {
      await productTitles(c, [...((d.add_products as string[]) ?? []), ...((d.remove_products as string[]) ?? [])])
      return d
    },
    show: async (c, d) => {
      const titles = await productTitles(c, [...((d.add_products as string[]) ?? []), ...((d.remove_products as string[]) ?? [])])
      const names = (v: unknown) => (v as string[]).map((id) => titles.get(id) ?? id)
      return { ...d, ...(d.add_products ? { add_products: names(d.add_products) } : {}), ...(d.remove_products ? { remove_products: names(d.remove_products) } : {}) }
    },
    insert: async (c, d) => {
      const { result } = await createCollectionsWorkflow(c).run({
        input: { collections: [{ title: String(d.title_ar), handle: String(d.handle), metadata: { en_title: d.title_en } }] },
      })
      await linkProducts(c, result[0].id, d)
      return result[0].id
    },
    save: async (c, id, d) => {
      if (d.title_ar !== undefined || d.title_en !== undefined || d.handle !== undefined) {
        const { metadata } = await one<{ metadata?: Row | null }>(c, "product_collection", ["id", "metadata"], id)
        await updateCollectionsWorkflow(c).run({
          input: {
            selector: { id },
            update: {
              ...(d.title_ar !== undefined ? { title: String(d.title_ar) } : {}),
              ...(d.handle !== undefined ? { handle: String(d.handle) } : {}),
              ...(d.title_en !== undefined ? { metadata: { ...(metadata ?? {}), en_title: d.title_en } } : {}),
            },
          },
        })
      }
      await linkProducts(c, id, d)
    },
  },
  brand: {
    label: "ماركة",
    create: CreateBrand,
    update: UpdateBrand,
    list: async (c) => (await catalogOf(c).listBrands({}, { take: 500 })).map((b) => pick(b as unknown as Row, ["id", "name", "is_active"])),
    get: async (c, id) => pick((await catalogOf(c).retrieveBrand(id)) as unknown as Row, shapeKeys(CreateBrand)),
    nameOf: (d) => String(d.name ?? ""),
    insert: async (c, d) => (await createBrandWorkflow(c).run({ input: d as never })).result.id,
    save: (c, id, d) => updateBrandWorkflow(c).run({ input: { ...d, id } as never }),
  },
  addon_group: {
    label: "قطعة إضافية",
    hint: "Extras sold with a product (memory card, installation, SIM). options is the full list: keep each current option's id, one left out is deleted. Price is per unit and added to the product's. Then put the group in a product's addon_groups. A data SIM is kind other.",
    create: CreateAddonGroup,
    update: UpdateAddonGroup,
    list: async (c) =>
      (await catalogOf(c).listAddonGroups({}, { take: 200, relations: ["options"] })).map((g) => ({
        id: g.id,
        name_ar: g.name_ar,
        options: g.options.map((o) => `${o.name_ar}: ${Number(o.price)}${o.is_active ? "" : " (off)"}`),
      })),
    get: async (c, id) => {
      const g = await catalogOf(c).retrieveAddonGroup(id, { relations: ["options"] })
      const options = [...g.options].sort((a, b) => a.rank - b.rank).map((o) => ({ ...pick(o as unknown as Row, ["id", "name_ar", "name_en", "sku", "is_active", "rank"]), price: Number(o.price) }))
      return { ...pick(g as unknown as Row, shapeKeys(CreateAddonGroup)), options }
    },
    nameOf: (d) => String(d.name_ar ?? ""),
    insert: async (c, d) => (await createAddonGroupWorkflow(c).run({ input: d as never })).result.id,
    save: (c, id, d) => updateAddonGroupWorkflow(c).run({ input: { ...d, id } as never }),
  },
  spec_template: {
    label: "قالب مواصفات",
    hint: "The spec fields products of its categories have. attributes is the full list; never rename a key in use.",
    create: CreateSpecTemplate,
    update: UpdateSpecTemplate,
    list: (c) => rows(c, "spec_template", ["id", "name_ar", "product_categories.name"]),
    get: async (c, id) => {
      const t = await one<Row & { product_categories?: { id: string }[] }>(c, "spec_template", ["id", "name_ar", "name_en", "attributes", "rank", "product_categories.id"], id)
      return { ...pick(t, ["name_ar", "name_en", "attributes", "rank"]), category_ids: (t.product_categories ?? []).map((x) => x.id).sort() }
    },
    nameOf: (d) => String(d.name_ar ?? ""),
    show: async (c, d) => {
      if (!d.category_ids) return d
      const all = await rows<{ id: string; name: string }>(c, "product_category", ["id", "name"])
      return { ...d, category_ids: (d.category_ids as string[]).map((id) => all.find((x) => x.id === id)?.name ?? id) }
    },
    insert: async (c, d) => ((await createSpecTemplateWorkflow(c).run({ input: d as never })).result as { id: string }).id,
    save: (c, id, d) => updateSpecTemplateWorkflow(c).run({ input: { ...d, id } as never }),
  },
  offer: {
    label: "عرض",
    hint: "Sale prices for a period, with a countdown in the store.",
    create: CreateOffer,
    update: UpdateOffer,
    list: (c) => rows(c, "price_list", ["id", "title", "status", "starts_at", "ends_at"]),
    get: async (c, id) => plain(pick(await one(c, "price_list", ["id", "title", "description", "status", "starts_at", "ends_at"], id), ["title", "description", "status", "starts_at", "ends_at"])),
    nameOf: (d) => String(d.title ?? ""),
    prepare: prepareOffer,
    show: async (_c, d) => (d.items ? { ...d, items: (d.items as OfferItem[]).map((i) => `${i.name}: ${i.from.toFixed(3)} ← ${i.to.toFixed(3)} د.ك`) } : d),
    insert: async (c, d) => {
      const items = d.items as OfferItem[]
      const now = await rows<{ id: string; prices?: { amount: number; currency_code: string }[] }>(c, "product_variant", ["id", "prices.amount", "prices.currency_code"], { id: items.map((i) => i.variant_id) })
      const moved = items.filter((i) => Number(kwdPrice(now.find((v) => v.id === i.variant_id) ?? {})) !== i.from)
      if (moved.length) throw refused(`السعر الأساسي اتغيّر من وقت الاقتراح (${moved.map((i) => i.name).join("، ")}). اطلب العرض تاني.`)
      const { result } = await createPriceListsWorkflow(c).run({
        input: {
          price_lists_data: [
            {
              title: String(d.title),
              description: String(d.description ?? d.title),
              type: "sale",
              status: "active",
              starts_at: new Date(String(d.starts_at ?? new Date().toISOString())).toISOString(),
              ends_at: new Date(String(d.ends_at)).toISOString(),
              prices: items.map((i) => ({ variant_id: i.variant_id, amount: i.to, currency_code: "kwd" })),
            },
          ] as never,
        },
      })
      return result[0].id
    },
    save: (c, id, d) => updatePriceListsWorkflow(c).run({ input: { price_lists_data: [{ id, ...d }] as never } }),
  },
  coupon: {
    label: "كود خصم",
    hint: "A code the customer types at checkout, off the whole order.",
    create: CreateCoupon,
    update: UpdateCoupon,
    list: (c) => rows(c, "promotion", ["id", "code", "status", "limit", "used", "application_method.type", "application_method.value"]),
    get: (c, id) => one(c, "promotion", ["id", "code", "status", "limit", "used", "application_method.type", "application_method.value", "campaign.ends_at"], id),
    nameOf: (d) => String(d.code ?? ""),
    prepare: async (_c, d, current) => {
      checkDates(d, current)
      if (!current && d.type === "percentage" && Number(d.value) > 90) throw invalid("A percentage is at most 90.")
      return d
    },
    insert: async (c, d) => {
      const { result } = await createPromotionsWorkflow(c).run({
        input: {
          promotionsData: [
            {
              code: String(d.code),
              type: "standard",
              status: "active",
              is_automatic: false,
              ...(d.usage_limit ? { limit: Number(d.usage_limit) } : {}),
              application_method: { type: d.type as "percentage" | "fixed", value: Number(d.value), target_type: "order", currency_code: "kwd" },
              ...(d.ends_at ? { campaign: { name: String(d.code), campaign_identifier: String(d.code), starts_at: new Date(), ends_at: new Date(String(d.ends_at)) } } : {}),
            } as never,
          ],
        },
      })
      return result[0].id
    },
    save: (c, id, d) => updatePromotionsWorkflow(c).run({ input: { promotionsData: [{ id, status: d.status as "active" }] } }),
  },
  hero_slide: {
    label: "بانر الرئيسية",
    create: CreateHeroSlide,
    update: UpdateHeroSlide,
    list: async (c) => (await contentOf(c).listHeroSlides({}, { order: { rank: "ASC" } })).map((s) => pick(s as unknown as Row, ["id", "title_ar", "is_active", "rank"])),
    get: async (c, id) => plain(pick((await contentOf(c).retrieveHeroSlide(id)) as unknown as Row, shapeKeys(CreateHeroSlide))),
    nameOf: (d) => String(d.title_ar ?? ""),
    prepare: async (_c, d, current) => {
      checkDates(d, current)
      return d
    },
    insert: async (c, d) => (await createHeroSlideWorkflow(c).run({ input: withDates(d) as never })).result.id,
    save: (c, id, d) => updateHeroSlideWorkflow(c).run({ input: { ...withDates(d), id } as never }),
  },
  trust_badge: {
    label: "شريط المميزات تحت البانر",
    hint: "Reuse the icon names of the current badges.",
    create: CreateTrustBadge,
    update: UpdateTrustBadge,
    list: async (c) => (await contentOf(c).listTrustBadges({}, { order: { rank: "ASC" } })).map((b) => pick(b as unknown as Row, ["id", ...shapeKeys(CreateTrustBadge)])),
    get: async (c, id) => pick((await contentOf(c).retrieveTrustBadge(id)) as unknown as Row, shapeKeys(CreateTrustBadge)),
    nameOf: (d) => String(d.title_ar ?? ""),
    insert: async (c, d) => (await createTrustBadgeWorkflow(c).run({ input: d as never })).result.id,
    save: (c, id, d) => updateTrustBadgeWorkflow(c).run({ input: { ...d, id } as never }),
  },
  contact: {
    label: "بيانات التواصل",
    hint: 'One record, id "contact".',
    update: UpdateSiteSettings,
    list: async (c) => [{ id: "contact", ...pick((await contentOf(c).getSettings()) as unknown as Row, shapeKeys(UpdateSiteSettings)) }],
    get: async (c) => pick((await contentOf(c).getSettings()) as unknown as Row, shapeKeys(UpdateSiteSettings)),
    nameOf: () => "المتجر",
    save: (c, _id, d) => updateSiteSettingsWorkflow(c).run({ input: d as never }),
  },
  page: {
    label: "صفحة",
    hint: 'Policy and information pages; id is the slug. Plain text, "## " for headings, no HTML. Never invent legal or commercial terms: mark what staff must supply as ⟦...⟧, which blocks publishing. Saving changes the draft; published: true puts it live.',
    update: UpdatePage,
    list: async (c) => {
      const saved = await contentOf(c).listContentPages({}, { take: 100 })
      return CONTENT_PAGES.map((p) => {
        const row = saved.find((r) => r.slug === p.slug)
        return { id: p.slug, name: p.label, published: row?.is_published ?? false, written: Boolean(row), unpublished_changes: row?.has_draft_changes ?? false }
      })
    },
    get: async (c, id) => {
      const slug = knownSlug(id)
      const [row] = await contentOf(c).listContentPages({ slug }, { take: 1 })
      return { ...pick((row ?? {}) as unknown as Row, shapeKeys(SavePage)), published: row?.is_published ?? false, page: CONTENT_PAGES.find((p) => p.slug === slug)!.label }
    },
    nameOf: (d) => String(d.page ?? ""),
    save: async (c, id, d, current, actor) => {
      const { published, ...content } = d
      if (Object.keys(content).length) {
        const draft = { ...pick(current, shapeKeys(SavePage)), ...content }
        if (!draft.title_ar) draft.title_ar = current.page
        await savePageDraftWorkflow(c).run({ input: { ...draft, slug: id } as never })
      }
      if (published === true) await publishPageWorkflow(c).run({ input: { slug: id, user_id: actor.user_id ?? null } })
      if (published === false) await unpublishPageWorkflow(c).run({ input: { slug: id } })
    },
  },
  quote_request: requestKind("طلب عرض سعر", "quote_request", UpdateQuoteRequest, (c, id, d) => updateQuoteRequestWorkflow(c).run({ input: { ...d, id } as never }), ["customer_name", "product_title"]),
  install_request: requestKind("طلب تركيب", "install_request", UpdateInstallRequest, (c, id, d) => updateInstallRequestWorkflow(c).run({ input: { ...d, id } as never }), ["customer_name"]),
} satisfies Record<string, Kind>

export type KindName = keyof typeof kinds
export const KIND_NAMES = Object.keys(kinds) as [KindName, ...KindName[]]
const kindOf = (name: KindName) => kinds[name] as Kind

const jsonSchema = (schema?: z.ZodType) => {
  if (!schema) return undefined
  const { $schema: _s, additionalProperties: _a, type: _t, ...rest } = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as Row
  return rest
}

/** The records of a kind, or one of them, and the fields that can be set. */
export async function readRecords(c: MedusaContainer, name: KindName, id?: string, q?: string) {
  const kind = kindOf(name)
  const about = { ...(kind.hint ? { hint: kind.hint } : {}), now: new Date().toISOString() }
  if (id) return { ...about, id, current: await kind.get(c, id), fields: jsonSchema(kind.update) }
  const create = kind.create ? jsonSchema(kind.create) : "This kind cannot be added, only edited."
  // Products are too many to list; their fields are still readable for a new one.
  if (name === "product" || name === "stock") return { ...about, note: "Find products with search_products, then read one by id.", fields_for_new: create }
  const all = await kind.list(c)
  const found = q ? all.filter((r) => JSON.stringify(r).toLowerCase().includes(q.toLowerCase())) : all
  return { ...about, fields_for_new: create, records: found }
}

// --- the summary the staff member approves ------------------------------------------------

const LABELS: Record<string, string> = {
  title_ar: "الاسم", title_en: "الاسم بالإنجليزي", name_ar: "الاسم", name_en: "الاسم بالإنجليزي", name: "الاسم", title: "الاسم",
  subtitle_ar: "العنوان الفرعي", subtitle_en: "العنوان الفرعي بالإنجليزي", description_ar: "الوصف", description_en: "الوصف بالإنجليزي", description: "الوصف",
  status: "الحالة", categories: "الأقسام", category_ids: "الأقسام", collection: "المجموعة", brand: "الماركة", addon_groups: "الإضافات", images: "الصور", sku: "الموديل/SKU",
  price_kwd: "السعر (د.ك)", quantity: "الكمية", highlights_ar: "المميزات", highlights_en: "المميزات بالإنجليزي", box_contents_ar: "محتويات العلبة", box_contents_en: "محتويات العلبة بالإنجليزي",
  specs: "المواصفات", faq: "الأسئلة الشائعة", seo_title_ar: "عنوان جوجل", seo_title_en: "عنوان جوجل بالإنجليزي", seo_description_ar: "وصف جوجل", seo_description_en: "وصف جوجل بالإنجليزي",
  mpn: "رقم الموديل", series: "السلسلة", price_on_request: "السعر عند الطلب", warranty_months: "الضمان (شهر)", source_url: "المصدر", handle: "الرابط", parent: "القسم الرئيسي",
  is_active: "ظاهر", rank: "الترتيب", add_products: "منتجات تتضاف", remove_products: "منتجات تتشال", logo_url: "اللوجو", image_url: "الصورة", kind: "النوع", selection: "طريقة الاختيار",
  is_required: "إلزامي", options: "الاختيارات", attributes: "الحقول", starts_at: "البداية", ends_at: "النهاية", items: "المنتجات", code: "الكود", type: "النوع", value: "القيمة",
  usage_limit: "أقصى استخدام", eyebrow_ar: "السطر العلوي", eyebrow_en: "السطر العلوي بالإنجليزي", highlight_ar: "الكلمة المميزة", highlight_en: "الكلمة المميزة بالإنجليزي",
  cta_label_ar: "الزرار", cta_label_en: "الزرار بالإنجليزي", cta_url: "رابط الزرار", banner_url: "صورة البانر", banner_mobile_url: "صورة البانر للموبايل", icon: "الأيقونة",
  whatsapp: "واتساب", phone: "التليفون", email: "الإيميل", address_ar: "العنوان", address_en: "العنوان بالإنجليزي", hours_ar: "المواعيد", hours_en: "المواعيد بالإنجليزي",
  summary_ar: "الملخص", summary_en: "الملخص بالإنجليزي", body_ar: "النص", body_en: "النص بالإنجليزي", published: "منشورة للعملاء", admin_note: "ملاحظة", price: "السعر (د.ك)",
  key: "المفتاح", label_ar: "الحقل", label_en: "الحقل بالإنجليزي", unit: "الوحدة", question_ar: "سؤال", answer_ar: "جواب", question_en: "سؤال بالإنجليزي", answer_en: "جواب بالإنجليزي",
}
const STATUS: Record<string, string> = {
  published: "منشور", draft: "مسودة", active: "شغال", inactive: "موقوف", new: "جديد", contacted: "تم التواصل", quoted: "اتبعت السعر", won: "تم البيع",
  lost: "ما تمش", scheduled: "اتحدد موعد", done: "خلص", cancelled: "ملغي",
}
const KUWAIT = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kuwait" })

const show = (key: string, v: unknown): string => {
  if (v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length)) return "فاضي"
  if (typeof v === "boolean") return v ? "نعم" : "لا"
  if (key === "status") return STATUS[String(v)] ?? String(v)
  if (key === "type" && v === "percentage") return "نسبة %"
  if (key === "type" && v === "fixed") return "مبلغ ثابت (د.ك)"
  if (key.endsWith("_at")) return `${KUWAIT.format(new Date(String(v)))} (الكويت)`
  if (Array.isArray(v)) return v.map((x) => `\n   - ${typeof x === "object" ? show("", x) : x}`).join("")
  if (typeof v === "object") {
    return Object.entries(v as Row)
      .filter(([k, x]) => k !== "id" && x !== null && x !== undefined)
      .map(([k, x]) => `${LABELS[k] ?? k}: ${Array.isArray(x) ? x.map((y) => (typeof y === "object" ? show("", y) : y)).join("، ") : show(k, x)}`)
      .join("، ")
  }
  return String(v)
}
const isMap = (v: unknown): v is Row => !!v && typeof v === "object" && !Array.isArray(v)

function changeLine(key: string, before: unknown, after: unknown): string {
  const label = `• ${LABELS[key] ?? key}`
  if (isMap(after)) {
    // A map such as specs: only what changes.
    const old = isMap(before) ? before : {}
    const keys = [...new Set([...Object.keys(old), ...Object.keys(after)])].filter((k) => JSON.stringify(old[k]) !== JSON.stringify(after[k]))
    return `${label}:${keys.map((k) => `\n   - ${k}: ${show(k, old[k])} ← ${show(k, after[k])}`).join("")}`
  }
  // The new text is always whole: it is what gets approved. The old one only reminds.
  const old = show(key, before)
  return Array.isArray(after) || String(after).length > 80 || old.length > 80
    ? `${label} (قبل: ${old.length > 160 ? `${old.slice(0, 160)}…` : old})\n   بعد: ${show(key, after)}`
    : `${label}: ${old} ← ${show(key, after)}`
}

// --- proposal and execution ------------------------------------------------------------------

const describeErrors = (error: z.ZodError) => error.issues.map((i) => `${i.path.join(".") || "data"}: ${i.message}`).join("; ")

async function assertNew(c: MedusaContainer, name: KindName, data: Row) {
  if (name === "product") return // by handle and SKU
  const kind = kindOf(name)
  const twin = (await kind.list(c)).find((r) => same(kind.nameOf(r), kind.nameOf(data)) || (data.handle && same(r.handle, data.handle)))
  if (twin) throw refused(`فيه ${kind.label} بنفس الاسم أو الرابط: "${kind.nameOf(data)}" (${twin.id}). عدّله بدل ما تضيف واحد تاني.`)
}

export async function proposeRecord(c: MedusaContainer, name: KindName, id: string | undefined, raw: unknown) {
  const kind = kindOf(name)
  const schema = id ? kind.update : kind.create
  if (!schema) throw invalid(`A ${name} can only be ${id ? "added" : "edited; pass its id"}.`)
  const parsed = schema.safeParse(raw)
  if (!parsed.success) throw invalid(`${describeErrors(parsed.error)}. Read the fields with read_records.`)
  const current = id ? plain(await kind.get(c, id)) : null
  let data = plain(parsed.data) as Row
  if (kind.prepare) data = plain(await kind.prepare(c, data, current))
  if (current) data = Object.fromEntries(Object.entries(data).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(current[k] ?? null)))
  if (!Object.keys(data).length) throw invalid("Nothing to change: these are already the current values.")
  if (!current) await assertNew(c, name, data)

  const after = kind.show ? await kind.show(c, data) : data
  const before = current && kind.show ? await kind.show(c, { ...pick(current, Object.keys(data)), add_products: undefined, remove_products: undefined }) : current
  const lines = Object.entries(after).map(([k, v]) => (current && k in current ? changeLine(k, before?.[k], v) : `• ${LABELS[k] ?? k}: ${show(k, v)}`))
  const isDraft = name === "product" && !current && data.status !== "published"
  return {
    input: { kind: name, id: id ?? null, data, expected: current ? pick(current, Object.keys(data)) : null },
    summary: [`${current ? "تعديل" : "إضافة"} ${kind.label}${isDraft ? " (مسودة مخفية)" : ""}: ${kind.nameOf(current ?? data)}`, ...lines].join("\n"),
  }
}

export async function applyRecord(c: MedusaContainer, input: Row, actor: Actor): Promise<{ result: string; kind: KindName; id: string }> {
  const { kind: name, id, data, expected } = input as { kind: KindName; id: string | null; data: Row; expected: Row | null }
  const kind = kindOf(name)
  if (!id) {
    await assertNew(c, name, data)
    const created = await kind.insert!(c, data)
    return { result: name === "product" && data.status !== "published" ? "المنتج اتحفظ كمسودة. راجعه وانشره." : `تمت إضافة ${kind.label}.`, kind: name, id: created }
  }
  const current = plain(await kind.get(c, id))
  const changed = Object.keys(expected ?? {}).filter((k) => JSON.stringify(current[k] ?? null) !== JSON.stringify(expected![k]))
  if (changed.length) {
    throw refused(`البيانات اتعدّلت من وقت الاقتراح (${changed.map((k) => LABELS[k] ?? k).join("، ")}). ما اتنفذش التعديل؛ اطلبه تاني.`)
  }
  await kind.save!(c, id, data, current, actor)
  return { result: `تم تعديل ${kind.label}.`, kind: name, id }
}

