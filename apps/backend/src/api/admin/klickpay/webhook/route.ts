import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { configureKlickPayWebhookWorkflow } from "../../../../workflows/integrations/klickpay-webhook"

// Registers the store's payment webhook with KlickPay using the saved keys.
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const { result } = await configureKlickPayWebhookWorkflow(req.scope).run()
  res.json(result)
}
