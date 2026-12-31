"use client"

import { useLocale, useT } from "@i18n/client"
import { intlLocale } from "@i18n/config"
import type { AddonGroup } from "@lib/util/catalog"
import { localize } from "@lib/util/localize"
import { convertToLocale } from "@lib/util/money"
import { useState } from "react"

const toNumber = (v: number | string) => Number(v) || 0

/** Selected option ids per group id. */
export type AddonSelection = Record<string, string[]>

export const selectedOptionIds = (selection: AddonSelection) =>
  Object.values(selection).flat()

export const addonsTotal = (
  groups: AddonGroup[],
  selection: AddonSelection
) => {
  const ids = new Set(selectedOptionIds(selection))
  const fils = groups
    .flatMap((g) => g.options ?? [])
    .filter((o) => ids.has(o.id))
    .reduce((sum, o) => sum + Math.round(toNumber(o.price) * 1000), 0)
  return fils / 1000
}

export const missingRequired = (
  groups: AddonGroup[],
  selection: AddonSelection
) => groups.filter((g) => g.is_required && !selection[g.id]?.length)

/**
 * Services and parts sold with the product (SIM, installation, memory card,
 * RAM...), one card per group. The switch adds the group with its first
 * option; the pills pick another. Prices here are for display; the server
 * re-prices.
 */
export default function AddonSelector({
  groups,
  selection,
  onChange,
  currencyCode,
  disabled,
}: {
  groups: AddonGroup[]
  selection: AddonSelection
  onChange: (next: AddonSelection) => void
  currencyCode: string
  disabled?: boolean
}) {
  const t = useT()

  if (!groups.length) {
    return null
  }

  return (
    <section className="flex flex-col gap-3" data-testid="addon-selector">
      <h2 className="text-base font-extrabold">{t("product.addons_title")}</h2>
      {groups.map((group) => (
        <AddonCard
          key={group.id}
          group={group}
          current={selection[group.id] ?? []}
          onSelect={(ids) => onChange({ ...selection, [group.id]: ids })}
          currencyCode={currencyCode}
          disabled={disabled}
        />
      ))}
    </section>
  )
}

function AddonCard({
  group,
  current,
  onSelect,
  currencyCode,
  disabled,
}: {
  group: AddonGroup
  current: string[]
  onSelect: (ids: string[]) => void
  currencyCode: string
  disabled?: boolean
}) {
  const t = useT()
  const locale = useLocale()
  const [showDetails, setShowDetails] = useState(false)

  const options = group.options ?? []
  const on = current.length > 0
  const single = group.selection === "single"
  const name = localize(group, "name", locale)
  const details = localize(group, "description", locale)
  const detailsId = `addon-details-${group.id}`

  // Off: the price of the option the switch would add.
  const shown = on ? options.filter((o) => current.includes(o.id)) : options.slice(0, 1)
  const amount =
    shown.reduce((sum, o) => sum + Math.round(toNumber(o.price) * 1000), 0) / 1000
  const price =
    amount > 0
      ? `+ ${convertToLocale({
          amount,
          currency_code: currencyCode,
          locale: intlLocale(locale),
        })}`
      : t("product.addon_free")

  const pick = (id: string) => {
    if (single) {
      return onSelect([id])
    }
    onSelect(
      current.includes(id) ? current.filter((x) => x !== id) : [...current, id]
    )
  }

  return (
    <div
      className={`rounded-btn border-[1.6px] p-3 transition-colors ${
        on ? "border-laly-teal bg-laly-teal-faint" : "border-laly-line"
      }`}
      data-testid="addon-card"
    >
      <div className="flex items-center gap-3">
        {group.image_url && (
          // Any https image the admin sets, so not limited to next/image hosts.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={group.image_url}
            alt=""
            loading="lazy"
            className="h-14 w-14 shrink-0 rounded-btn bg-white object-contain"
          />
        )}
        <div className="min-w-0 flex-1">
          <p className="text-sm font-extrabold" dir="auto">
            {name}
            {group.is_required && <span className="text-laly-red"> *</span>}
          </p>
          <p className="mt-1 text-sm font-bold text-laly-teal tabular-nums">
            {price}
          </p>
        </div>
        {details && (
          <button
            type="button"
            onClick={() => setShowDetails((v) => !v)}
            aria-expanded={showDetails}
            aria-controls={detailsId}
            aria-label={t("product.addon_details", { name })}
            className="flex h-11 w-8 shrink-0 items-center justify-center text-laly-mut hover:text-laly-teal"
          >
            <span
              aria-hidden
              className="flex h-5 w-5 items-center justify-center rounded-full border-[1.6px] border-current text-xs font-bold"
            >
              i
            </span>
          </button>
        )}
        {!group.is_required && (
          <button
            type="button"
            role="switch"
            aria-checked={on}
            aria-label={t("product.addon_toggle", { name })}
            disabled={disabled}
            onClick={() => onSelect(on || !options[0] ? [] : [options[0].id])}
            className="flex h-11 w-12 shrink-0 items-center"
            data-testid="addon-switch"
          >
            <span
              className={`flex h-7 w-12 items-center rounded-full p-0.5 transition-colors duration-300 ${
                on ? "bg-laly-teal" : "bg-laly-faint"
              }`}
            >
              <span
                className={`h-6 w-6 rounded-full bg-white shadow transition-transform duration-300 ease-laly-spring ${
                  on ? "translate-x-5 rtl:-translate-x-5" : ""
                }`}
              />
            </span>
          </button>
        )}
      </div>
      {details && showDetails && (
        <p id={detailsId} className="animate-rise mt-2 text-xs leading-6 text-laly-mut" dir="auto">
          {details}
        </p>
      )}
      {(options.length > 1 || group.is_required) && (
        <div
          role="group"
          aria-label={name}
          className="mt-3 flex flex-wrap gap-2 border-t border-laly-line pt-3"
        >
          {options.map((option) => {
            const checked = current.includes(option.id)
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={checked}
                disabled={disabled}
                onClick={() => pick(option.id)}
                className={`min-h-[40px] flex-1 whitespace-nowrap rounded-full border-[1.6px] px-4 text-sm font-bold transition duration-200 ease-laly active:scale-[.97] ${
                  checked
                    ? "border-laly-teal bg-laly-teal text-white"
                    : "border-laly-line bg-white hover:border-laly-teal"
                }`}
                data-testid="addon-option"
              >
                <span dir="auto">{localize(option, "name", locale)}</span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
