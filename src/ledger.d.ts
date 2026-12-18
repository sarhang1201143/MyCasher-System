import type { Product, Sale } from './shared'
export type Entry = {
  kind: string
  name?: string
  date: string
  id: string
  amount: number
  note: string
  party?: string
  product?: string
  qty?: number
  cost?: number
  bill?: number
}
export function post(
  rows: Entry[],
  body: unknown,
  products: Product[],
  sales: Sale[],
  restore?: boolean,
): void
export function balance(rows: Entry[], id: string): number
