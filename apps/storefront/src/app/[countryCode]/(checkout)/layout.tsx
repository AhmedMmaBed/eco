import LocalizedClientLink from "@modules/common/components/localized-client-link"
import ChevronDown from "@modules/common/icons/chevron-down"
import Logo from "@theme/components/logo"
import Icon from "@modules/laly/components/icon"
import { getStoreContent } from "@lib/data/content"
import { phoneNumbers, telLink, whatsappLink } from "@lib/util/localize"
import { getT } from "@i18n/server"

export default async function CheckoutLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const [t, { settings }] = await Promise.all([getT(), getStoreContent()])
  const [phone] = phoneNumbers(settings.phone)
  const chat = whatsappLink(settings.whatsapp)
  const help = "h-10 min-w-10 px-2.5 small:px-3.5 inline-flex items-center justify-center gap-1.5 rounded-full text-sm font-bold"
  return (
    <div className="w-full bg-white relative small:min-h-screen">
      <div className="h-16 bg-white border-b border-laly-line">
        <nav className="flex h-full items-center content-container justify-between">
          <LocalizedClientLink
            href="/cart"
            className="text-sm font-bold text-laly-mut hover:text-laly-teal flex items-center gap-x-2 flex-1 basis-0"
            data-testid="back-to-cart-link"
          >
            <ChevronDown className="ltr:rotate-90 rtl:-rotate-90" size={16} />
            <span className="hidden small:block">{t("layout.back_to_cart")}</span>
            <span className="block small:hidden">{t("layout.back")}</span>
          </LocalizedClientLink>
          <Logo withTagline={false} />
          <div className="flex-1 basis-0 flex justify-end gap-2" data-testid="checkout-help">
            {phone && (
              <a href={telLink(phone)} aria-label={t("layout.checkout_help_call")} className={`${help} bg-laly-teal-soft text-laly-teal`}>
                <Icon name="call" size={18} />
                <bdi className="hidden small:inline" dir="ltr">{phone}</bdi>
              </a>
            )}
            {chat && (
              <a href={chat} target="_blank" rel="noopener noreferrer" aria-label={t("layout.checkout_help_whatsapp")} className={`${help} bg-[#25D366] text-laly-ink`}>
                <Icon name="chat" size={18} />
                <span className="hidden small:inline">{t("layout.whatsapp")}</span>
              </a>
            )}
          </div>
        </nav>
      </div>
      <div className="relative" data-testid="checkout-container">
        {children}
      </div>
    </div>
  )
}
