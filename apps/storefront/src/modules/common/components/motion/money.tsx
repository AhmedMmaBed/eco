"use client"

import NumberFlow from "@number-flow/react"

import { useLocale } from "@i18n/client"
import { intlLocale } from "@i18n/config"
import { convertToLocale } from "@lib/util/money"

/**
 * An amount whose digits roll when it changes (cart totals, add-ons). The
 * text around the digits comes from convertToLocale, so it always reads the
 * same as every other price in the store.
 */
export default function Money({ amount, currencyCode }: { amount: number; currencyCode: string }) {
  const text = convertToLocale({
    amount,
    currency_code: currencyCode,
    locale: intlLocale(useLocale()),
  })
  const digits = text.match(/\d[\d.,]*/)?.[0]
  if (!digits) {
    return <>{text}</>
  }
  const start = text.indexOf(digits)
  const decimals = digits.split(".")[1]?.length ?? 0

  return (
    <span className="whitespace-nowrap tabular-nums">
      {text.slice(0, start)}
      <NumberFlow
        value={amount}
        locales="en-US"
        format={{ minimumFractionDigits: decimals, maximumFractionDigits: decimals }}
        willChange
      />
      {text.slice(start + digits.length)}
    </span>
  )
}
