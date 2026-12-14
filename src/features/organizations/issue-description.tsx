import { useEffect, useState } from 'react'
import { useAuth } from '@clerk/react'
import { Bold, Code, ImagePlus, Italic, Heading2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { TaskTextarea } from '@/features/tasks/components/task-fields'
import { z } from 'zod'

function PrivateImage({path}:{path:string}) {
  const {getToken}=useAuth()
  const [src,set]=useState('')
  useEffect(()=>{
    const controller=new AbortController()
    let url=''
    async function read(){
      const token=await getToken()
      if(!token)throw new Error()
      const res=await fetch(path,{headers:{Authorization:'Bearer '+token},signal:controller.signal,redirect:'error'})
      if(!res.ok||res.headers.get('content-type')!=='image/png')throw new Error()
      const blob=await res.blob()
      if(!controller.signal.aborted){url=URL.createObjectURL(blob);set(url)}
    }
    void read().catch(()=>{if(!controller.signal.aborted)set('error')})
    return ()=>{controller.abort();if(url)URL.revokeObjectURL(url)}
  },[path,getToken])
  return src && src!=='error'?<img src={src} alt="Issue attachment" className="max-w-full rounded-lg"/>:
    <span>{src?'Image unavailable':'Loading image…'}</span>
}

export function DescriptionPreview({text,path}:{text:string;path:string}) {
  return <div className="space-y-2 rounded-lg border p-3 text-sm whitespace-pre-wrap wrap-anywhere">
    {text.split('\n').map((line,index)=>{
      const image=/^!\[image\]\(([a-f0-9-]{36})\)$/.exec(line)
      if(image && z.uuid().safeParse(image[1]).success)return <PrivateImage key={image[1]+index} path={path+'/'+image[1]}/>
      if(line.startsWith('## '))return <h4 key={index} className="text-lg font-semibold">{line.slice(3)}</h4>
      return <p key={index}>{line.split(/(\*\*[^*]+\*\*|_[^_]+_|`[^`]+`)/g).map((part,i)=>
        i%2===0?part:part.startsWith('**')?<strong key={i}>{part.slice(2,-2)}</strong>:
          part.startsWith('_')?<em key={i}>{part.slice(1,-1)}</em>:<code key={i} className="rounded bg-muted px-1">{part.slice(1,-1)}</code>)}</p>
    })}
  </div>
}

type Props={value:string;change:(value:string)=>void;path:string;enabled:boolean;busy:boolean;pending:(busy:boolean)=>void}
export function IssueDescription({value,change,path,enabled,busy,pending}:Props) {
  const [preview,show]=useState(false)
  const [error,fail]=useState('')
  const {getToken}=useAuth()
  const endpoint='/api/v1/organizations'+path+'/images'
  function format(mark:string,button:HTMLButtonElement){
    const field=button.closest("fieldset")?.querySelector("textarea")
    if(!field)return
    const {selectionStart:a,selectionEnd:b}=field
    const selected=value.slice(a,b)||'Text'
    const prefix=mark==='## '&&a&&value[a-1]!=='\n'?'\n'+mark:mark
    const next=value.slice(0,a)+prefix+selected+(mark==='## '?'':mark)+value.slice(b)
    if(next.length>2000)return fail('Description limit is 2,000 characters.')
    change(next)
    requestAnimationFrame(()=>{field.focus();field.setSelectionRange(a+prefix.length,a+prefix.length+selected.length)})
  }
  async function upload(file:File){
    if(file.type!=='image/png'||file.size>1048576||value.length>1951)return fail('Use a PNG up to 1 MB and leave 49 characters for its reference.')
    pending(true)
    fail('')
    try{
      const token=await getToken()
      if(!token)throw new Error()
      const res=await fetch(endpoint,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'image/png'},body:file,redirect:'error'})
      if(!res.ok)throw new Error()
      const id=z.uuid().parse((await res.json()).data.image)
      change(value+'\n![image]('+id+')\n')
      show(true)
    }catch{fail('Upload failed. Check storage and use a PNG no larger than 2048 pixels per side.')}
    finally{pending(false)}
  }
  return <fieldset disabled={busy} className="min-w-0 space-y-2">
    <label htmlFor="issue-description">Description</label>
    <div className="flex flex-wrap gap-1">
      {!preview && ([['Bold','**',Bold],['Italic','_',Italic],['Heading','## ',Heading2],['Code','`',Code]] as const).map(([title,mark,Icon])=>
        <Button type="button" key={title} size="icon-sm" variant="ghost" aria-label={title} onClick={e=>format(mark,e.currentTarget)}><Icon/></Button>)}
      <Button type="button" className="ml-auto" size="sm" variant="outline" onClick={()=>show(!preview)}>{preview?'Write':'Preview'}</Button>
    </div>
    {preview?<DescriptionPreview text={value} path={endpoint}/>:<TaskTextarea id="issue-description" className="min-h-40 lg:min-h-72"
      placeholder="Context, requirements and acceptance criteria" maxLength={2000} value={value} onChange={e=>change(e.target.value)}/>}
    {enabled && <label className="text-xs"><ImagePlus className="size-4"/>{busy?'Uploading…':'Attach PNG · uploads immediately, save to link'}
      <input type="file" accept="image/png" className="max-w-full" onChange={e=>{
        const file=e.target.files?.[0];e.target.value='';if(file)void upload(file)
      }}/></label>}
    {error && <p role="alert">{error}</p>}
  </fieldset>
}
