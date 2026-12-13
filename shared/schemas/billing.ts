import { z } from 'zod'

export const annualPaise = 1200
export const annualCycles = 5
export const billingConsent = z.strictObject({confirm:z.literal(true)})
export type ProjectReport = { id:string; name:string; tickets:number; completed:number; openPoints:number; unassigned:number }
export type BillingView = {
  mode:'test'|'live'|'disabled'
  status:string
  checkout?:string
  end?:number
  stopping?:boolean
  report?:ProjectReport[]
}

export type BillingInvoice = {
  id: string
  issued: number
  paid: number | null
  amount: number
  amountPaid: number
  status: string
  receipt?: string
}
