import type { Results } from '../../data/schemas'

/** The dew result in words. It follows the data, so a new run can change it. */
export const dewAnswer = ({ runs }: Results['dew']) =>
  runs.low > 0
    ? 'Yes, in this data.'
    : runs.high < 0
      ? 'Not in this data. It points the other way.'
      : 'We found no clear sign of it.'
