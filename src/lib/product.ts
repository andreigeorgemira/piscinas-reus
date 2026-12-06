/**
 * The product's own name: what the app is called, as opposed to the name of
 * each company that uses it (that one lives in its Ajustes, as trade_name).
 *
 * It shows where no company is in context yet -- the home page, sign-in, the
 * browser tab before a company is chosen -- and, later, in the small "hecho
 * con" footer on quotes and emails. Change it here, or per install with
 * NEXT_PUBLIC_PRODUCT_NAME (read through getProductName in src/lib/env.ts).
 *
 * A working name until the product has a real one.
 */
export const DEFAULT_PRODUCT_NAME = 'Partida'

/** A browser tab and a sign-in heading both have to hold it. */
export const PRODUCT_NAME_MAX_LENGTH = 40
