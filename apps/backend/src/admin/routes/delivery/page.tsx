import { defineRouteConfig } from "@medusajs/admin-sdk"
import { TruckFast } from "@medusajs/icons"
import { Button, Container, Heading, Input, Table, Text, toast } from "@medusajs/ui"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect, useState } from "react"

import { sdk } from "../../lib/sdk"

type Option = { id: string; name: string; fees: Record<string, number | null>; free_over: number | null }
type Rates = { governorates: string[]; options: Option[] }
/** Text while typing; "" is null. */
type Draft = Record<string, { fees: Record<string, string>; free_over: string }>

const KEY = ["/admin/delivery-rates"]
const text = (n: number | null) => (n === null ? "" : String(n))
/** null for empty, NaN for anything that is not an amount. */
const amount = (s: string) => {
  const v = s
    .trim()
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[٫,]/g, ".")
  return v === "" ? null : /^\d{1,5}(\.\d{1,3})?$/.test(v) ? Number(v) : NaN
}
const hint = (s: string) => {
  const n = amount(s)
  return n === null ? "لا يوجد توصيل" : Number.isNaN(n) ? "رقم غير صحيح" : n === 0 ? "مجاني" : "د.ك"
}

const DeliveryRatesPage = () => {
  const queryClient = useQueryClient()
  const { data, isError } = useQuery({
    queryKey: KEY,
    queryFn: () => sdk.client.fetch<Rates>("/admin/delivery-rates"),
  })
  const [draft, setDraft] = useState<Draft>({})

  useEffect(() => {
    if (data) {
      setDraft(
        Object.fromEntries(
          data.options.map((o) => [
            o.id,
            {
              fees: Object.fromEntries(data.governorates.map((g) => [g, text(o.fees[g])])),
              free_over: text(o.free_over),
            },
          ])
        )
      )
    }
  }, [data])

  const save = useMutation({
    mutationFn: () => {
      const options = Object.entries(draft).map(([id, d]) => ({
        id,
        fees: Object.fromEntries(Object.entries(d.fees).map(([g, v]) => [g, amount(v)])),
        // 0 would make every order free; an empty box means "no such offer".
        free_over: amount(d.free_over) || (Number.isNaN(amount(d.free_over)) ? NaN : null),
      }))
      if (options.some((o) => [...Object.values(o.fees), o.free_over].some((n) => Number.isNaN(n)))) {
        throw new Error("فيه خانة مكتوب فيها رقم غير صحيح")
      }
      return sdk.client.fetch<Rates>("/admin/delivery-rates", { method: "POST", body: { options } })
    },
    onSuccess: (rates) => {
      queryClient.setQueryData(KEY, rates)
      toast.success("تم حفظ أسعار التوصيل")
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const setFee = (id: string, g: string, value: string) =>
    setDraft((d) => ({ ...d, [id]: { ...d[id], fees: { ...d[id].fees, [g]: value } } }))
  const setFree = (id: string, value: string) => setDraft((d) => ({ ...d, [id]: { ...d[id], free_over: value } }))

  const cell = (label: string, value: string, onChange: (v: string) => void, note: string) => (
    <div className="flex items-center gap-2 py-2">
      <Input
        aria-label={label}
        dir="ltr"
        inputMode="decimal"
        className="w-24"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <Text size="xsmall" className="text-ui-fg-muted whitespace-nowrap">
        {note}
      </Text>
    </div>
  )

  return (
    <Container className="p-0" dir="rtl">
      <div className="px-6 py-4">
        <Heading level="h1">أسعار التوصيل</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          اكتب السعر بالدينار لكل محافظة. 0 = توصيل مجاني، والخانة الفارغة = لا يوجد توصيل لهذه المحافظة.
        </Text>
      </div>
      {isError && (
        <Text size="small" className="text-ui-fg-error px-6 pb-4">
          تعذّر تحميل الأسعار. حدّث الصفحة.
        </Text>
      )}
      {data && data.options.length === 0 && (
        <Text size="small" className="px-6 pb-4">
          لا توجد طرق توصيل بعد. أضفها من الإعدادات ← المواقع والشحن.
        </Text>
      )}
      {data && data.options.length > 0 && (
        <>
          <div className="overflow-x-auto">
            <Table>
              <Table.Header>
                <Table.Row>
                  <Table.HeaderCell className="text-start">المحافظة</Table.HeaderCell>
                  {data.options.map((o) => (
                    <Table.HeaderCell key={o.id} className="text-start">
                      {o.name}
                    </Table.HeaderCell>
                  ))}
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {data.governorates.map((g) => (
                  <Table.Row key={g}>
                    <Table.Cell className="whitespace-nowrap font-medium">{g}</Table.Cell>
                    {data.options.map((o) => {
                      const value = draft[o.id]?.fees[g] ?? ""
                      return (
                        <Table.Cell key={o.id}>
                          {cell(`${o.name} - ${g}`, value, (v) => setFee(o.id, g, v), hint(value))}
                        </Table.Cell>
                      )
                    })}
                  </Table.Row>
                ))}
                <Table.Row>
                  <Table.Cell className="whitespace-nowrap font-medium">مجاني للطلبات من</Table.Cell>
                  {data.options.map((o) => {
                    const value = draft[o.id]?.free_over ?? ""
                    return (
                      <Table.Cell key={o.id}>
                        {cell(
                          `${o.name} - مجاني للطلبات من`,
                          value,
                          (v) => setFree(o.id, v),
                          amount(value) ? hint(value) : "بدون عرض"
                        )}
                      </Table.Cell>
                    )
                  })}
                </Table.Row>
              </Table.Body>
            </Table>
          </div>
          <div className="flex justify-end px-6 py-4">
            <Button isLoading={save.isPending} onClick={() => save.mutate()}>
              حفظ
            </Button>
          </div>
        </>
      )}
    </Container>
  )
}

export const config = defineRouteConfig({ label: "أسعار التوصيل", icon: TruckFast })

export default DeliveryRatesPage
