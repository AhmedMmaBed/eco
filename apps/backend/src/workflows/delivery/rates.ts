import { IPricingModuleService, MedusaContainer, PricingRuleOperatorValues } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"

/** As stored in an address's `province` by the storefront's governorate picker. */
export const GOVERNORATES = [
  "العاصمة",
  "حولي",
  "الفروانية",
  "مبارك الكبير",
  "الأحمدي",
  "الجهراء",
] as const
export type Governorate = (typeof GOVERNORATES)[number]

const CURRENCY = "kwd"
// The cart is the pricing context, so its address can be matched by a price rule.
const PROVINCE = "shipping_address.province"
const ITEM_TOTAL = "item_total"

/** null: no delivery there. 0: free. */
export type Fees = Record<Governorate, number | null>
export type DeliveryRate = {
  id: string
  name: string
  fees: Fees
  /** Free from this cart total on, where the option is offered at all. */
  free_over: number | null
}

type Rule = { attribute: string; operator?: string; value: string }
type Price = { amount: number; currency_code: string; price_rules?: Rule[] }
type Option = {
  id: string
  name: string
  price_type: string
  rules?: { attribute: string; value: unknown }[]
  prices?: Price[]
}

const ruleOf = (p: Price, attribute: string) => p.price_rules?.find((r) => r.attribute === attribute)

const toRate = (o: Option): DeliveryRate => {
  const prices = (o.prices ?? []).filter((p) => p.currency_code === CURRENCY)
  const free = prices.find((p) => ruleOf(p, ITEM_TOTAL) && Number(p.amount) === 0)
  const plain = prices.filter((p) => !ruleOf(p, ITEM_TOTAL))
  // Before the first save an option has one price for the whole country.
  const everywhere = plain.find((p) => !ruleOf(p, PROVINCE))
  const fees = Object.fromEntries(
    GOVERNORATES.map((g) => {
      const price = plain.find((p) => ruleOf(p, PROVINCE)?.value === g) ?? everywhere
      return [g, price ? Number(price.amount) : null]
    })
  ) as Fees
  return { id: o.id, name: o.name, fees, free_over: free ? Number(ruleOf(free, ITEM_TOTAL)!.value) : null }
}

/** The flat-price delivery options customers can pick, with their fee per governorate. */
export async function getDeliveryRates(container: MedusaContainer): Promise<DeliveryRate[]> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "shipping_option",
    fields: ["id", "name", "price_type", "rules.attribute", "rules.value", "prices.*", "prices.price_rules.*"],
  })
  return (data as unknown as Option[])
    .filter((o) => o.price_type === "flat" && !o.rules?.some((r) => r.attribute === "is_return" && String(r.value) === "true"))
    .map(toRate)
    .sort((a, b) => a.name.localeCompare(b.name, "ar"))
}

export type SaveDeliveryRatesInput = { options: Omit<DeliveryRate, "name">[] }

/** Rejects ids that are not editable here, and a save that would stop all delivery. */
export async function checkDeliveryRates(container: MedusaContainer, { options }: SaveDeliveryRatesInput) {
  const current = await getDeliveryRates(container)
  const known = new Set(current.map((o) => o.id))
  if (options.some((o) => !known.has(o.id)) || new Set(options.map((o) => o.id)).size !== options.length) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Unknown delivery option")
  }
  const after = current.map((o) => options.find((x) => x.id === o.id) ?? o)
  if (!after.some((o) => Object.values(o.fees).some((f) => f !== null))) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "لازم منطقة واحدة على الأقل يكون لها سعر توصيل")
  }
}

type NewPrice = {
  currency_code: string
  amount: number
  rules: Record<string, string | { operator: PricingRuleOperatorValues; value: number }[]>
}

const pricesOf = ({ fees, free_over }: Pick<DeliveryRate, "fees" | "free_over">): NewPrice[] =>
  GOVERNORATES.flatMap((g) => {
    const fee = fees[g]
    if (fee === null) return []
    const price: NewPrice = { currency_code: CURRENCY, amount: fee, rules: { [PROVINCE]: g } }
    if (free_over === null || fee === 0) return [price]
    return [
      price,
      {
        currency_code: CURRENCY,
        amount: 0,
        rules: { [PROVINCE]: g, [ITEM_TOTAL]: [{ operator: "gte", value: free_over }] },
      },
    ]
  })

/** A stored price in the shape the pricing module takes, to put it back on failure. */
const restore = (p: Price): NewPrice => {
  const rules: NewPrice["rules"] = {}
  for (const { attribute, operator, value } of p.price_rules ?? []) {
    if (!operator || operator === "eq") {
      rules[attribute] = value
    } else {
      const list = (rules[attribute] ??= []) as { operator: PricingRuleOperatorValues; value: number }[]
      list.push({ operator: operator as PricingRuleOperatorValues, value: Number(value) })
    }
  }
  return { currency_code: p.currency_code, amount: Number(p.amount), rules }
}

const saveDeliveryRatesStep = createStep(
  "save-delivery-rates",
  async ({ options }: SaveDeliveryRatesInput, { container }) => {
    const query = container.resolve(ContainerRegistrationKeys.QUERY)
    const pricing = container.resolve(Modules.PRICING)
    const ids = options.map((o) => o.id)
    const [{ data: links }, { data: current }] = await Promise.all([
      query.graph({
        entity: "shipping_option_price_set",
        fields: ["shipping_option_id", "price_set_id"],
        filters: { shipping_option_id: ids },
      }),
      query.graph({
        entity: "shipping_option",
        fields: ["id", "prices.*", "prices.price_rules.*"],
        filters: { id: ids },
      }),
    ])
    const setOf = new Map(
      (links as { shipping_option_id: string; price_set_id: string }[]).map((l) => [l.shipping_option_id, l.price_set_id])
    )
    const previous = (current as unknown as Option[]).map((o) => ({
      price_set_id: setOf.get(o.id)!,
      prices: (o.prices ?? []).map(restore),
    }))
    if (previous.length !== ids.length || previous.some((p) => !p.price_set_id)) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Delivery option without prices")
    }
    try {
      for (const o of options) {
        await pricing.updatePriceSets(setOf.get(o.id)!, { prices: pricesOf(o) })
      }
    } catch (e) {
      await putBack(pricing, previous)
      throw e
    }
    return new StepResponse(ids, previous)
  },
  async (previous, { container }) => {
    if (previous) await putBack(container.resolve(Modules.PRICING), previous)
  }
)

async function putBack(pricing: IPricingModuleService, previous: { price_set_id: string; prices: NewPrice[] }[]) {
  for (const { price_set_id, prices } of previous) await pricing.updatePriceSets(price_set_id, { prices })
}

/**
 * Replaces each option's prices with one per governorate. There is no price
 * without a governorate, so an address elsewhere (or an area left empty) can't
 * be given the option, whatever the storefront sends.
 */
export const saveDeliveryRatesWorkflow = createWorkflow(
  "save-delivery-rates",
  (input: SaveDeliveryRatesInput) => new WorkflowResponse(saveDeliveryRatesStep(input))
)
