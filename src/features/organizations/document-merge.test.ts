import { expect,it } from 'vitest'
import { mergeDocument } from './document-merge'

const base={id:crypto.randomUUID(),title:'Report',body:'One\nTwo\nThree',revision:1}
const draft={...base,body:'First\nTwo\nThree'}
const latest={...base,title:'Report v2',body:'One\nTwo\nLast',revision:2}
it('combines independent changes against the latest revision without overwriting either draft',()=>{
  expect(mergeDocument(base,draft,latest)).toEqual({...latest,body:'First\nTwo\nLast'})
  expect(draft.body).toBe('First\nTwo\nThree')
  expect(mergeDocument(base,{...draft,body:'Zero\n'+base.body},latest)?.body).toBe('Zero\nOne\nTwo\nLast')
})
it('keeps overlapping edits, unrelated versions and oversized merges manual',()=>{
  expect(mergeDocument(base,draft,{...latest,body:'New\nTwo\nThree'})).toBeUndefined()
  expect(mergeDocument(base,{...draft,title:'Other'},latest)).toBeUndefined()
  expect(mergeDocument(base,draft,{...latest,id:crypto.randomUUID()})).toBeUndefined()
  expect(mergeDocument(base,draft,{...latest,revision:1})).toBeUndefined()
  expect(mergeDocument(base,{...draft,body:'x'.repeat(7990)+'\nTwo\nThree'},{...latest,body:'One\nTwo\n'+'y'.repeat(40)})).toBeUndefined()
})

it('merges independent same-line edits and leaves simultaneous inserts at the same position unresolved',()=>{
  const original={...base,body:'🗓 Monday and Friday.'}
  expect(mergeDocument(original,{...original,body:'📅 Tuesday and Friday.'},
    {...original,revision:2,body:'🗓 Monday and Saturday.'})?.body).toBe('📅 Tuesday and Saturday.')
  expect(mergeDocument(original,{...original,body:'🗓 Early Monday and Friday.'},
    {...original,revision:2,body:'🗓 Late Monday and Friday.'})).toBeUndefined()
})
