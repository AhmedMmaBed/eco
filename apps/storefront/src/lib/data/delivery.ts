"use server"

import { sdk } from "@lib/config"

/** null: no delivery there. 0: free. */
export type DeliveryOption = {
  name: string
  fees: Record<string, number | null>
  free_over: number | null
}

// The same for every visitor; edited in the admin, so at most a minute old.
export const getDeliveryOptions = async (): Promise<DeliveryOption[]> =>
  sdk.client
    .fetch<{ options: DeliveryOption[] }>("/store/delivery-rates", {
      method: "GET",
      next: { revalidate: 60, tags: ["delivery-rates"] },
      cache: "force-cache",
    })
    .then(({ options }) => options)
    .catch(() => [])
