import { KUWAIT_GOVERNORATES } from "@modules/checkout/components/governorate-select"

const KEY = "laly_governorate"
const known = (value: string | null | undefined): value is string =>
  !!value && (KUWAIT_GOVERNORATES as readonly string[]).includes(value)

/** The governorate this browser last asked a delivery fee for. */
export const savedGovernorate = () => {
  try {
    const value = localStorage.getItem(KEY)
    return known(value) ? value : ""
  } catch {
    return ""
  }
}

export const saveGovernorate = (value: string) => {
  try {
    if (known(value)) localStorage.setItem(KEY, value)
  } catch {
    // Private browsing: the choice just isn't remembered.
  }
}
