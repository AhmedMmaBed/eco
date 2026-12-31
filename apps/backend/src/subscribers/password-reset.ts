import { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { hit } from "../api/utils/rate-limit"
import { sendPasswordReset } from "../workflows/whatsapp"

type PasswordReset = { entity_id: string; actor_type: string; token: string }

// "Forgot password" for customers: the link goes out on WhatsApp, because the
// store sends no email. The store page answers the same whether or not an
// account exists, so problems show up only in the log (without the address).
export default async function passwordReset({ event, container }: SubscriberArgs<PasswordReset>) {
  const { entity_id: email, actor_type, token } = event.data
  if (actor_type !== "customer") return
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  if (!hit(`password-reset-to:${email.toLowerCase()}`, 3, 60 * 60 * 1000)) {
    return logger.warn("Password reset: too many requests for one account, link not sent")
  }
  try {
    const sent = await sendPasswordReset(container, email, token)
    if (!sent) logger.warn("Password reset: link not sent (WhatsApp is off, or the account has no valid phone)")
  } catch (error) {
    logger.warn(`Password reset: WhatsApp failed: ${(error as Error).message}`)
  }
}

export const config: SubscriberConfig = { event: "auth.password_reset" }
