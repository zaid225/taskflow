import type { BillingInvoice } from '../../../shared/schemas/billing'

export function invoiceCsv(records:BillingInvoice[]) {
  const time=(seconds:number)=>new Date(seconds*1000).toISOString()
  const cell=(value:string)=>'"'+(/^[\s]*[=+@-]/.test(value)?"'":'')+value.replaceAll('"','""')+'"'
  return ['Invoice,Status,Issued UTC,Paid UTC,Amount INR,Paid INR',...records.map(row=>[
    cell(row.id),cell(row.status),time(row.issued),row.paid?time(row.paid):'',
    (row.amount/100).toFixed(2),(row.amountPaid/100).toFixed(2),
  ].join(','))].join('\r\n')
}

export function downloadInvoices(records:BillingInvoice[]) {
  const url=URL.createObjectURL(new Blob([invoiceCsv(records)],{type:'text/csv;charset=utf-8'}))
  const link=document.createElement('a')
  link.href=url
  link.download='taskflow-invoices.csv'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
}
