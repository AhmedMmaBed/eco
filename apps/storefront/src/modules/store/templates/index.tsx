"use client"

import type { SearchClient } from "instantsearch.js"
import { ReactNode, useEffect, useMemo, useState } from "react"
import { Configure, InstantSearch } from "react-instantsearch"

import { useT } from "@i18n/client"
import type { SpecAttribute } from "@lib/util/catalog"
import {
  makeSearchClient,
  PRODUCT_INDEX_NAME,
  searchClient,
} from "@lib/search-client"
import StoreHits, { HitGrid, ProductHit } from "@modules/store/components/store-hits"
import StoreRefinements from "@modules/store/components/store-refinements"
import StoreSearchBox from "@modules/store/components/store-search-box"

const PRODUCT_LIMIT = 12

/**
 * The searchable product listing. With `categoryIds` it becomes a category
 * page: results and facet counts are limited to that part of the tree and
 * the category's spec filters are shown.
 */
const StoreTemplate = ({
  currencyCode,
  categoryIds,
  brand,
  attributes = [],
  header,
  initialHits,
}: {
  currencyCode: string
  categoryIds?: string[]
  /** A brand page: only this brand's products (by brand name, as indexed). */
  brand?: string
  attributes?: SpecAttribute[]
  header?: ReactNode
  /** The first page of results, already in the page's HTML. */
  initialHits?: ProductHit[]
}) => {
  const t = useT()
  // InstantSearch renders nothing until it starts in the browser. Until then
  // the server's first page stands in for it, in the same place.
  const [started, setStarted] = useState(false)
  useEffect(() => setStarted(true), [])
  const scope = categoryIds?.join(",")
  const client = useMemo(
    () =>
      scope
        ? makeSearchClient({ category_ids: { $in: scope.split(",") } })
        : brand
          ? makeSearchClient({ brand: { $in: [brand] } })
          : searchClient,
    [scope, brand]
  )

  return (
    <div className="py-6 content-container" data-testid="category-container">
      <div className="mb-4 small:mb-8">
        {header ?? (
          <h1
            className="text-xl small:text-[28px] font-extrabold leading-tight text-laly-ink"
            data-testid="store-page-title"
          >
            {t("catalog.all_products")}
          </h1>
        )}
      </div>

      <div className="flex flex-col small:flex-row small:items-start">
        {!started && !!initialHits?.length && (
          <>
            <div aria-hidden className="h-[60px] shrink-0 small:h-auto small:w-[260px] small:me-6" />
            <div className="w-full min-w-0">
              <div aria-hidden className="h-12 mb-5 bg-white border border-laly-line rounded-btn" />
              <HitGrid items={initialHits} currencyCode={currencyCode} />
            </div>
          </>
        )}
        <InstantSearch
          indexName={PRODUCT_INDEX_NAME}
          searchClient={client as unknown as SearchClient}
          routing
          future={{ preserveSharedStateOnUnmount: true }}
        >
          <Configure hitsPerPage={PRODUCT_LIMIT} />
          <StoreRefinements
            currencyCode={currencyCode}
            attributes={attributes}
            showCategories={!categoryIds}
            showBrands={!brand}
          />
          <div className="w-full min-w-0">
            <StoreSearchBox />
            <StoreHits
              hitsPerPage={PRODUCT_LIMIT}
              currencyCode={currencyCode}
              initialHits={initialHits}
            />
          </div>
        </InstantSearch>
      </div>
    </div>
  )
}

export default StoreTemplate
