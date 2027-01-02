/** Structured data for search engines and AI assistants. */
export default function JsonLd({ data }: { data: Record<string, unknown> }) {
  return (
    <script
      type="application/ld+json"
      // JSON.stringify output with "<" escaped cannot close the script tag.
      dangerouslySetInnerHTML={{
        __html: JSON.stringify({ "@context": "https://schema.org", ...data }).replace(/</g, "\\u003c"),
      }}
    />
  )
}

/** The path to a page, root first, as absolute addresses. */
export const breadcrumbList = (trail: { name: string; item: string }[]) => ({
  "@type": "BreadcrumbList",
  itemListElement: trail.map((entry, i) => ({ "@type": "ListItem", position: i + 1, ...entry })),
})
