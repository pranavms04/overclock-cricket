import { expect, it } from 'vitest'
import { maxFieldersOutside } from './fielding'
import { rules } from './rules'

it('limits the powerplay, then allows five', () => {
  expect(maxFieldersOutside(6, 20, false, rules)).toBe(2)
  expect(maxFieldersOutside(7, 20, false, rules)).toBe(5)
})
it('takes one fielder off the rope in the final over only', () => {
  expect(maxFieldersOutside(19, 20, true, rules)).toBe(5)
  expect(maxFieldersOutside(20, 20, true, rules)).toBe(4)
  expect(maxFieldersOutside(20, 20, false, rules)).toBe(5)
})
it('applies to the final over of a shortened innings', () => {
  expect(maxFieldersOutside(15, 15, true, rules)).toBe(4)
})
