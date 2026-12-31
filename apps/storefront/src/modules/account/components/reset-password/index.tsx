"use client"

import { useActionState } from "react"

import { useT } from "@i18n/client"
import { setNewPassword } from "@lib/data/customer"
import ErrorMessage from "@modules/checkout/components/error-message"
import { SubmitButton } from "@modules/checkout/components/submit-button"
import Input from "@modules/common/components/input"
import LocalizedClientLink from "@modules/common/components/localized-client-link"

export default function ResetPassword({ token }: { token: string }) {
  const t = useT()
  const [result, action] = useActionState(setNewPassword, null)
  const done = result?.state === "done"

  return (
    <div className="max-w-sm w-full flex flex-col items-center bg-white border border-laly-line rounded-card shadow-laly p-6 small:p-8 animate-rise" data-testid="reset-password">
      <h1 className="text-2xl font-bold text-laly-ink mb-6">{t("account.reset_title")}</h1>
      {done || !token ? (
        <>
          <p role="status" className="text-center text-base-regular text-laly-mut mb-6">
            {t(done ? "account.reset_done" : "account.password_link")}
          </p>
          <LocalizedClientLink
            href="/account"
            className="flex h-11 w-full items-center justify-center rounded-btn bg-laly-teal font-bold text-white hover:bg-laly-teal-d"
          >
            {t("account.go_to_sign_in")}
          </LocalizedClientLink>
        </>
      ) : (
        <form className="w-full" action={action}>
          <input type="hidden" name="token" value={token} />
          <div className="flex flex-col gap-y-2">
            <Input
              label={t("account.new_password")}
              name="password"
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              data-testid="new-password-input"
            />
            <Input
              label={t("account.confirm_password")}
              name="confirm_password"
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              data-testid="confirm-password-input"
            />
          </div>
          <p className="mt-2 text-xs text-laly-mut">{t("account.password_short")}</p>
          <ErrorMessage error={result?.state === "error" ? t(`account.password_${result.code}`) : null} />
          <SubmitButton className="w-full mt-6">{t("account.reset_submit")}</SubmitButton>
        </form>
      )}
    </div>
  )
}
