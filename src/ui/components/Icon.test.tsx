// Icons are decorative: the control beside one carries the name (§7.17).
import { render, screen } from '@testing-library/react-native';

import { Icon } from './Icon';

describe('Icon', () => {
  it('draws, and stays silent for screen readers', async () => {
    await render(<Icon name="check" color="#000000" />);
    expect(screen.queryByTestId('icon-check')).toBeNull();
    expect(screen.getByTestId('icon-check', { includeHiddenElements: true })).toBeTruthy();
  });
});
