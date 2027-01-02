import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"

jest.setTimeout(120 * 1000)

medusaIntegrationTestRunner({
  inApp: true,
  env: {},
  testSuite: ({ api: client, getContainer }) => {
    // Axios errors hold sockets, which jest can't report: keep status and body.
    const plain = (e: { response?: { status: number; data: unknown } }) => {
      throw new Error(`${e.response?.status} ${JSON.stringify(e.response?.data)}`)
    }
    const api = {
      get: (url: string, config?: object) => client.get(url, config).catch(plain),
      post: (url: string, body: unknown, config?: object) => client.post(url, body, config).catch(plain),
    }

    let admin: { headers: Record<string, string> }
    let store: { headers: Record<string, string> }
    let optionId: string
    let cartId: string

    const fees = (over: Record<string, number | null> = {}) => ({
      "العاصمة": 2, "حولي": 0, "الفروانية": 2.5, "مبارك الكبير": 3, "الأحمدي": 3.25, "الجهراء": null, ...over,
    })
    const save = (body: unknown) => api.post("/admin/delivery-rates", body, admin)
    const moveTo = (province?: string) =>
      api.post(
        `/store/carts/${cartId}`,
        { shipping_address: { first_name: "A", last_name: "B", address_1: "1", city: "x", country_code: "kw", phone: "50000000", province } },
        store
      )
    const offered = async () =>
      (await api.get(`/store/shipping-options?cart_id=${cartId}`, store)).data.shipping_options[0]?.amount ?? null
    const choose = () => api.post(`/store/carts/${cartId}/shipping-methods`, { option_id: optionId }, store)

    beforeEach(async () => {
      const container = getContainer()
      const user = await container.resolve(Modules.USER).createUsers({ email: "admin@test.local" })
      const identity = await container.resolve(Modules.AUTH).createAuthIdentities({
        provider_identities: [{ provider: "emailpass", entity_id: "admin@test.local" }],
        app_metadata: { user_id: user.id },
      })
      const { http } = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE).projectConfig
      const token = generateJwtToken(
        { actor_id: user.id, actor_type: "user", auth_identity_id: identity.id },
        { secret: http.jwtSecret, expiresIn: "1h" }
      )
      admin = { headers: { authorization: `Bearer ${token}` } }
      const post = async (url: string, body: unknown) => (await api.post(url, body, admin)).data

      const { sales_channel } = await post("/admin/sales-channels", { name: "Web" })
      const { api_key } = await post("/admin/api-keys", { title: "store", type: "publishable" })
      await post(`/admin/api-keys/${api_key.id}/sales-channels`, { add: [sales_channel.id] })
      store = { headers: { "x-publishable-api-key": api_key.token } }
      const { region } = await post("/admin/regions", { name: "Kuwait", currency_code: "kwd", countries: ["kw"] })
      const { stock_location } = await post("/admin/stock-locations", { name: "Hawally" })
      await post(`/admin/stock-locations/${stock_location.id}/sales-channels`, { add: [sales_channel.id] })
      const set = (
        await post(`/admin/stock-locations/${stock_location.id}/fulfillment-sets?fields=*fulfillment_sets`, { name: "Delivery", type: "shipping" })
      ).stock_location.fulfillment_sets[0]
      const zone = (
        await post(`/admin/fulfillment-sets/${set.id}/service-zones?fields=*service_zones`, {
          name: "Kuwait",
          geo_zones: [{ type: "country", country_code: "kw" }],
        })
      ).fulfillment_set.service_zones[0]
      await post(`/admin/stock-locations/${stock_location.id}/fulfillment-providers`, { add: ["manual_manual"] })
      const { shipping_profile } = await post("/admin/shipping-profiles", { name: "Goods", type: "goods" })
      const { shipping_option } = await post("/admin/shipping-options", {
        name: "توصيل عادي",
        service_zone_id: zone.id,
        shipping_profile_id: shipping_profile.id,
        provider_id: "manual_manual",
        price_type: "flat",
        type: { label: "Standard", description: "Standard", code: "standard" },
        // The live store has a price for the currency and one for the region.
        prices: [{ currency_code: "kwd", amount: 1.5 }, { region_id: region.id, amount: 1.5 }],
      })
      optionId = shipping_option.id
      const { product } = await post("/admin/products", {
        title: "Router",
        status: "published",
        shipping_profile_id: shipping_profile.id,
        sales_channels: [{ id: sales_channel.id }],
        options: [{ title: "Default", values: ["Default"] }],
        variants: [{ title: "Default", manage_inventory: false, options: { Default: "Default" }, prices: [{ amount: 20, currency_code: "kwd" }] }],
      })
      const { data } = await api.post(
        "/store/carts",
        { region_id: region.id, email: "b@laly.test", items: [{ variant_id: product.variants[0].id, quantity: 1 }] },
        store
      )
      cartId = data.cart.id
    })

    it("shows the single country price until fees are saved", async () => {
      const { data } = await api.get("/admin/delivery-rates", admin)
      expect(data.options).toEqual([
        { id: optionId, name: "توصيل عادي", fees: Object.fromEntries(data.governorates.map((g: string) => [g, 1.5])), free_over: null },
      ])
      await moveTo("الجهراء")
      expect(await offered()).toBe(1.5)
    })

    it("charges each governorate its own fee and follows an address change", async () => {
      const { data } = await save({ options: [{ id: optionId, fees: fees(), free_over: null }] })
      expect(data.options[0]).toMatchObject({ fees: fees(), free_over: null })

      await moveTo("الأحمدي")
      expect(await offered()).toBe(3.25)
      expect((await choose()).data.cart.shipping_total).toBe(3.25)

      // Higher and lower than the old region price, which must be gone.
      expect((await moveTo("العاصمة")).data.cart.shipping_total).toBe(2)
      expect((await moveTo("حولي")).data.cart.shipping_total).toBe(0)
    })

    it("tells customers the fees before the checkout", async () => {
      await save({ options: [{ id: optionId, fees: fees(), free_over: 40 }] })
      const { data } = await api.get("/store/delivery-rates", store)
      expect(data.options).toEqual([{ name: "توصيل عادي", fees: fees(), free_over: 40 }])
      expect(data.governorates).toHaveLength(6)
    })

    it("refuses delivery where there is no fee, and to an unknown governorate", async () => {
      await save({ options: [{ id: optionId, fees: fees(), free_over: 5 }] })
      for (const province of ["الجهراء", "Nowhere", undefined]) {
        await moveTo(province)
        expect(await offered()).toBeNull()
        await expect(choose()).rejects.toThrow(/^400/)
      }
      // A method already chosen is dropped when the address moves out of reach.
      await moveTo("العاصمة")
      await choose()
      expect((await moveTo("الجهراء")).data.cart.shipping_methods).toHaveLength(0)
    })

    it("is free from the chosen cart total on", async () => {
      await save({ options: [{ id: optionId, fees: fees(), free_over: 40 }] })
      await moveTo("الفروانية")
      expect(await offered()).toBe(2.5)
      await choose()
      const { data } = await api.get(`/store/carts/${cartId}`, store)
      await api.post(`/store/carts/${cartId}/line-items/${data.cart.items[0].id}`, { quantity: 2 }, store)
      expect((await api.get(`/store/carts/${cartId}`, store)).data.cart.shipping_total).toBe(0)
      // Saving again replaces the offer.
      expect((await save({ options: [{ id: optionId, fees: fees(), free_over: null }] })).data.options[0].free_over).toBeNull()
      expect(await offered()).toBe(2.5)
    })

    it("rejects bad input", async () => {
      const all = (v: number | null) => Object.fromEntries(Object.keys(fees()).map((g) => [g, v]))
      for (const option of [
        { id: optionId, fees: fees({ "حولي": -1 }), free_over: null },
        { id: optionId, fees: { "حولي": 1 }, free_over: null },
        { id: optionId, fees: fees(), free_over: 0 },
        { id: optionId, fees: all(null), free_over: null },
        { id: "so_other", fees: fees(), free_over: null },
      ]) {
        await expect(save({ options: [option] })).rejects.toThrow(/^400/)
      }
      await expect(api.get("/admin/delivery-rates")).rejects.toThrow(/^401/)
    })
  },
})
