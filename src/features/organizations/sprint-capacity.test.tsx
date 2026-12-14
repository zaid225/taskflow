// @vitest-environment jsdom
import { render, fireEvent, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { SprintCapacity } from './sprint-capacity'

it('reports excess points, remembers a limit only in its scope and allows clearing',()=>{
  const renderLimit=(key:string)=>render(<SprintCapacity storageKey={key} points={15} unestimated={1}/>)
  const first=renderLimit('first')
  fireEvent.change(screen.getByLabelText('Point limit'),{target:{value:'10'}})
  fireEvent.click(screen.getByText('Save limit'))
  expect(screen.getByText(/5 over capacity/)).toBeTruthy()
  first.unmount()
  const other=renderLimit('second')
  expect(screen.queryByText(/over capacity/)).toBeNull()
  other.unmount()
  const back=renderLimit('first')
  fireEvent.click(screen.getByText('Clear limit'))
  expect(localStorage.getItem('first')).toBeNull()
  back.unmount()
})
