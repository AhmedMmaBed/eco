import { createServer, Server } from "node:http"
import { AddressInfo } from "node:net"

import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"

import { CATALOG_MODULE } from "../../src/modules/catalog"

jest.setTimeout(180 * 1000)

// Photos: "public" links resolve to a fixed image, one of them is broken.
jest.mock("../../src/workflows/ai-product/source", () => ({
  ...jest.requireActual("../../src/workflows/ai-product/source"),
  fetchImage: async (url: string) => {
    if (url.includes("broken")) throw new Error("Not an image (404)")
    const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="
    return { bytes: Buffer.from(png, "base64"), type: "image/png" }
  },
}))

// What the assistant can add and edit, each through the real chat, proposal and
// confirm endpoints. The model is a stand-in that makes one tool call.
let nextCall: { name: string; input: unknown } | null = null
let toolResult = ""
let model: Server
beforeAll(async () => {
  model = createServer((req, res) => {
    let raw = ""
    req.on("data", (c) => (raw += c))
    req.on("end", () => {
      const last = JSON.parse(raw).messages.at(-1)
      if (Array.isArray(last.content) && last.content[0]?.type === "tool_result") toolResult = last.content[0].content
      const content = nextCall ? [{ type: "tool_use", id: "t1", ...nextCall }] : [{ type: "text", text: "ok" }]
      const stop_reason = nextCall ? "tool_use" : "end_turn"
      nextCall = null
      res.setHeader("content-type", "application/json")
      res.end(JSON.stringify({ id: "m", type: "message", role: "assistant", model: "x", stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 }, content, stop_reason }))
    })
  })
  await new Promise<void>((resolve) => model.listen(0, "127.0.0.1", resolve))
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(model.address() as AddressInfo).port}`
})
afterAll(() => new Promise<void>((resolve) => model.close(() => resolve())))

type Action = { summary: string; signature: string }

medusaIntegrationTestRunner({
  inApp: true,
  env: {},
  testSuite: ({ api, getContainer }) => {
    let admin: { headers: Record<string, string>; validateStatus: () => boolean }

    beforeEach(async () => {
      const container = getContainer()
      const user = await container.resolve(Modules.USER).createUsers({ email: "admin@test.local" })
      const identity = await container.resolve(Modules.AUTH).createAuthIdentities({
        provider_identities: [{ provider: "emailpass", entity_id: "admin@test.local" }],
        app_metadata: { user_id: user.id },
      })
      const { http } = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE).projectConfig
      const token = generateJwtToken({ actor_id: user.id, actor_type: "user", auth_identity_id: identity.id }, { secret: http.jwtSecret, expiresIn: "1h" })
      admin = { headers: { authorization: `Bearer ${token}` }, validateStatus: () => true }
      await api.post("/admin/integrations/assistant", { enabled: true, values: { api_key: "sk-ant-test" } }, admin)
    })

    const call = async (name: string, input: unknown) => {
      nextCall = { name, input }
      toolResult = ""
      const { data } = await api.post("/admin/assistant/chat", { messages: [], text: "x" }, admin)
      return data.actions as Action[]
    }
    const read = async (kind: string, id?: string) => {
      await call("read_records", { kind, id })
      return JSON.parse(toolResult)
    }
    const propose = async (kind: string, id: string | undefined, data: unknown) => {
      const [action] = await call("save_record", { kind, id, data })
      if (!action) throw new Error(`no proposal: ${toolResult}`)
      return action
    }
    const apply = async (action: Action) => api.post("/admin/assistant/execute", { action }, admin)
    /** Proposes and confirms; returns the summary and the record's id. */
    const save = async (kind: string, id: string | undefined, data: unknown) => {
      const action = await propose(kind, id, data)
      const res = await apply(action)
      if (res.status !== 200) throw new Error(res.data.message)
      return { summary: action.summary, id: res.data.id as string, action }
    }
    const get = async (path: string) => (await api.get(path, admin)).data

    it("adds a full product as a draft, once, and edits it", async () => {
      const container = getContainer()
      const [profile] = await container.resolve(Modules.FULFILLMENT).createShippingProfiles([{ name: "Default", type: "default" }])
      await container.resolve(Modules.STOCK_LOCATION).createStockLocations({ name: "Hawally" })

      const category = await save("category", undefined, { name_ar: "كاميرات", name_en: "Cameras" })
      const child = await save("category", undefined, { name_ar: "داخلية", name_en: "Indoor", parent: "cameras" })
      await save("spec_template", undefined, {
        name_ar: "كاميرات",
        name_en: "Cameras",
        attributes: [
          { key: "resolution_mp", label_ar: "الدقة", label_en: "Resolution", type: "number", unit: "MP" },
          { key: "wifi", label_ar: "واي فاي", label_en: "Wi-Fi", type: "boolean" },
        ],
        category_ids: [category.id, child.id],
      })
      await save("brand", undefined, { name: "Tapo", handle: "tapo" })
      const card = await save("addon_group", undefined, { name_ar: "بطاقة ذاكرة", name_en: "Memory card", kind: "memory_card", options: [{ name_ar: "64GB", name_en: "64GB", price: 6.9 }] })
      const collection = await save("collection", undefined, { title_ar: "الأكثر مبيعاً", title_en: "Best sellers", handle: "best-sellers" })

      const fresh = await read("product")
      expect(Object.keys(fresh.fields_for_new.properties)).toEqual(expect.arrayContaining(["price_kwd", "quantity", "specs", "images", "warranty_months"]))

      const input = {
        title_ar: "كاميرا Tapo C225",
        title_en: "Tapo C225 Camera",
        price_kwd: 15.9,
        quantity: 7,
        sku: "TAPO-C225",
        brand: "tapo",
        categories: ["داخلية"],
        addon_groups: [card.id],
        specs: { resolution_mp: 4 },
        images: ["https://maker.example/a.png"],
      }
      const action = await propose("product", undefined, input)
      expect(action.summary).toContain("مسودة مخفية")
      expect(action.summary).toContain("بطاقة ذاكرة") // names, not ids
      expect((await get("/admin/products")).count).toBe(0)
      const applied = await apply(action)
      expect(applied.data).toMatchObject({ kind: "product", result: expect.stringContaining("مسودة") })
      const id = applied.data.id

      const load = async () => (await get(`/admin/products/${id}?fields=title,status,thumbnail,collection_id,shipping_profile.id,categories.id,variants.id,variants.sku,variants.manage_inventory,variants.prices.*`)).product
      const product = await load()
      expect(product).toMatchObject({
        status: "draft",
        shipping_profile: { id: profile.id },
        categories: [{ id: child.id }],
        variants: [{ sku: "TAPO-C225", manage_inventory: true, prices: [{ amount: 15.9, currency_code: "kwd" }] }],
      })
      expect(product.thumbnail).not.toContain("maker.example") // copied to the store
      const { catalog } = await get(`/admin/catalog/products/${id}`)
      expect(catalog).toMatchObject({ brand: { name: "Tapo" }, addon_group_ids: [card.id], detail: { title_en: "Tapo C225 Camera", specs: { resolution_mp: 4 }, mpn: "TAPO-C225" } })

      // Once only.
      const again = await apply(action)
      expect(again.status).toBe(400)
      expect(again.data.message).toContain("اتضاف قبل كده")
      expect(await call("save_record", { kind: "product", data: input })).toHaveLength(0)
      expect(toolResult).toContain("already used")

      // Editing changes the given fields only; specs are merged.
      const edit = await save("product", id, { status: "published", warranty_months: 24, specs: { wifi: true }, collection: "best-sellers", categories: ["cameras", "indoor"] })
      expect(edit.summary).toContain("مسودة ← منشور")
      expect(edit.summary).toContain("wifi: فاضي ← نعم")
      expect(edit.summary).not.toContain("resolution_mp")
      expect(await load()).toMatchObject({ title: "كاميرا Tapo C225", status: "published", collection_id: collection.id })
      expect((await load()).categories).toHaveLength(2)
      const after = (await get(`/admin/catalog/products/${id}`)).catalog
      expect(after.detail).toMatchObject({ warranty_months: 24, specs: { resolution_mp: 4, wifi: true }, title_en: "Tapo C225 Camera" })
      expect(after.brand.name).toBe("Tapo")

      // Stock.
      const stock = await read("stock", product.variants[0].id)
      expect(stock.current).toMatchObject({ quantity: 7 })
      const more = await save("stock", product.variants[0].id, { quantity: 12 })
      expect(more.summary).toContain("الكمية: 7 ← 12")
      expect((await read("stock", product.variants[0].id)).current.quantity).toBe(12)

      // Collection products.
      const out = await save("collection", collection.id, { remove_products: [id] })
      expect(out.summary).toContain("كاميرا Tapo C225")
      expect((await load()).collection_id).toBeNull()

      // An offer, computed from the regular price and refused when that moves.
      const offer = { title: "عرض الكاميرات", ends_at: new Date(Date.now() + 864e5).toISOString(), items: [{ product_id: id, discount_percent: 10 }] }
      const stale = await propose("offer", undefined, offer)
      expect(stale.summary).toContain("15.900 ← 14.310")
      const price = (amount: number) => api.post(`/admin/products/${id}/variants/${product.variants[0].id}`, { prices: [{ amount, currency_code: "kwd" }] }, admin)
      await price(20)
      expect((await apply(stale)).data.message).toContain("السعر الأساسي اتغيّر")
      const live = await save("offer", undefined, offer)
      const { price_list } = await get(`/admin/price-lists/${live.id}`)
      expect(price_list).toMatchObject({ type: "sale", status: "active" })
      const prices = async () => (await get(`/admin/price-lists/${live.id}/prices`)).prices
      expect(await prices()).toMatchObject([{ amount: 18, currency_code: "kwd" }])
      await save("offer", live.id, { status: "draft" })
      expect((await get(`/admin/price-lists/${live.id}`)).price_list).toMatchObject({ status: "draft", title: "عرض الكاميرات" })
      expect(await prices()).toHaveLength(1)
    })

    it("leaves nothing behind when a new product fails half way", async () => {
      await save("category", undefined, { name_ar: "كاميرات", name_en: "Cameras" })
      const res = await apply(await propose("product", undefined, { title_ar: "س س", title_en: "Broken photo", price_kwd: 5, categories: ["cameras"], images: ["https://maker.example/broken.png"] }))
      expect(res.status).toBe(400)
      expect(res.data.message).toContain("broken.png")
      expect((await get("/admin/products")).count).toBe(0)
    })

    it("edits categories, brands, add-ons and coupons without losing the rest", async () => {
      const cat = await save("category", undefined, { name_ar: "شبكات", name_en: "Networking", description_en: "Routers" })
      await api.post(`/admin/product-categories/${cat.id}`, { metadata: { name_en: "Networking", description_en: "Routers", bnpl: { taly: true } } }, admin)
      await save("category", cat.id, { name_en: "Networks" })
      expect((await get(`/admin/product-categories/${cat.id}`)).product_category).toMatchObject({ name: "شبكات", metadata: { name_en: "Networks", description_en: "Routers", bnpl: { taly: true } } })

      const brand = await save("brand", undefined, { name: "Deco", handle: "deco" })
      await save("brand", brand.id, { is_active: false })
      expect((await read("brand", brand.id)).current).toMatchObject({ name: "Deco", is_active: false })

      const group = await save("addon_group", undefined, { name_ar: "التركيب", name_en: "Installation", kind: "installation", options: [{ name_ar: "في المنزل", name_en: "At home", price: 10 }] })
      const { current } = await read("addon_group", group.id)
      const edited = await save("addon_group", group.id, { options: [{ ...current.options[0], price: 12 }, { name_ar: "في المحل", name_en: "In store", price: 0 }] })
      expect(edited.summary).toContain("في المنزل")
      const options = (await read("addon_group", group.id)).current.options
      expect(options.map((o: { name_en: string; price: number }) => [o.name_en, o.price]).sort()).toEqual([["At home", 12], ["In store", 0]])
      expect(options.map((o: { id: string }) => o.id)).toContain(current.options[0].id)

      const twin = await call("save_record", { kind: "brand", data: { name: "deco", handle: "deco-2" } })
      expect(twin).toHaveLength(0)
      expect(toolResult).toContain(brand.id)

      const coupon = await save("coupon", undefined, { code: "laly10", type: "percentage", value: 10, usage_limit: 50, ends_at: new Date(Date.now() + 864e5).toISOString() })
      const { promotion } = await get(`/admin/promotions/${coupon.id}?fields=*application_method,*campaign`)
      expect(promotion).toMatchObject({ code: "LALY10", status: "active", limit: 50, application_method: { type: "percentage", value: 10, target_type: "order" } })
      expect(promotion.campaign.ends_at).toBeTruthy()
      expect((await apply(coupon.action)).status).toBe(400) // not twice
      await save("coupon", coupon.id, { status: "inactive" })
      expect((await get(`/admin/promotions/${coupon.id}`)).promotion.status).toBe("inactive")
    })

    it("edits the store's content and publishes a page", async () => {
      const slide = await save("hero_slide", undefined, { title_ar: "عرض", title_en: "Offer", cta_url: "/store", starts_at: "2027-01-01T00:00:00+03:00", ends_at: "2027-01-05T00:00:00+03:00" })
      expect(slide.summary).toContain("الكويت")
      await save("hero_slide", slide.id, { is_active: false })
      expect((await read("hero_slide", slide.id)).current).toMatchObject({ is_active: false, title_en: "Offer", ends_at: "2027-01-04T21:00:00.000Z" })

      const badge = await save("trust_badge", undefined, { icon: "truck", title_ar: "توصيل", title_en: "Delivery" })
      await save("trust_badge", badge.id, { subtitle_ar: "خلال يوم" })
      expect((await read("trust_badge", badge.id)).current).toMatchObject({ icon: "truck", subtitle_ar: "خلال يوم" })

      await save("contact", "contact", { phone: "+965 2222 3333", email: "shop@example.com" })
      await save("contact", "contact", { whatsapp: "+965 5555 6666" })
      expect((await get("/admin/content/settings")).settings).toMatchObject({ phone: "+965 2222 3333", email: "shop@example.com", whatsapp: "+965 5555 6666" })

      await save("page", "warranty", { title_ar: "الضمان", body_ar: "## المدة\n⟦المدة⟧" })
      const early = await apply(await propose("page", "warranty", { published: true }))
      expect(early.status).toBe(400) // a gap staff must fill
      await save("page", "warranty", { body_ar: "## المدة\nسنة من تاريخ الشراء.", published: true })
      const { page } = await get("/admin/content/pages/warranty")
      expect(page).toMatchObject({ title_ar: "الضمان", is_published: true, version: 1 })
      await save("page", "warranty", { title_en: "Warranty" })
      expect((await get("/admin/content/pages/warranty")).page).toMatchObject({ title_en: "Warranty", body_ar: "## المدة\nسنة من تاريخ الشراء.", is_published: true, has_draft_changes: true })
    })

    it("moves quote requests along, and refuses wrong fields and stale edits", async () => {
      const catalog = getContainer().resolve(CATALOG_MODULE) as { createQuoteRequests: (d: unknown) => Promise<{ id: string }> }
      const quote = await catalog.createQuoteRequests({ product_id: "prod_1", product_title: "Router", customer_name: "Sara", phone: "+96555550000", quantity: 2 })
      const stale = await propose("quote_request", quote.id, { status: "quoted" })
      await save("quote_request", quote.id, { status: "contacted", admin_note: "اتصلنا" })
      const res = await apply(stale)
      expect(res.status).toBe(400)
      expect(res.data.message).toContain("الحالة")

      expect(await call("save_record", { kind: "contact", id: "contact", data: { phone: "abc", fax: "1" } })).toHaveLength(0)
      expect(toolResult).toMatch(/phone.*fax|fax.*phone/s)
      expect(await call("save_record", { kind: "quote_request", data: { status: "won" } })).toHaveLength(0)
      expect(toolResult).toContain("can only be edited")
    })
  },
})
