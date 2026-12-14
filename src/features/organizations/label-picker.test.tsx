// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { LabelPicker } from './label-picker'

afterEach(cleanup)

it('resolves exact names and new labels with Enter without submitting the issue',()=>{
  const change=vi.fn()
  const submit=vi.fn()
  render(<form onSubmit={submit}><LabelPicker selected={[]} change={change}/></form>)
  const input=screen.getByLabelText('Find or add label')
  for(const value of ['bug','Release notes','bad,label']){
    fireEvent.change(input,{target:{value}})
    fireEvent.keyDown(input,{key:'Enter'})
  }
  expect(change.mock.calls).toEqual([[['Bug']],[['Release notes']]])
  expect(submit).not.toHaveBeenCalled()
})

it('at the limit permits removal but prevents adding a ninth label',()=>{
  const change=vi.fn()
  const selected=['BUG','a','b','c','d','e','f','g']
  render(<LabelPicker selected={selected} change={change}/>)
  fireEvent.click(screen.getByRole('button',{name:'Feature'}))
  expect(change).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button',{name:'Bug'}))
  expect(change).toHaveBeenCalledWith(selected.slice(1))
})
