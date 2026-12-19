import { useState } from 'react'
import { useAuth } from '@clerk/react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { workspaceSettings, type WorkspaceSettings } from '../../../shared/schemas/organizations'
import { useOrganizationApi } from './use-workspaces'

async function prepareLogo(file: File) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 5 * 1024 ** 2)
    throw new Error('Choose a PNG, JPEG or WebP up to 5 MB.')
  const image = await createImageBitmap(file).catch(() => { throw new Error('Unable to read this image.') })
  try {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 256
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Image editing unavailable.')
    const scale = 256 / Math.max(image.width, image.height)
    const w = scale * image.width
    const h = scale * image.height
    ctx.drawImage(image, (256-w)/2, (256-h)/2, w, h)
    return canvas.toDataURL('image/png')
  } finally { image.close() }
}

function useLogo(path: string) {
  const { userId, getToken } = useAuth()
  const cache = useQueryClient()
  const queryKey = ['workspace-logo', userId, path]
  async function send(method: string, body?: Blob) {
    const token = await getToken()
    if (!token) throw new Error('Sign in to continue.')
    const response = await fetch('/api/v1/organizations' + path + '/logo', {
      method, body, headers: { Authorization: 'Bearer ' + token },
    })
    if (!response.ok) throw new Error(response.status === 503 ? 'Logo storage unavailable.' : 'Could not access the logo.')
    return response
  }
  const image = useQuery({
    queryKey, enabled: !!userId, retry: false, gcTime: 0, staleTime: 60000,
    queryFn: async () => {
      const response = await send('GET')
      if (response.status === 204) return null
      if (response.headers.get('content-type') !== 'image/png') throw new Error('Invalid logo.')
      const blob = await response.blob()
      return new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(new Error('Unable to display the logo.'))
        reader.readAsDataURL(blob)
      })
    },
  })
  const save = useMutation({
    mutationFn: async (preview: string | null) => {
      if (preview) await send('PUT', await (await fetch(preview)).blob())
      else await send('DELETE')
    },
    onSuccess: async (_, preview) => {
      await cache.cancelQueries({queryKey})
      cache.setQueryData(queryKey, preview)
      toast.success(preview ? 'Logo updated' : 'Logo removed')
    },
  })
  return { image, save }
}

type Identity = { name: string; path: string }

export function WorkspaceLogo({ name, path }: Identity) {
  const { image } = useLogo(path)
  return <span aria-hidden className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-xl bg-primary/10 font-bold text-primary">
    {image.isSuccess && image.data ? <img className="size-full" src={image.data} alt="" /> : name.slice(0,1).toUpperCase()}
  </span>
}

function LogoEditor({ name, path }: Identity) {
  const { image, save } = useLogo(path)
  const preview = useMutation({mutationFn: prepareLogo})
  const [confirm, setConfirm] = useState(false)
  return <fieldset disabled={preview.isPending || save.isPending} className="space-y-3">
    <legend className="font-semibold">Logo</legend>
    <div className="flex flex-wrap items-center gap-4">
      <div className="grid size-20 place-items-center rounded-2xl border bg-muted text-2xl font-semibold">
        {preview.data || image.data ? <img alt="Logo preview" className="size-full rounded-2xl" src={preview.data ?? image.data ?? undefined}/> : name.slice(0,1)}
      </div>
      <label className="grid min-w-0 flex-1 gap-2 text-sm">PNG, JPEG or WebP · Up to 5 MB
        <Input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) { setConfirm(false); save.reset(); preview.mutate(file) }
        }}/>
      </label>
    </div>
    {image.isError && <Button variant="outline" onClick={()=>void image.refetch()}>Retry loading logo</Button>}
    {preview.isPending && <p role="status">Preparing preview…</p>}
    {preview.data ? <div className="flex gap-2">
      <Button onClick={()=>save.mutate(preview.data!,{onSuccess:()=>preview.reset()})}>Save logo</Button>
      <Button variant="ghost" onClick={()=>preview.reset()}>Cancel</Button>
    </div> : image.data && <div className="flex gap-2">
      <Button variant="outline" onClick={()=>confirm ? save.mutate(null,{onSuccess:()=>setConfirm(false)}) : setConfirm(true)}>
        {confirm ? 'Confirm removal' : 'Remove logo'}
      </Button>
      {confirm && <Button variant="ghost" onClick={()=>setConfirm(false)}>Cancel</Button>}
    </div>}
    {save.isPending && <p role="status">Saving logo…</p>}
    {(preview.error || save.error) && <p role="alert">{(preview.error ?? save.error)?.message}</p>}
  </fieldset>
}

