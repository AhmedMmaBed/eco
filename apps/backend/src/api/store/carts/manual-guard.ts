import { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

// The system "manual" provider authorizes without taking money. The storefront
// hides it, but the store API is public, so it is refused here too. An empty
// ALLOW_MANUAL_PAYMENT means: refused in production, allowed elsewhere.
const manualAllowed = () => {
  const setting = process.env.ALLOW_MANUAL_PAYMENT
  return setting ? setting === "true" : process.env.NODE_ENV !== "production"
}

const isManual = (providerId?: string) => !!providerId?.startsWith("pp_system")

const refused = () => new MedusaError(MedusaError.Types.NOT_ALLOWED, "This payment method is not available")

/** POST /store/payment-collections/:id/payment-sessions */
export async function guardManualSession(
  req: MedusaRequest<{ provider_id?: string }>,
  _res: MedusaResponse,
  next: MedusaNextFunction
) {
  return next(isManual(req.body?.provider_id) && !manualAllowed() ? refused() : undefined)
}

/** POST /store/carts/:id/complete: also stops sessions opened before the guard. */
export async function guardManualComplete(req: MedusaRequest, _res: MedusaResponse, next: MedusaNextFunction) {
  if (manualAllowed()) return next()
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "cart",
    fields: ["id", "payment_collection.payment_sessions.provider_id"],
    filters: { id: req.params.id },
  })
  const cart = data[0] as
    | { payment_collection?: { payment_sessions?: { provider_id: string }[] } | null }
    | undefined
  const sessions = cart?.payment_collection?.payment_sessions ?? []
  return next(sessions.some((s) => isManual(s.provider_id)) ? refused() : undefined)
}
