"use client"

import { useActionState } from "react"

import { useT } from "@i18n/client"
import { requestPasswordReset } from "@lib/data/customer"
import ErrorMessage from "@modules/checkout/components/error-message"
import { SubmitButton } from "@modules/checkout/components/submit-button"
import Input from "@modules/common/components/input"
import LocalizedClientLink from "@modules/common/components/localized-client-link"

export default function ForgotPassword({ onBack }: { onBack: () => void }) {
  const t = useT()
  const [result, action] = useActionState(requestPasswordReset, null)

  return (
    <div className="max-w-sm w-full flex flex-col items-center bg-white border border-laly-line rounded-card shadow-laly p-6 small:p-8 animate-rise" data-testid="forgot-password">
      <h1 className="text-2xl font-bold text-laly-ink mb-2">{t("account.forgot_title")}</h1>
      {result?.state === "done" ? (
        <p role="status" className="text-center text-base-regular text-laly-mut">
          {t("account.forgot_sent")}{" "}
          <LocalizedClientLink href="/contact" className="font-semibold text-laly-teal underline">
            {t("account.contact_us")}
          </LocalizedClientLink>
        </p>
      ) : (
        <>
          <p className="text-center text-base-regular text-laly-mut mb-6">{t("account.forgot_intro")}</p>
          <form className="w-full" action={action}>
            <Input
              label={t("account.email")}
              name="email"
              type="email"
              dir="ltr"
              autoComplete="email"
              required
              data-testid="forgot-email-input"
            />
            <ErrorMessage error={result?.state === "error" ? t("account.password_failed") : null} />
            <SubmitButton className="w-full mt-6">{t("account.forgot_submit")}</SubmitButton>
          </form>
        </>
      )}
      <button
        type="button"
        onClick={onBack}
        className="mt-6 py-1 text-small-regular font-semibold text-laly-teal hover:text-laly-teal-d"
      >
        {t("account.back_to_sign_in")}
      </button>
    </div>
  )
}
