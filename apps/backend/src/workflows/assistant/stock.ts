import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { createStep, createWorkflow, StepResponse, transform, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { updateProductVariantsWorkflow } from "@medusajs/medusa/core-flows"

// Sets how many units of a variant are in stock and turns tracking on. The
// imported catalog has no inventory items, so the first quantity creates one.

type Query = { graph: (q: Record<string, unknown>) => Promise<{ data: unknown[] }> }
type Level = { id: string; location_id: string; stocked_quantity: number; reserved_quantity?: number }
type VariantRow = {
  id: string
  title: string
  sku?: string | null
  manage_inventory: boolean
  product?: { title: string }
  inventory_items?: { inventory?: { id: string; location_levels?: Level[] } }[]
}
type Resolver = { resolve: MedusaContainer["resolve"] }

async function load(container: Resolver, variantId: string) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY) as unknown as Query
  const { data } = await query.graph({
    entity: "product_variant",
    fields: ["id", "title", "sku", "manage_inventory", "product.title", "inventory_items.inventory.id", "inventory_items.inventory.location_levels.*"],
    filters: { id: variantId },
  })
  const variant = data[0] as VariantRow | undefined
  if (!variant) throw new MedusaError(MedusaError.Types.NOT_FOUND, `No variant "${variantId}". Get it from search_products.`)
  const items = (variant.inventory_items ?? []).flatMap((i) => (i.inventory ? [i.inventory] : []))
  const levels = items.flatMap((i) => i.location_levels ?? [])
  return { query, variant, items, levels }
}

/** Current stock, as the assistant reads it. */
export async function variantStock(container: MedusaContainer, variantId: string) {
  const { variant, levels } = await load(container, variantId)
  return {
    product: `${variant.product?.title ?? ""}${variant.sku ? ` (${variant.sku})` : ""}`,
    // Not tracked = always available, whatever a leftover level says.
    quantity: variant.manage_inventory ? levels.reduce((s, l) => s + Number(l.stocked_quantity), 0) : null,
    reserved: levels.reduce((s, l) => s + Number(l.reserved_quantity ?? 0), 0),
  }
}

type Undo = { created_item?: string; variant_id: string; created_level?: string; level?: { inventory_item_id: string; location_id: string; stocked_quantity: number } }

const writeStockStep = createStep(
  "write-stock",
  async (input: { variant_id: string; quantity: number }, { container }) => {
    const { query, variant, items, levels } = await load(container, input.variant_id)
    if (items.length > 1 || levels.length > 1) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "الصنف ده مخزونه في أكتر من مكان. عدّله من صفحة Inventory.")
    }
    const inventory = container.resolve(Modules.INVENTORY)
    if (levels.length) {
      const level = { inventory_item_id: items[0].id, location_id: levels[0].location_id }
      await inventory.updateInventoryLevels([{ ...level, stocked_quantity: input.quantity }])
      return new StepResponse(undefined, { variant_id: variant.id, level: { ...level, stocked_quantity: Number(levels[0].stocked_quantity) } } as Undo)
    }
    const { data: locations } = await query.graph({ entity: "stock_location", fields: ["id"] })
    if (locations.length !== 1) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "لازم يكون فيه مخزن واحد بالظبط. سجّل الكمية من صفحة Inventory.")
    }
    const undo: Undo = { variant_id: variant.id }
    let itemId = items[0]?.id
    if (!itemId) {
      const item = await inventory.createInventoryItems({ title: variant.product?.title ?? variant.title, sku: variant.sku ?? undefined })
      itemId = item.id
      undo.created_item = item.id
    }
    const level = await inventory.createInventoryLevels({
      inventory_item_id: itemId,
      location_id: (locations[0] as { id: string }).id,
      stocked_quantity: input.quantity,
    })
    undo.created_level = level.id
    if (undo.created_item) {
      await container.resolve(ContainerRegistrationKeys.LINK).create({
        [Modules.PRODUCT]: { variant_id: variant.id },
        [Modules.INVENTORY]: { inventory_item_id: itemId },
        data: { required_quantity: 1 },
      })
    }
    return new StepResponse(undefined, undo)
  },
  async (undo, { container }) => {
    if (!undo) return
    const inventory = container.resolve(Modules.INVENTORY)
    if (undo.level) await inventory.updateInventoryLevels([undo.level])
    if (undo.created_item) {
      await container.resolve(ContainerRegistrationKeys.LINK).dismiss({
        [Modules.PRODUCT]: { variant_id: undo.variant_id },
        [Modules.INVENTORY]: { inventory_item_id: undo.created_item },
      })
    }
    if (undo.created_level) await inventory.deleteInventoryLevels([undo.created_level])
    if (undo.created_item) await inventory.deleteInventoryItems([undo.created_item])
  }
)

export const setVariantStockWorkflow = createWorkflow("set-variant-stock", (input: { variant_id: string; quantity: number }) => {
  writeStockStep(input)
  const variants = transform({ input }, ({ input }) => ({ product_variants: [{ id: input.variant_id, manage_inventory: true }] }))
  updateProductVariantsWorkflow.runAsStep({ input: variants })
  return new WorkflowResponse(input)
})
