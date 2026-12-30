import { randomBytes } from "node:crypto"

import { MedusaError } from "@medusajs/framework/utils"
import { createStep, createWorkflow, StepResponse, WorkflowResponse } from "@medusajs/framework/workflows-sdk"

import { INTEGRATIONS_MODULE } from "../../modules/integrations"
import IntegrationsModuleService from "../../modules/integrations/service"
import { resolveIntegration } from "../../modules/integrations/store"
import { KLICKPAY_STAGING_URL } from "../../modules/payment-klickpay/client"
import { klickPayClient, klickPaySettings } from "../../modules/payment-klickpay/service"

// KlickPay's dashboard has no webhook page: the URL and its signing secret are
// set through the API. The secret is made here and saved with the other keys,
// so nobody has to handle it. Also proves the saved token or keys work.
const configureKlickPayWebhookStep = createStep(
  "configure-klick-pay-webhook",
  async (_: void, { container }) => {
    const service = container.resolve<IntegrationsModuleService>(INTEGRATIONS_MODULE)
    const { values } = resolveIntegration("klickpay", await service.findRow("klickpay"))
    const settings = klickPaySettings(values)
    const url = `${(process.env.MEDUSA_BACKEND_URL ?? "http://localhost:9000").replace(/\/$/, "")}/hooks/payment/klickpay_knet`
    const secret = settings.webhookSecret || randomBytes(32).toString("hex")

    const res = await klickPayClient(settings).configureWebhook(url, secret)
    if (!res.success) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `KlickPay could not save the webhook: ${res.code ?? ""} ${res.message ?? ""}`.trim()
      )
    }
    // The docs say to keep the secret KlickPay returns, when it returns one.
    const returned = res.data?.secret_key
    const webhook_secret = typeof returned === "string" && /^[\x21-\x7e]{8,}$/.test(returned) && !returned.includes("***") ? returned : secret
    await service.saveIntegration("klickpay", { values: { webhook_secret } })
    return new StepResponse({ url, staging: (settings.baseUrl || KLICKPAY_STAGING_URL).includes("staging") })
  }
)

export const configureKlickPayWebhookWorkflow = createWorkflow("configure-klick-pay-webhook", () => {
  return new WorkflowResponse(configureKlickPayWebhookStep())
})
