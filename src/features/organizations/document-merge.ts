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

function combine(original:string,local:string,remote:string){
  if(local===original)return remote
  if(remote===original||local===remote)return local
  const lines=original.split('\n')
  const [first,last]=[span(lines,local.split('\n')),span(lines,remote.split('\n'))].sort((a,b)=>a.start-b.start)
  if(first.end>last.start||first.start===last.start)return
  return [...lines.slice(0,first.start),...first.lines,...lines.slice(first.end,last.start),
    ...last.lines,...lines.slice(last.end)].join('\n')
}

export function mergeDocument(base:DocumentInput,draft:DocumentInput,latest:DocumentInput){
  if(base.id!==draft.id||latest.id!==base.id||draft.revision!==base.revision||latest.revision<=base.revision)return
  const title=combine(base.title,draft.title,latest.title)
  const body=combine(base.body,draft.body,latest.body)
  return documentInput.safeParse({id:base.id,title,body,revision:latest.revision}).data
}
