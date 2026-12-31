"use client"

import { inView, stagger } from "motion"
import { animate } from "motion/mini"
import { usePathname } from "next/navigation"
import { useEffect } from "react"

import { EASE_OUT, prefersReducedMotion } from "@lib/motion/ease"

const SELECTOR = "[data-reveal]"
const MAX_STAGGERED = 8

/**
 * Brings sections in as they are scrolled to. Server components only mark
 * themselves: `data-reveal` moves the element, `data-reveal="items"` moves
 * its children one after the other.
 *
 * The page is complete without it: only what is still below the screen gets
 * hidden, from here, so no-JS visitors, crawlers and the first paint are not
 * affected.
 */
export default function RevealOnScroll() {
  const pathname = usePathname()

  useEffect(() => {
    if (prefersReducedMotion()) {
      return
    }
    const seen = new WeakSet<Element>()
    const stops: (() => void)[] = []
    const hidden = new Set<HTMLElement>()
    const show = (el: HTMLElement) => {
      el.style.removeProperty("opacity")
      el.style.removeProperty("transform")
      hidden.delete(el)
    }

    const prepare = (el: HTMLElement) => {
      if (seen.has(el)) {
        return
      }
      seen.add(el)
      if (el.getBoundingClientRect().top < window.innerHeight) {
        return
      }
      const items =
        el.dataset.reveal === "items"
          ? (Array.from(el.children) as HTMLElement[]).slice(0, MAX_STAGGERED)
          : [el]
      items.forEach((item) => {
        item.style.opacity = "0"
        hidden.add(item)
      })
      stops.push(
        inView(
          el,
          () => {
            animate(
              items,
              { opacity: [0, 1], transform: ["translateY(22px)", "translateY(0px)"] },
              { duration: 0.55, ease: EASE_OUT, delay: stagger(0.055) }
            ).then(() => items.forEach(show))
          },
          { margin: "0px 0px -6% 0px" }
        )
      )
    }

    const scan = () => document.querySelectorAll<HTMLElement>(SELECTOR).forEach(prepare)
    scan()
    // Sections that stream in, or arrive with a client navigation.
    const observer = new MutationObserver(scan)
    observer.observe(document.body, { childList: true, subtree: true })

    return () => {
      observer.disconnect()
      stops.forEach((stop) => stop())
      Array.from(hidden).forEach(show)
    }
  }, [pathname])

  return null
}
