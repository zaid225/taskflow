import { useEffect, useId, useState } from 'react'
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

export function DescriptionPreview({text,path}:{text:string;path?:string}) {
  return <div className="space-y-2 rounded-lg border p-3 text-sm whitespace-pre-wrap wrap-anywhere">
    {text.split('\n').map((line,index)=>{
      const image=/^!\[image\]\(([a-f0-9-]{36})\)$/.exec(line)
      if(path && image && z.uuid().safeParse(image[1]).success)return <PrivateImage key={image[1]+index} path={path+'/'+image[1]}/>
      if(line.startsWith('## '))return <h4 key={index} className="text-lg font-semibold">{line.slice(3)}</h4>
      return <p key={index}>{line.split(/(\*\*[^*]+\*\*|_[^_]+_|`[^`]+`)/g).map((part,i)=>
        i%2===0?part:part.startsWith('**')?<strong key={i}>{part.slice(2,-2)}</strong>:
          part.startsWith('_')?<em key={i}>{part.slice(1,-1)}</em>:<code key={i} className="rounded bg-muted px-1">{part.slice(1,-1)}</code>)}</p>
    })}
  </div>
}

type Props={value:string;change:(value:string)=>void;path:string;enabled:boolean;busy:boolean;pending:(busy:boolean)=>void}
export function IssueDescription({value,change,path,enabled,busy,pending}:Props) {
  const {getToken}=useAuth()
  const endpoint='/api/v1/organizations'+path+'/images'
  async function upload(file:File,fail:(message:string)=>void,show:(state:boolean)=>void){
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
  return <FormattedEditor value={value} change={change} busy={busy} label="Description" limit={2000}
    placeholder="Context, requirements and acceptance criteria" endpoint={endpoint} upload={enabled?upload:undefined}/>
}

type EditorProps={
  value:string
  change:(value:string)=>void
  busy:boolean
  label:string
  limit:number
  placeholder:string
  endpoint?:string
  upload?:(file:File,fail:(message:string)=>void,show:(state:boolean)=>void)=>Promise<void>
}
export function FormattedEditor({value,change,busy,label,limit,placeholder,endpoint,upload}:EditorProps){
  const id=useId()
  const [preview,show]=useState(false)
  const [error,fail]=useState('')
  const commands=[['heading','## '],['bold','**'],['italic','_'],['code','`']]
  const [cursor,point]=useState(-1)
  const [index,choose]=useState(0)
  const slash=cursor>=0?value.slice(0,cursor).match(/(?:^|\n)\/([a-z]*)$/i):null
  const options=slash?commands.filter(([name])=>name.startsWith(slash[1].toLowerCase())):[]
  function format(mark:string,button:HTMLElement,command=false){
    const field=button.closest("fieldset")?.querySelector("textarea")
    if(!field)return
    const b=command?cursor:field.selectionEnd
    const a=command&&slash?b-slash[1].length-1:field.selectionStart
    point(-1)
    const selected=command?'Text':value.slice(a,b)||'Text'
    const prefix=mark==='## '&&a&&value[a-1]!=='\n'?'\n'+mark:mark
    const next=value.slice(0,a)+prefix+selected+(mark==='## '?'':mark)+value.slice(b)
    if(next.length>limit)return fail(label+' limit is '+limit.toLocaleString()+' characters.')
    fail('')
    change(next)
    requestAnimationFrame(()=>{field.focus();field.setSelectionRange(a+prefix.length,a+prefix.length+selected.length)})
  }
  return <fieldset disabled={busy} className="min-w-0 space-y-2">
    <label htmlFor={id}>{label}</label>
    <div className="flex flex-wrap gap-1">
      {!preview && ([['Bold','**',Bold],['Italic','_',Italic],['Heading','## ',Heading2],['Code','`',Code]] as const).map(([title,mark,Icon])=>
        <Button type="button" key={title} size="icon-sm" variant="ghost" aria-label={title} onClick={e=>format(mark,e.currentTarget)}><Icon/></Button>)}
      <Button type="button" className="ml-auto" size="sm" variant="outline" onClick={()=>show(!preview)}>{preview?'Write':'Preview'}</Button>
    </div>
    {preview?<DescriptionPreview text={value} path={endpoint}/>:<TaskTextarea id={id} className="min-h-40 lg:min-h-72"
      placeholder={placeholder} maxLength={limit} value={value}
      onChange={e=>{fail('');change(e.target.value);point(e.target.selectionStart);choose(0)}}
      onClick={()=>point(-1)}
      onKeyDown={e=>{
        if(!options.length||e.nativeEvent.isComposing)return
        if(e.key==='Escape'){e.preventDefault();e.stopPropagation();point(-1)}
        if(e.key==='ArrowDown'||e.key==='ArrowUp'){
          e.preventDefault()
          choose((index+(e.key==='ArrowDown'?1:-1)+options.length)%options.length)
        }else if(e.key==='Enter'&&options[index]){
          e.preventDefault()
          format(options[index][1],e.currentTarget,true)
        }else if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key))point(-1)
      }}/>}
    {!preview && <div className="flex flex-wrap gap-1 text-xs text-muted-foreground" aria-live="polite">
      {options.length?options.map(([name,mark],i)=><Button key={name} type="button" variant={index===i?'secondary':'ghost'} size="sm"
        onClick={e=>format(mark,e.currentTarget,true)}>/{name}</Button>):'Type / on a new line for formatting.'}
    </div>}
    {upload && <label className="text-xs"><ImagePlus className="size-4"/>{busy?'Uploading…':'Attach PNG · uploads immediately, save to link'}
      <input type="file" accept="image/png" className="max-w-full" onChange={e=>{
        const file=e.target.files?.[0];e.target.value='';if(file)void upload(file,fail,show)
      }}/></label>}
    {error && <p role="alert">{error}</p>}
  </fieldset>
}
