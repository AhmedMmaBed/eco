"use client"

import { useEffect, useState } from "react"

import { useLocale, useT } from "@i18n/client"
import { intlLocale } from "@i18n/config"
import type { DeliveryOption } from "@lib/data/delivery"
import { convertToLocale } from "@lib/util/money"
import { savedGovernorate, saveGovernorate } from "@lib/util/saved-governorate"
import GovernorateSelect from "@modules/checkout/components/governorate-select"
import Icon from "@modules/laly/components/icon"

/**
 * What delivery costs, before the checkout: the lowest fee until a
 * governorate is picked, then each delivery option's fee there.
 */
export default function DeliveryEstimate({
  options,
  currencyCode,
  itemTotal,
  governorate = "",
}: {
  options: DeliveryOption[]
  currencyCode: string
  /** The cart's items total; a product page leaves it out. */
  itemTotal?: number
  /** From the cart's address; otherwise the one this browser picked before. */
  governorate?: string | null
}) {
  const t = useT()
  const locale = intlLocale(useLocale())
  const [area, setArea] = useState(governorate ?? "")

  useEffect(() => {
    setArea(governorate || savedGovernorate())
  }, [governorate])

  const all = options.flatMap((o) => Object.values(o.fees)).filter((f): f is number => f !== null)
  if (!all.length) return null

  const money = (amount: number) =>
    amount === 0 ? t("product.delivery_free") : convertToLocale({ amount, currency_code: currencyCode, locale })
  const here = options.flatMap((o) => {
    const fee = o.fees[area] ?? null
    if (fee === null) return []
    const reached = o.free_over !== null && itemTotal !== undefined && itemTotal >= o.free_over
    return [{ name: o.name, fee: reached ? 0 : fee, freeOver: fee > 0 && !reached ? o.free_over : null }]
  })
  const min = Math.min(...all)

  return (
    <div className="rounded-btn border border-laly-line bg-white p-4 flex flex-col gap-3" data-testid="delivery-estimate">
      <div className="flex items-center gap-2 text-sm">
        <Icon name="truck" size={18} className="text-laly-teal shrink-0" />
        <span className="font-bold">{t("product.delivery_title")}</span>
        {!area && (
          <span className="ms-auto text-laly-mut" data-testid="delivery-from">
            {min === Math.max(...all)
              ? money(min)
              : min === 0
                ? t("product.delivery_free_some")
                : t("product.delivery_from", { amount: money(min) })}
          </span>
        )}
      </div>
      <GovernorateSelect
        value={area}
        placeholder={t("product.delivery_choose")}
        onChange={(e) => {
          setArea(e.target.value)
          saveGovernorate(e.target.value)
        }}
      />
      {area && (
        <ul className="flex flex-col gap-1.5 text-sm" aria-live="polite" data-testid="delivery-fees">
          {here.length ? (
            here.map((o) => (
              <li key={o.name} className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="text-laly-mut">{o.name}</span>
                <span className={`font-bold ${o.fee === 0 ? "text-laly-green" : ""}`}>{money(o.fee)}</span>
                {o.freeOver !== null && (
                  <span className="w-full text-xs text-laly-mut">
                    {t("product.delivery_free_over", { amount: money(o.freeOver) })}
                  </span>
                )}
              </li>
            ))
          ) : (
            <li className="font-bold text-laly-red">{t("product.delivery_none")}</li>
          )}
        </ul>
      )}
    </div>
  )
}
