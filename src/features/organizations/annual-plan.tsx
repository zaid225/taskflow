import { downloadInvoices } from './invoice-export'
import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router'
import { Check, CreditCard, ExternalLink, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { annualCycles, annualPaise, type BillingInvoice, type BillingView } from '../../../shared/schemas/billing'
import { isTemporaryWorkspaceError, useOrganizationApi } from './use-workspaces'

const subscriptionStatus: Readonly<Record<string, string>> = {
  free: 'Free plan',
  created: 'Awaiting checkout',
  authenticated: 'Awaiting first payment',
  active: 'Active',
  pending: 'Payment pending',
  halted: 'Payments stopped',
  paused: 'Paused',
  expired: 'Expired',
  cancelled: 'Cancelled',
  completed: 'Completed',
}

export function AnnualPlan({org,userId}:{org:string;userId:string}) {
  const api=useOrganizationApi()
  const path='/'+org+'/billing'
  const key=['billing',userId,org]
  const cache=useQueryClient()
  const [confirm,setConfirm]=useState<'subscribe'|'cancel'|null>(null)
  const query=useQuery({queryKey:key,queryFn:()=>api<BillingView>(path),gcTime:0,retry:false})
  const mutate=useMutation({
    mutationFn:(action:'subscribe'|'cancel')=>api<BillingView>(path+'/'+action,'POST',{confirm:true}),
    onMutate:()=>cache.cancelQueries({queryKey:key}),
    onSuccess:data=>{cache.setQueryData(key,data); void cache.invalidateQueries({queryKey:['invoices',userId,org]}); setConfirm(null)},
    onError:()=>{setConfirm(null);void query.refetch()},
  })
  const data=query.isSuccess?query.data:undefined
  const [watching,setWatching]=useState(false)
  const {refetch}=query
  const refreshFailed=query.isRefetchError && isTemporaryWorkspaceError(query.error)
  const lastStatus=(refreshFailed?query.data:data)?.status
  const waiting=watching && (lastStatus==='created' || lastStatus==='authenticated')
  useEffect(()=>{
    if(!waiting) return
    const interval=window.setInterval(()=>{
      if(document.visibilityState==='visible') void refetch({cancelRefetch:false})
    },10000)
    const timeout=window.setTimeout(()=>setWatching(false),120000)
    return ()=>{window.clearInterval(interval);window.clearTimeout(timeout)}
  },[waiting,refetch])
  const busy=mutate.isPending || query.isFetching
  const canStart=data && !data.report && ['free','expired','completed','cancelled'].includes(data.status)
  const price=(annualPaise/100).toLocaleString('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2,minimumFractionDigits:0})
  return <section className="space-y-6 rounded-xl border bg-card p-4 text-sm sm:p-6">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className="text-xl font-semibold tracking-tight">Plan &amp; billing</h2>
        <p className="mt-1 text-muted-foreground">Review pricing and manage your workspace subscription.</p>
      </div>
      <Button size="sm" variant="outline" disabled={busy} onClick={()=>{mutate.reset();setConfirm(null);void query.refetch();void cache.invalidateQueries({queryKey:['invoices',userId,org]})}}><RefreshCw/>Check status</Button>
    </header>
    {data && (data.mode==='disabled'
      ? <section aria-labelledby="checkout-setup-title" className="flex flex-wrap items-start gap-3 rounded-lg border bg-muted/40 p-4">
        <CreditCard className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true"/>
        <div className="min-w-40 flex-1 space-y-1">
          <h3 id="checkout-setup-title" className="font-medium">Checkout setup pending</h3>
          <p className="text-muted-foreground">Payments will be available once Razorpay is configured for this deployment. You can continue using your workspace on the Free plan.</p>
        </div>
        <Button asChild size="sm" variant="outline"><Link to={'/organizations/'+org}>Back to projects</Link></Button>
      </section>
      : <div className="space-y-2">
        {data.mode==='test' && <p className="rounded-lg bg-muted p-3 font-medium">Test mode · Use Razorpay test payment details only.</p>}
        <p role="status" className="font-medium">{subscriptionStatus[data.status] ?? 'Status unavailable'}{data.stopping && ' · Renewal stopped'}</p>
        {data.end && <p className="text-muted-foreground">Current period ends {date(data.end)}.</p>}
      </div>)}
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-3 rounded-xl border p-4">
        <h3 className="font-medium">Free {data && !data.report && <span className="ml-2 text-xs text-muted-foreground">Current access</span>}</h3>
        <p className="text-3xl font-semibold tabular-nums">₹0</p>
        <p className="flex items-start gap-2 text-muted-foreground"><Check className="size-4 shrink-0 text-primary" aria-hidden="true"/> Projects, issues, sprints and discussions</p>
      </div>
      <div className="space-y-3 rounded-xl border border-primary/30 bg-primary/5 p-4">
        <h3 className="font-medium">Pro {data?.report && <span className="ml-2 text-xs text-muted-foreground">Current plan</span>}</h3>
        <p><strong className="text-3xl font-semibold tabular-nums">{price}</strong> <span className="text-muted-foreground">/ workspace / year</span></p>
        <p className="flex items-start gap-2 text-muted-foreground"><Check className="size-4 shrink-0 text-primary" aria-hidden="true"/> Everything in Free, plus the owner’s project health report</p>
        {!confirm && canStart && data.mode!=='disabled' && <Button disabled={busy} onClick={()=>{mutate.reset();setConfirm('subscribe')}}>Review subscription</Button>}
      </div>
    </div>
    {query.isPending && <p role="status">Checking subscription…</p>}
    {query.isError && <p role="alert">{waiting && refreshFailed?'Could not verify payment yet. We’ll check again automatically.':query.error.message}</p>}
    {mutate.isError && <p role="alert">{mutate.error.message}</p>}
    {data && data.mode!=='disabled' && <>
      {data.checkout && <section aria-labelledby="payment-title" className="space-y-3 rounded-xl border p-4">
        <h3 id="payment-title" className="font-semibold">Complete payment</h3>
        <p className="text-muted-foreground">Pay {price} per year on Razorpay. Return here after checkout to verify your payment.</p>
        <Button asChild className="w-full sm:w-auto"><a onClick={()=>setWatching(true)} href={data.checkout} target="_blank" rel="noopener noreferrer">Continue on Razorpay <ExternalLink aria-hidden="true"/><span className="sr-only"> (opens in a new tab)</span></a></Button>
      </section>}
      {data.status==='created' && !data.checkout && <p>Checkout link unavailable. Check status before retrying.</p>}
      {data.status==='authenticated' && !waiting && <p role="status">Authorization received. Check status after the first payment.</p>}
      {['paused','pending','halted'].includes(data.status) && <p>Check your Razorpay payment notifications or contact the billing administrator.</p>}
      {!confirm && data.status==='active' && !data.stopping && <Button disabled={busy} variant="outline" onClick={()=>{mutate.reset();setConfirm('cancel')}}>Stop renewal</Button>}
      {confirm && <section aria-labelledby="billing-review-title" className="space-y-3 rounded-xl border p-4">
        <h3 id="billing-review-title" className="font-semibold">{confirm==='subscribe'?'Review annual subscription':'Review cancellation'}</h3>
        {confirm==='subscribe' ? <>
          <div className="flex flex-wrap justify-between gap-2 border-b pb-3">
            <span>Pro · Annual workspace subscription</span>
            <strong className="tabular-nums">{price} / year</strong>
          </div>
          <p>Authorize {price} annually for up to {annualCycles} payments. Stop renewal here before the next charge. Payment details stay with Razorpay.</p>
        </> : <p>Stop future charges at the end of this billing period? Your projects and issues will stay available.</p>}
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy} onClick={()=>mutate.mutate(confirm)}>{mutate.isPending?'Please wait…':confirm==='subscribe'?'Create checkout':'Confirm stop renewal'}</Button>
          <Button variant="ghost" disabled={busy} onClick={()=>setConfirm(null)}>Go back</Button>
        </div>
      </section>}
      {data.status!=='free' && <InvoiceHistory key={data.status} org={org} userId={userId}/>}
      {data.report && <section className="space-y-3 border-t pt-4">
        <h3 className="font-semibold">Project health</h3>
        {!data.report.length && <p>Create a project to see its first report.</p>}
        {data.report.map(row=><Link className="grid gap-2 rounded-lg border p-3 hover:bg-muted" key={row.id} to={'/organizations/'+org+'?project='+row.id}>
          <strong className="wrap-anywhere">{row.name}</strong>
          <progress className="h-2 w-full accent-primary" aria-label={row.name+' completion'} max={row.tickets||1} value={row.completed}/>
          <span>{row.completed}/{row.tickets} done · {row.unassigned} unassigned · {row.openPoints} open points</span>
        </Link>)}
      </section>}
    </>}
    {waiting && <p role="status">Checking for payment for up to two minutes. Use Check status later if needed.</p>}
  </section>
}

const rupees = (paise:number) => (paise/100).toLocaleString('en-IN',{style:'currency',currency:'INR'})
const date = (seconds:number) => new Date(seconds*1000).toLocaleDateString('en-IN',{dateStyle:'medium'})

function InvoiceHistory({org,userId}:{org:string;userId:string}) {
  const api=useOrganizationApi()
  const history=useQuery({
    queryKey:['invoices',userId,org], queryFn:()=>api<BillingInvoice[]>('/'+org+'/billing/invoices'),
    gcTime:0, retry:false, refetchOnWindowFocus:false,
  })
  return <section className="space-y-3 border-t pt-4">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <div>
        <h3 className="font-semibold">Billing history</h3>
        <p className="text-xs text-muted-foreground">Latest invoices for this subscription</p>
      </div>
      {history.isSuccess && history.data.length>0 && <Button size="sm" variant="outline" onClick={()=>downloadInvoices(history.data)}>Export CSV</Button>}
      <Button size="sm" variant="ghost" disabled={history.isFetching} onClick={()=>void history.refetch()}>
        <RefreshCw/>Refresh invoices
      </Button>
    </header>
    {history.isPending && <p role="status">Loading invoices…</p>}
    {history.isError && <p role="alert">Invoices are unavailable. Try refreshing invoices.</p>}
    {history.isSuccess && (!history.data.length ? <p>No invoices yet.</p> :
      <ul className="divide-y rounded-xl border">
        {history.data.map(item=><li key={item.id} className="flex flex-wrap items-center gap-3 p-3">
          <div className="min-w-36 flex-1 wrap-anywhere">
            <p className="font-medium">{item.id}</p>
            <p className="text-xs text-muted-foreground">Issued {date(item.issued)}{item.paid && ' · Paid '+date(item.paid)}</p>
          </div>
          <span className="rounded-full bg-muted px-2 py-1 text-xs capitalize">{item.status.replaceAll('_',' ')}</span>
          <div className="text-right tabular-nums">{rupees(item.amount)}
            <p className="text-xs text-muted-foreground">{rupees(item.amountPaid)} paid</p>
          </div>
          {item.receipt && <Button asChild variant="outline" size="sm">
            <a href={item.receipt} target="_blank" rel="noopener noreferrer">View invoice <ExternalLink/></a>
          </Button>}
        </li>)}
      </ul>)}
  </section>
}
