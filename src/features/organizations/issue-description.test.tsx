// @vitest-environment jsdom
import {render,screen,cleanup} from '@testing-library/react'
import {afterEach,expect,it} from 'vitest'
import {DescriptionPreview} from './issue-description'
afterEach(cleanup)
it('renders formatting without interpreting raw markup or loading external images',()=>{
  const {container}=render(<DescriptionPreview path="/local" text={'## Release\n**Bold** _Italic_ `code`\n<img src=x>\n![image](https://example.org/a)'}/>)
  expect(screen.getByRole('heading').textContent).toBe('Release')
  expect(container.querySelector('strong')?.textContent).toBe('Bold')
  expect(container.querySelector('em')?.textContent).toBe('Italic')
  expect(container.querySelector('img')).toBeNull()
})
