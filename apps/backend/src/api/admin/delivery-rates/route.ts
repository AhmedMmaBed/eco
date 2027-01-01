import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import {
  checkDeliveryRates,
  getDeliveryRates,
  GOVERNORATES,
  saveDeliveryRatesWorkflow,
} from "../../../workflows/delivery/rates"
import { SaveDeliveryRatesType } from "./validators"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.json({ governorates: GOVERNORATES, options: await getDeliveryRates(req.scope) })
}

export async function POST(req: MedusaRequest<SaveDeliveryRatesType>, res: MedusaResponse) {
  await checkDeliveryRates(req.scope, req.validatedBody)
  await saveDeliveryRatesWorkflow(req.scope).run({ input: req.validatedBody })
  res.json({ governorates: GOVERNORATES, options: await getDeliveryRates(req.scope) })
}
