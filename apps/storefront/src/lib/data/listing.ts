import "server-only"

import type { SearchFilters } from "@medusajs/instantsearch-adapter"
import { unstable_cache } from "next/cache"

import type { ProductHit } from "@modules/store/components/store-hits"
import { makeSearchClient, PRODUCT_INDEX_NAME, SEARCH_PRICE_CURRENCIES } from "@lib/search-client"

export const LISTING_PAGE_SIZE = 12

const FIELDS = [
  "objectID",
  "title",
  "title_en",
  "handle",
  "thumbnail",
  "brand",
  "price_on_request",
  ...SEARCH_PRICE_CURRENCIES.flatMap((c) => [`min_price_${c}`, `max_price_${c}`, `original_price_${c}`, `on_sale_${c}`]),
]

const search = unstable_cache(
  async (filters?: SearchFilters) => {
    const { results } = await makeSearchClient(filters).search([
      { indexName: PRODUCT_INDEX_NAME, params: { query: "", hitsPerPage: LISTING_PAGE_SIZE, page: 0 } },
    ])
    const hits = (results[0] as unknown as { hits: Record<string, unknown>[] }).hits
    return hits.map((hit) => Object.fromEntries(FIELDS.filter((f) => hit[f] !== undefined).map((f) => [f, hit[f]])))
  },
  ["listing-first-page"],
  { revalidate: 60 }
)

/**
 * The first page of a listing, for the page's HTML: search engines and AI
 * assistants that don't run scripts see the products, and shoppers see them
 * before the search loads. Left out when the address already holds filters.
 */
export async function firstHits(
  searchParams: Record<string, unknown>,
  filters?: SearchFilters
): Promise<ProductHit[]> {
  if (Object.keys(searchParams).some((key) => key.startsWith(PRODUCT_INDEX_NAME))) return []
  return (search(filters) as Promise<unknown> as Promise<ProductHit[]>).catch(() => [])
}
