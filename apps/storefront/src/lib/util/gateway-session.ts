import { HttpTypes } from "@medusajs/types"

/**
 * What the hosted-checkout gateways (KlickPay, Taly, Deema) need when a
 * payment session is created: where to send the customer back, and who is
 * paying (both KlickPay and Taly require an email and a phone number).
 * The backend only accepts return URLs on the storefront's own origin.
 */
export const gatewaySessionData = (
  cart: HttpTypes.StoreCart,
  countryCode: string,
  origin: string
) => {
  const address = cart.shipping_address ?? cart.billing_address
  const name = [address?.first_name, address?.last_name]
    .filter(Boolean)
    .join(" ")
  const params = new URLSearchParams({ cart_id: cart.id, country_code: countryCode })
  return {
    return_url: `${origin}/api/payment-redirect?${params}`,
    customer: {
      name: name || cart.email || "",
      email: cart.email ?? "",
      phone: cart.shipping_address?.phone || cart.billing_address?.phone || "",
    },
    locale: "ar",
  }
}

const LINK_MAX_AGE_MS = 10 * 60 * 1000

/**
 * The payment link made when the customer chose the method, if it is still
 * good to use: same total, same return address, recent. Reusing it keeps one
 * link per attempt in the gateway's dashboard.
 */
export const openGatewayLink = (
  cart: HttpTypes.StoreCart,
  providerId: string,
  returnUrl: string,
  now = Date.now()
) => {
  const session = cart.payment_collection?.payment_sessions?.find(
    (s) => s.provider_id === providerId && s.status === "pending"
  ) as (HttpTypes.StorePaymentSession & { created_at?: string }) | undefined
  const url = session?.data?.redirect_url
  const age = now - new Date(session?.created_at ?? 0).getTime()
  if (
    !session ||
    typeof url !== "string" ||
    !url.startsWith("https://") ||
    session.data?.return_url !== returnUrl ||
    session.data?.amount !== Math.round((cart.total ?? 0) * 1000) / 1000 ||
    !(age < LINK_MAX_AGE_MS)
  ) {
    return null
  }
  return { sessionId: session.id, url }
}