export function SettingsPanel({ path, name, owner }: Identity & {owner: boolean}) {
  const { userId } = useAuth()
  const api = useOrganizationApi()
  const cache = useQueryClient()
  const project = path.includes('/projects/')
  const label = project ? 'Project' : 'Organization'
  const key = ['workspace-settings', userId, path]
  const settings = useQuery({queryKey:key,queryFn:async()=>workspaceSettings.parse(await api(path+'/settings')),retry:false,gcTime:0})
  const [draft,setDraft] = useState<WorkspaceSettings>()
  const value = draft ?? settings.data
  const save = useMutation({
    mutationFn:(input:WorkspaceSettings)=>api(path+'/settings','PUT',input),
    onSuccess:async (_,input)=>{
      cache.setQueryData(key,input)
      setDraft(undefined)
      await cache.invalidateQueries({queryKey:[project?'project-work':'organizations',userId]})
      toast.success(label+' settings saved')
    },
  })
  return <section className="grid gap-5 rounded-xl border bg-card p-5 shadow-sm md:grid-cols-2">
    <div className="min-w-0 space-y-4">
      <h2 className="text-lg font-semibold">{label} settings</h2>
      <p className="text-sm text-muted-foreground">{project?'Visible to project editors and the owner.':'Visible to organization members.'} Only the owner can make changes.</p>
      {owner && !project && <Audit key={path} path={path}/>}
      {owner && <LogoEditor path={path} name={name}/>}
    </div>
    {settings.isPending ? <p role="status">Loading settings…</p> : settings.isError ?
      <Button variant="outline" onClick={()=>void settings.refetch()}>Retry loading settings</Button> :
      value && <form className="grid gap-4 text-sm" onSubmit={e=>{
        e.preventDefault()
        if (owner && !save.isPending) save.mutate(workspaceSettings.parse(value))
      }}>
        <label className="grid gap-2">{label} name<Input required maxLength={100} readOnly={!owner || save.isPending} value={value.name}
          onChange={e=>setDraft({...value,name:e.target.value})}/></label>
        <label className="grid gap-2">Description<textarea rows={4} className="rounded-lg border bg-background p-3 focus-visible:ring-2 focus-visible:ring-ring"
          placeholder={owner?'Describe the purpose and goals…':'No description yet'} maxLength={500} readOnly={!owner || save.isPending}
          value={value.description} onChange={e=>setDraft({...value,description:e.target.value})}/></label>
        {owner && <Button disabled={!draft || save.isPending || !workspaceSettings.safeParse(value).success}>{save.isPending?'Saving…':'Save changes'}</Button>}
        {save.isError && <p role="alert">{save.error.message}</p>}
      </form>}
  </section>
}

type AuditRow={seq:string;resource:string;operation:string;actor:string|null;target:string|null;at:string}

function Audit({path}:{path:string}){
  const {userId}=useAuth()
  const api=useOrganizationApi()
  const [open,toggle]=useState(false)
  const [pages,setPages]=useState<string[]>([])
  const cursor=pages.at(-1)
  const query=useQuery({
    queryKey:['audit',userId,path,cursor],gcTime:0,enabled:open,retry:false,
    queryFn:()=>api<AuditRow[]|null>(path+'/audit'+(cursor?'?before='+cursor:'')),
  })
  return <details onToggle={e=>toggle(e.currentTarget.open)} className="text-sm">
    <summary className="control-focus cursor-pointer font-medium">Workspace audit log</summary>
    {query.isError?<Button onClick={()=>void query.refetch()}>Retry log</Button>:
      query.isPending?'Loading history…':!query.data?'Audit logging is disabled.':<>
        {!query.data.length&&<p>No more events.</p>}
        <ol className="max-h-80 overflow-auto">{query.data.map(row=>
          <li key={row.seq} className="border-b py-2 wrap-anywhere">
            <strong>{row.resource.replaceAll('_',' ')} · {row.operation.toLowerCase()}</strong>
            <p>{row.actor??'System'} · {new Date(row.at).toLocaleString()}</p>
            {row.target&&<small>{row.target}</small>}
          </li>)}</ol>
        <Button variant="ghost" disabled={!cursor} onClick={()=>setPages(pages.slice(0,-1))}>Newer</Button>
        <Button variant="ghost" disabled={query.data.length<50} onClick={()=>{
          const last=query.data?.at(-1)
          if(last)setPages([...pages,last.seq])
        }}>Older</Button>
      </>}
  </details>
}
