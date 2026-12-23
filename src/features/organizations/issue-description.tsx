import { usePrivateImageUpload } from './use-private-image-upload'
import { useEffect, useId, useState } from 'react'
import { useAuth } from '@clerk/react'
import { Bold, Code, ImagePlus, Italic, Heading2, List, ListOrdered, Quote } from 'lucide-react'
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

const listLine = /^(- |\d+\. )(.*)$/

function inline(text:string,mentions?:ReadonlyMap<string,string>){
  function renderText(value:string){
    if(!mentions)return value
    return value.split(/(@\[(?:owner|[a-f0-9-]{36})\])/g).map((part,i)=>{
      const name=i%2===1?mentions.get(part.slice(2,-1)):undefined
      return name?<strong key={i} className="text-primary">@{name}</strong>:part
    })
  }
  return text.split(/(\*\*[^*]+\*\*|_[^_]+_|`[^`]+`)/g).map((part,i)=>
    i%2===0?<span key={i}>{renderText(part)}</span>:part.startsWith('**')?<strong key={i}>{renderText(part.slice(2,-2))}</strong>:
      part.startsWith('_')?<em key={i}>{renderText(part.slice(1,-1))}</em>:<code key={i} className="rounded bg-muted px-1">{part.slice(1,-1)}</code>)
}

export function DescriptionPreview({text,path,mentions,compact=false}:{
  text:string;path?:string;mentions?:ReadonlyMap<string,string>;compact?:boolean
}) {
  const lines=text.split('\n')
  const blocks=[]
  for(let i=0;i<lines.length;){
    const index=i
    const line=lines[i++]
    const item=listLine.exec(line)
    const image=/^!\[image\]\(([a-f0-9-]{36})\)$/.exec(line)
    if(item){
      const ordered=item[1]!=='- '
      const items=[item[2]]
      for(let next=listLine.exec(lines[i]??'');next&&(next[1]!=='- ')===ordered;next=listLine.exec(lines[i]??'')){
        items.push(next[2])
        i++
      }
      const children=items.map((value,key)=><li key={key}>{inline(value,mentions)}</li>)
      blocks.push(ordered?
        <ol key={index} start={Number.parseInt(item[1],10)} className="list-decimal pl-6">{children}</ol>:
        <ul key={index} className="list-disc pl-6">{children}</ul>)
    }else if(path && image && z.uuid().safeParse(image[1]).success){
      blocks.push(<PrivateImage key={image[1]+index} path={path+'/'+image[1]}/>)
    }else if(line.startsWith('## ')){
      blocks.push(<h4 key={index} className="text-lg font-semibold">{inline(line.slice(3),mentions)}</h4>)
    }else if(line.startsWith('> ')){
      const quote=[line.slice(2)]
      while(lines[i]?.startsWith('> '))quote.push(lines[i++].slice(2))
      blocks.push(<blockquote key={index} className="border-l-2 pl-3 text-muted-foreground">{inline(quote.join('\n'),mentions)}</blockquote>)
    }else{
      blocks.push(<p key={index}>{inline(line,mentions)}</p>)
    }
  }
  return <div className={compact?"space-y-2 text-sm whitespace-pre-wrap wrap-anywhere":"space-y-2 rounded-lg border p-3 text-sm whitespace-pre-wrap wrap-anywhere"}>{blocks}</div>
}

type Props={value:string;change:(value:string)=>void;path:string;enabled:boolean;busy:boolean;pending:(busy:boolean)=>void}

export function IssueDescription({value,change,path,enabled,busy,pending}:Props) {
  const endpoint='/api/v1/organizations'+path+'/images'
  const upload=usePrivateImageUpload(endpoint)
  return <FormattedEditor value={value} change={change} busy={busy} label="Description" limit={2000}
    placeholder="Context, requirements and acceptance criteria" endpoint={enabled?endpoint:undefined}
    upload={enabled?upload:undefined} onUploading={pending}/>
}

type EditorProps={
  value:string
  change:(value:string)=>void
  busy:boolean
  label:string
  limit:number
  placeholder:string
  fieldId?:string
  compact?:boolean
  mentions?:ReadonlyMap<string,string>
  onCursorLine?:(line?:number)=>void
  endpoint?:string
  upload?:(file:File,value:string,limit:number)=>Promise<string>
  onUploading?:(busy:boolean)=>void
}
export function FormattedEditor({value,change,busy,label,limit,placeholder,endpoint,upload,onUploading,onCursorLine,fieldId,compact,mentions}:EditorProps){
  const generatedId=useId()
  const id=fieldId??generatedId
  const [preview,show]=useState(false)
  const [error,fail]=useState('')
  const [uploading,setUploading]=useState(false)
  async function attach(file:File){
    if(!upload||uploading)return
    setUploading(true)
    onUploading?.(true)
    fail('')
    try{
      change(await upload(file,value,limit))
      show(true)
    }catch(error){
      fail(error instanceof Error?error.message:'Upload failed.')
    }finally{
      setUploading(false)
      onUploading?.(false)
    }
  }
  const commands=[
    ['Heading','## ',Heading2],['Bold','**',Bold],['Italic','_',Italic],['Code','`',Code],
    ['List','- ',List],['Numbered list','1. ',ListOrdered],['Quote','> ',Quote],
  ] as const
  const [cursor,point]=useState(-1)
  const [index,choose]=useState(0)
  const slash=cursor>=0?value.slice(0,cursor).match(/(?:^|\n)\/([a-z]*(?: [a-z]*)?)$/i):null
  const options=slash?commands.filter(([name])=>name.toLowerCase().startsWith(slash[1].toLowerCase())):[]
  function format(mark:string,button:HTMLElement,command=false){
    const field=button.closest("fieldset")?.querySelector("textarea")
    if(!field)return
    const b=command?cursor:field.selectionEnd
    const a=command&&slash?b-slash[1].length-1:field.selectionStart
    point(-1)
    const selected=command?'Text':value.slice(a,b)||'Text'
    const block=mark.endsWith(' ')
    const leading=block&&a>0&&value[a-1]!=='\n'?'\n':''
    const formatted=block?selected.split('\n').map((line,i)=>(mark==='1. '?(i+1)+'. ':mark)+line).join('\n'):mark+selected+mark
    const trailing=block&&b<value.length&&value[b]!=='\n'?'\n':''
    const next=value.slice(0,a)+leading+formatted+trailing+value.slice(b)
    const start=a+leading.length+mark.length
    const end=block?a+leading.length+formatted.length:start+selected.length
    if(next.length>limit)return fail(label+' limit is '+limit.toLocaleString()+' characters.')
    fail('')
    change(next)
    requestAnimationFrame(()=>{field.focus();field.setSelectionRange(start,end)})
  }
  return <fieldset disabled={busy||uploading} className="min-w-0 space-y-2">
    <label htmlFor={id}>{label}</label>
    <div className="flex flex-wrap gap-1">
      {!preview && commands.map(([title,mark,Icon])=>
        <Button type="button" key={title} size="icon-sm" variant="ghost" aria-label={title} onClick={e=>format(mark,e.currentTarget)}><Icon/></Button>)}
      <Button type="button" className="ml-auto" size="sm" variant="outline" onClick={()=>{onCursorLine?.();show(!preview)}}>{preview?'Write':'Preview'}</Button>
    </div>
    {preview?<DescriptionPreview text={value} path={endpoint} mentions={mentions}/>:<TaskTextarea id={id} className={compact?"min-h-24":"min-h-40 lg:min-h-72"}
      placeholder={placeholder} maxLength={limit} value={value}
      onChange={e=>{fail('');change(e.target.value);point(e.target.selectionStart);choose(0)}}
      onSelect={e=>onCursorLine?.(e.currentTarget.value.slice(0,e.currentTarget.selectionStart).split('\n').length)}
      onFocus={e=>onCursorLine?.(e.currentTarget.value.slice(0,e.currentTarget.selectionStart).split('\n').length)}
      onBlur={()=>onCursorLine?.()}
      onClick={()=>point(-1)}
      onKeyDown={e=>{
        if(e.nativeEvent.isComposing)return
        if((e.metaKey||e.ctrlKey)&&!e.altKey&&!e.shiftKey&&['b','i'].includes(e.key.toLowerCase())){
          e.preventDefault()
          format(e.key.toLowerCase()==='b'?'**':'_',e.currentTarget)
          return
        }
        if(!options.length)return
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
        onClick={e=>format(mark,e.currentTarget,true)}>/{name.toLowerCase()}</Button>):'Type / on a new line for formatting.'}
    </div>}
    {upload && <label className="text-xs"><ImagePlus className="size-4"/>{uploading?'Uploading…':'Attach PNG · uploads immediately, save to link'}
      <input type="file" accept="image/png" className="max-w-full" onChange={e=>{
        const file=e.target.files?.[0];e.target.value='';if(file&&!uploading)void attach(file)
      }}/></label>}
    {error && <p role="alert">{error}</p>}
  </fieldset>
}
