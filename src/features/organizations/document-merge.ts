import { documentInput,type DocumentInput } from '../../../shared/schemas/workspace-tools'

// Treat each editor's changes as one contiguous span. Ambiguous overlaps stay manual.
function span(base:string[],version:string[]){
  let start=0
  while(start<base.length&&base[start]===version[start])start++
  let end=base.length,tail=version.length
  while(end>start&&tail>start&&base[end-1]===version[tail-1]){
    end--
    tail--
  }
  return {start,end,lines:version.slice(start,tail)}
}

function combineSpans(base:string[],local:string[],remote:string[],joiner:string){
  const [first,last]=[span(base,local),span(base,remote)].sort((a,b)=>a.start-b.start)
  if(first.end>last.start||first.start===last.start)return
  return [...base.slice(0,first.start),...first.lines,...base.slice(first.end,last.start),
    ...last.lines,...base.slice(last.end)].join(joiner)
}

function combine(original:string,local:string,remote:string){
  if(local===original)return remote
  if(remote===original||local===remote)return local
  // Preserve the original line merge behavior, then try independent edits within a line.
  // Treat words as units so conflicting replacements cannot produce a blended word.
  const tokens=(text:string)=>text.match(/[\p{L}\p{M}\p{N}]+|\s+|[^\s]/gu)??[]
  return combineSpans(original.split('\n'),local.split('\n'),remote.split('\n'),'\n')??
    combineSpans(tokens(original),tokens(local),tokens(remote),'')
}

export function mergeDocument(base:DocumentInput,draft:DocumentInput,latest:DocumentInput){
  if(base.id!==draft.id||latest.id!==base.id||draft.revision!==base.revision||latest.revision<=base.revision)return
  const title=draft.title===base.title?latest.title:
    latest.title===base.title||draft.title===latest.title?draft.title:undefined
  const body=combine(base.body,draft.body,latest.body)
  return documentInput.safeParse({id:base.id,title,body,revision:latest.revision}).data
}
