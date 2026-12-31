import { Metadata } from "next"

import { getT } from "@i18n/server"
import ResetPassword from "@modules/account/components/reset-password"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT()
  return {
    title: t("account.reset_title"),
    robots: { index: false, follow: false },
    // The address holds a one-time token: never hand it to another site.
    referrer: "no-referrer",
  }
}

export default async function ResetPasswordPage(props: {
  searchParams: Promise<{ token?: string | string[] }>
}) {
  const { token } = await props.searchParams
  return (
    <div className="w-full flex justify-center px-4 py-12">
      <ResetPassword token={typeof token === "string" ? token : ""} />
    </div>
  )
}
