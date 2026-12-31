import { animate } from "motion/mini"

import { EASE_OUT, EASE_THROW, prefersReducedMotion } from "./ease"

const SECONDS = 0.7

const onScreen = (r: DOMRect) => r.width > 0 && r.bottom > 0 && r.top < window.innerHeight

/** The cart icon that is on screen now (phones and desktop each have one). */
const visibleCart = () =>
  Array.from(document.querySelectorAll<HTMLElement>("[data-cart-target]")).find((el) =>
    onScreen(el.getBoundingClientRect())
  )

/**
 * Throws a copy of the product photo into the cart icon, from the photo or,
 * when that is scrolled away, from the button pressed. Decoration only:
 * call it after the server accepted the item, and never wait for it.
 */
export function flyToCart(photo: HTMLImageElement | null | undefined, button: HTMLElement) {
  const cart = visibleCart()
  if (!photo || !cart || prefersReducedMotion()) {
    return
  }
  const photoBox = photo.getBoundingClientRect()
  const visible = onScreen(photoBox)
  const from = visible ? photoBox : button.getBoundingClientRect()
  const to = cart.getBoundingClientRect()
  const size = visible ? Math.min(from.width, from.height, 180) : 72

  // Two layers, one axis each: different curves on x and y bend the path.
  const mover = document.createElement("div")
  mover.setAttribute("aria-hidden", "true")
  Object.assign(mover.style, {
    position: "fixed",
    zIndex: "90",
    pointerEvents: "none",
    left: `${from.left + (from.width - size) / 2}px`,
    top: `${from.top + (from.height - size) / 2}px`,
    width: `${size}px`,
    height: `${size}px`,
  })
  const image = document.createElement("img")
  image.src = photo.currentSrc || photo.src
  image.alt = ""
  Object.assign(image.style, {
    width: "100%",
    height: "100%",
    objectFit: "contain",
    background: "#fff",
    borderRadius: "22%",
    boxShadow: "0 18px 40px -18px rgba(20,38,44,.55)",
  })
  mover.appendChild(image)
  document.body.appendChild(mover)

  const dx = to.left + to.width / 2 - (from.left + from.width / 2)
  const dy = to.top + to.height / 2 - (from.top + from.height / 2)
  const cleanUp = () => mover.remove()

  animate(mover, { transform: ["translateX(0px)", `translateX(${dx}px)`] }, { duration: SECONDS, ease: "linear" })
  animate(
    image,
    {
      transform: ["translateY(0px) scale(1)", `translateY(${dy}px) scale(0.12)`],
      opacity: [1, 1, 0.4],
    },
    { duration: SECONDS, ease: EASE_THROW }
  ).then(() => {
    cleanUp()
    animate(
      cart,
      { transform: ["scale(1)", "scale(1.25)", "scale(1)"] },
      { duration: 0.4, ease: EASE_OUT }
    ).then(() => cart.style.removeProperty("transform"))
  })
  // A tab hidden mid-flight may never finish the animation.
  setTimeout(cleanUp, SECONDS * 1000 + 1500)
}
