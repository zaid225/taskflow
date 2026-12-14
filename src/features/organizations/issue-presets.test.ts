import { expect, it } from 'vitest'
import { workflowSettings, defaultSettings } from '../../../shared/schemas/workspace-tools'
import { labelOptions, lanePresets, parseLabels } from './issue-presets'

it('provides starter labels without duplicating custom labels',()=>{
  const options=labelOptions([{group:'Incident',name:'BUG'}])
  expect(options.filter(l=>l.name.toLowerCase()==='bug')).toEqual([{group:'Incident',name:'BUG'}])
  expect(options.some(l=>l.name==='Feature')).toBe(true)
  expect(parseLabels('Bug, Feature, Bug, ')).toEqual(['Bug','Feature'])
})

it('accepts old rules and complete palettes but rejects arbitrary CSS',()=>{
  expect(workflowSettings.parse(defaultSettings)).toEqual(defaultSettings)
  const colors={todo:'amber',in_progress:'sky',done:'green'}
  for(const names of Object.values(lanePresets)){
    expect(workflowSettings.safeParse({...defaultSettings,names,colors}).success).toBe(true)
  }
  expect(workflowSettings.safeParse({...defaultSettings,colors:{...colors,todo:'url(test)'}}).success).toBe(false)
})
