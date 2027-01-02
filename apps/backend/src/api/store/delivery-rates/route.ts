import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { getDeliveryRates, GOVERNORATES } from "../../../workflows/delivery/rates"

// Delivery fees per governorate, so customers see them before the checkout.
// null: no delivery there. 0: free.
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const options = await getDeliveryRates(req.scope)
  res.setHeader("Cache-Control", "public, max-age=60")
  res.json({
    governorates: GOVERNORATES,
    options: options.map(({ name, fees, free_over }) => ({ name, fees, free_over })),
  })
}
