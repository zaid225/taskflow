// @vitest-environment jsdom
import {render,screen,cleanup,fireEvent} from '@testing-library/react'
import {afterEach,expect,it,vi} from 'vitest'
import {DescriptionPreview,FormattedEditor} from './issue-description'
afterEach(cleanup)
it('renders formatting without interpreting raw markup or loading external images',()=>{
  const {container}=render(<DescriptionPreview path="/local" text={'## Release\n**Bold** _Italic_ `code`\n<img src=x>\n![image](https://example.org/a)'}/>)
  expect(screen.getByRole('heading').textContent).toBe('Release')
  expect(container.querySelector('strong')?.textContent).toBe('Bold')
  expect(container.querySelector('em')?.textContent).toBe('Italic')
  expect(container.querySelector('img')).toBeNull()
})

it('renders grouped lists and quotes with inline formatting',()=>{
  render(<DescriptionPreview text={'- **One**\n- Two\n3. Three\n4. Four\n> _Quoted_\n> Next line'}/>)
  const [bullets,numbered]=screen.getAllByRole('list')
  expect(bullets.querySelectorAll('li')).toHaveLength(2)
  expect(numbered.getAttribute('start')).toBe('3')
  expect(numbered.querySelectorAll('li')).toHaveLength(2)
  expect(screen.getByText('Quoted').closest('blockquote')).toBeTruthy()
})

it('formats selected lines as a numbered list and supports keyboard bold',()=>{
  const change=vi.fn()
  render(<FormattedEditor value={'Alpha\nBeta'} change={change} busy={false} label="Description" limit={2000} placeholder="Write"/>)
  const field=screen.getByRole<HTMLTextAreaElement>('textbox',{name:'Description'})
  field.setSelectionRange(0,10)
  fireEvent.click(screen.getByRole('button',{name:'Numbered list'}))
  expect(change).toHaveBeenLastCalledWith('1. Alpha\n2. Beta')
  field.setSelectionRange(0,5)
  fireEvent.keyDown(field,{key:'b',ctrlKey:true})
  expect(change).toHaveBeenLastCalledWith('**Alpha**\nBeta')
})
