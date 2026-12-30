import type { IconName } from "@modules/laly/components/icon"

// Static presentation data. Contact details, trust badges, and hero slides
// are managed from the admin (Store content) and fetched via getStoreContent.

export const CATEGORY_ICONS: Record<string, IconName> = {
  cctv: "cctv",
  "security-cameras": "cctv",
  "access-control-intercom": "user",
  computers: "laptop",
  "security-software": "shield",
  networking: "router",
  "smart-home": "smarthome",
  storage: "storage",
  laptops: "laptop",
  accessories: "headphones",
  monitors: "projector",
}

// Names shown in the footer for each payment provider that is switched on.
const PAYMENT_BADGES: Record<string, string[]> = {
  pp_klickpay_knet: ["KNET"],
  pp_klickpay_card: ["Visa", "Mastercard"],
  pp_klickpay_apple_pay: ["Apple Pay"],
  pp_klickpay_google_pay: ["Google Pay"],
  pp_klickpay_samsung_pay: ["Samsung Pay"],
  pp_taly_taly: ["Taly"],
  pp_deema_deema: ["Deema"],
}

export const paymentBadges = (providerIds: string[]) =>
  Object.entries(PAYMENT_BADGES)
    .filter(([id]) => providerIds.includes(id))
    .flatMap(([, names]) => names)
