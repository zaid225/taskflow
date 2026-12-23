import { z } from 'zod'
import { taskPriorities } from './tasks'

export const documentInput = z.strictObject({
  id:z.uuid(), title:z.string().trim().min(2).max(120),
  body:z.string().max(8000), revision:z.int().min(0),
})
export type DocumentInput = z.infer<typeof documentInput>
export type DocumentSummary = Omit<DocumentInput,'body'> & {updatedAt:string}
export const markRead = z.strictObject({ids:z.array(z.uuid()).min(1).max(50)})
import {issueNames,issueStatuses} from './issue-workflow'
function stages<T extends z.ZodType>(value:T){
  return z.strictObject({todo:value,in_progress:value,done:value,backlog:value.optional(),in_review:value.optional(),cancelled:value.optional()})
}
const name=z.string().trim().min(1).max(32).regex(/^[^,\r\n]+$/)
export const statusColors=['gray','indigo','green','amber','rose','sky','violet'] as const
export type StatusColor=typeof statusColors[number]
const priorityRule=z.strictObject({contains:name,priority:z.enum(taskPriorities),routeToOwner:z.boolean().optional()})
const routingRule=z.strictObject({
  field:z.enum(['title','label']), value:name, destination:z.uuid(),
})
export type RoutingRule=z.infer<typeof routingRule>

export function matchRoute(routes:RoutingRule[] = [],title:string,labels:string[] = []) {
  return routes.find(rule=>{
    const term=rule.value.trim().toLowerCase()
    return term && (rule.field==='title'
      ? title.trim().toLowerCase().includes(term)
      : labels.some(label=>label.trim().toLowerCase()===term))
  })
}

export const workflowSettings = z.strictObject({
  revision:z.int().min(0),
  lanes:z.array(z.strictObject({id:z.uuid(),name,color:z.enum(statusColors),base:z.enum(issueStatuses)}))
    .max(12).refine(rows=>new Set(rows.map(r=>r.id)).size===rows.length,'Repeated status ID.').optional(),
  routes:z.array(routingRule).max(8).refine(rows=>
    new Set(rows.map(r=>r.field+':'+r.value.toLowerCase())).size===rows.length,
    'Use a different condition for each routing rule.').optional(),
  requireResolved:z.boolean().optional(),
  colors:stages(z.enum(statusColors)).optional(),
  names:stages(name),
  templates:z.array(z.strictObject({name,body:z.string().trim().min(1).max(2000)})).max(8)
    .refine(list=>new Set(list.map(t=>t.name.toLowerCase())).size===list.length,'Template names must be unique.').optional(),
  labels:z.array(z.strictObject({name,group:name,color:z.enum(statusColors).optional(),description:z.string().trim().max(120).optional()})).max(32),
  rule:priorityRule.nullable(),
  additionalRules:z.array(priorityRule).max(7).optional(),
}).refine(input=>new Set([...issueStatuses.map(k=>input.names[k]??issueNames[k]),...(input.lanes??[]).map(l=>l.name)].map(n=>n.toLowerCase())).size===issueStatuses.length+(input.lanes?.length??0),
  'Status names must be distinct.')
  .refine(input=>new Set(input.labels.map(v=>v.name.toLowerCase())).size===input.labels.length,
    'Label names must be unique.')
  .refine(input=>{
    if(!input.rule)return !input.additionalRules?.length
    const terms=[input.rule,...input.additionalRules??[]].map(r=>r.contains.toLowerCase())
    return new Set(terms).size===terms.length
  },'Use a different title phrase for each priority rule.')

export function matchingPriority(settings:WorkflowSettings,title:string) {
  return matchingRule(settings,title)?.priority
}

export function matchingRule(settings:WorkflowSettings,title:string) {
  if(!settings.rule)return
  const text=title.toLowerCase()
  return [settings.rule,...settings.additionalRules??[]].find(r=>text.includes(r.contains.toLowerCase()))
}

export type WorkflowSettings=z.infer<typeof workflowSettings>
export const defaultSettings:WorkflowSettings={
  revision:0,names:{todo:'To Do',in_progress:'In Progress',done:'Done'},labels:[],rule:null,
}

export const contentSearchCategories = ['projects','work','documents','descriptions','comments'] as const
export const contentSearchPageSize = 20
export const contentSearchMaxPage = 10
export const contentSearch = z.strictObject({
  text:z.string().trim().min(2).max(100).refine(value=>!value.includes('\0')),
  pagination:z.strictObject({
    category:z.enum(contentSearchCategories),
    page:z.int().min(1).max(contentSearchMaxPage),
  }).optional(),
})
export type ContentSearchInput = z.infer<typeof contentSearch>
export type ContentSearchCategory = typeof contentSearchCategories[number]
export type ContentHits = {
  more?: ContentSearchCategory[]
  projects:{id:string;title:string}[]
  work:{id:string;projectId:string;title:string;kind:string;issueKey:string|null}[]
  documents:{id:string;title:string;excerpt:string}[]
  descriptions:{id:string;projectId:string;title:string;excerpt:string}[]
  comments:{id:string;projectId:string;title:string;excerpt:string;commentId:string}[]
}
