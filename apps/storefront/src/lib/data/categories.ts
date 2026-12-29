import { sdk } from "@lib/config"
import { HttpTypes } from "@medusajs/types"
import { getCacheOptions } from "./cookies"

// Navigation only needs to know which products a category holds. The store API
// drops "products.id", but "+products.title" returns the title and the id.
// Whole products ("*products") made this answer 2.7 MB, over the 2 MB Next.js
// can cache, so every page view fetched it again.
const LIST_FIELDS = "+products.title"

export const listCategories = async (query?: Record<string, unknown>) => {
  const next = {
    ...(await getCacheOptions("categories")),
    // Visitors without a cache-id cookie get untagged entries, which
    // nothing ever revalidates; prices and catalog edits must show up.
    revalidate: 60,
  }

  const limit = query?.limit || 100

  return sdk.client
    .fetch<{ product_categories: HttpTypes.StoreProductCategory[] }>(
      "/store/product-categories",
      {
        query: {
          fields: LIST_FIELDS,
          limit,
          ...query,
        },
        next,
        cache: "force-cache",
      }
    )
    .then(({ product_categories }) => product_categories)
}

export const getCategoryByHandle = async (categoryHandle: string[]) => {
  const handle = `${categoryHandle.join("/")}`

  const next = {
    ...(await getCacheOptions("categories")),
    // Visitors without a cache-id cookie get untagged entries, which
    // nothing ever revalidates; prices and catalog edits must show up.
    revalidate: 60,
  }

  return sdk.client
    .fetch<HttpTypes.StoreProductCategoryListResponse>(
      `/store/product-categories`,
      {
        query: {
          fields:
            "*category_children, *category_children.category_children",
          handle,
        },
        next,
        cache: "force-cache",
      }
    )
    .then(({ product_categories }) => product_categories[0])
}
