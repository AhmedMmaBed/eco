import { localePath } from "@i18n/config"
import { getLocale, getT } from "@i18n/server"
import type { SiteSettings } from "@lib/data/content"
import { storeName } from "@lib/theme/store"
import { getBaseURL } from "@lib/util/env"
import { contactNumbers, localize } from "@lib/util/localize"
import JsonLd from "@modules/common/components/json-ld"

/** Who runs the store and how to reach it, from the admin's contact details. */
export default async function StoreJsonLd({ settings, countryCode }: { settings: SiteSettings; countryCode: string }) {
  const [t, locale] = await Promise.all([getT(), getLocale()])
  const base = getBaseURL().replace(/\/$/, "")
  const url = `${base}${localePath(countryCode, locale)}`
  const phones = contactNumbers(settings).map((n) => (n.tel ?? "").replace("tel:", "")).filter(Boolean)
  const address = localize(settings, "address", locale)
  const store = {
    "@type": "ElectronicsStore",
    "@id": `${base}/#store`,
    name: storeName(locale),
    url,
    description: t("layout.store_description"),
    logo: `${base}/icon-512.png`,
    image: `${base}/icon-512.png`,
    currenciesAccepted: "KWD",
    areaServed: { "@type": "Country", name: "Kuwait" },
    ...(phones.length ? { telephone: phones[0] } : {}),
    ...(phones.length
      ? {
          contactPoint: phones.map((telephone) => ({
            "@type": "ContactPoint",
            contactType: "customer service",
            telephone,
            availableLanguage: ["ar", "en"],
          })),
        }
      : {}),
    ...(settings.email ? { email: settings.email } : {}),
    ...(address
      ? { address: { "@type": "PostalAddress", streetAddress: address, addressCountry: "KW" } }
      : {}),
  }
  const website = {
    "@type": "WebSite",
    "@id": `${base}/#website`,
    name: storeName(locale),
    url,
    inLanguage: locale,
    publisher: { "@id": `${base}/#store` },
  }
  return <JsonLd data={{ "@graph": [store, website] }} />
}
