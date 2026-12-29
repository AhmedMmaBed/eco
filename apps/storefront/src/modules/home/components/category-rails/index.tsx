import { getLocale } from "@i18n/server"
import { listProducts } from "@lib/data/products"
import { PRODUCT_CARD_FIELDS } from "@lib/theme/fields"
import { categoryBranchIds } from "@lib/util/categories"
import { categoryName } from "@lib/util/category-name"
import { HttpTypes } from "@medusajs/types"
import ProductSection from "@modules/home/components/product-section"

const MAX_RAILS = 4
const MIN_PRODUCTS = 4
const PER_RAIL = 8

const hasPrice = (p: HttpTypes.StoreProduct) =>
  (p.variants ?? []).some((v) => v.calculated_price?.calculated_amount != null)

/**
 * A row of products per top-level category, so the homepage is never empty
 * when nobody has filled the offers or the best-sellers collection. Products
 * without a photo are left out; those with a price come before those sold by
 * quotation.
 */
export default async function CategoryRails({
  categories,
  region,
  offerEnds = {},
}: {
  categories: HttpTypes.StoreProductCategory[]
  region: HttpTypes.StoreRegion
  offerEnds?: Record<string, string>
}) {
  const locale = await getLocale()
  const candidates = categories
    .filter((c) => !c.parent_category_id)
    .map((category) => {
      const ids = categoryBranchIds(category.id, categories)
      const branch = categories.filter((c) => ids.includes(c.id))
      const count = new Set(branch.flatMap((c) => (c.products ?? []).map((p) => p.id))).size
      return { category, ids, count }
    })
    .filter((c) => c.count >= MIN_PRODUCTS)
    .slice(0, MAX_RAILS)

  const rails = await Promise.all(
    candidates.map(async ({ category, ids }) => {
      const products = await listProducts({
        regionId: region.id,
        queryParams: { category_id: ids, limit: 60, order: "-created_at", fields: PRODUCT_CARD_FIELDS },
      })
        .then(({ response }) => response.products.filter((p) => p.thumbnail))
        .catch(() => [])
      const sorted = [...products.filter(hasPrice), ...products.filter((p) => !hasPrice(p))]
      return { category, products: sorted.slice(0, PER_RAIL) }
    })
  )

  return (
    <>
      {rails
        .filter(({ products }) => products.length >= MIN_PRODUCTS)
        .map(({ category, products }) => (
          <ProductSection
            key={category.id}
            title={categoryName(category, locale)}
            href={`/categories/${category.handle}`}
            region={region}
            layout="rail"
            products={products}
            offerEnds={offerEnds}
          />
        ))}
    </>
  )
}
