import { z } from "@medusajs/framework/zod"

import { GOVERNORATES } from "../../../workflows/delivery/rates"

const kwd = z.number().min(0).max(10000).multipleOf(0.001)

export const SaveDeliveryRates = z
  .object({
    options: z
      .array(
        z
          .object({
            id: z.string().min(1),
            // Every governorate must be sent: null means "no delivery there".
            fees: z.object(
              Object.fromEntries(GOVERNORATES.map((g) => [g, kwd.nullable()])) as Record<
                (typeof GOVERNORATES)[number],
                z.ZodNullable<typeof kwd>
              >
            ).strict(),
            free_over: kwd.positive().nullable(),
          })
          .strict()
      )
      .min(1)
      .max(20),
  })
  .strict()

export type SaveDeliveryRatesType = z.infer<typeof SaveDeliveryRates>
