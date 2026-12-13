import { describe, expect, it } from 'vitest';
import { renderAs } from '../../../test-support/render-as';
import { findCurrency } from '../../../test-support/currency';
import { PrintTagButton } from './PrintTagButton';

const render = (tagNos: string[]) => renderAs('Rajesh Verma', 'staff', <PrintTagButton tagNos={tagNos} label="Print tag" />);

describe('PrintTagButton', () => {
  it('shows its label with no message and no print pages when idle', () => {
    const html = render(['TAG-8841']);
    expect(html).toContain('Print tag');
    expect(html).not.toContain('role="status"');
    expect(html).not.toContain('tag-print-root');
    expect(html).not.toContain('disabled=""');
  });
  it('is disabled when there are no tags', () => {
    expect(render([])).toContain('disabled=""');
  });
  it('shows no currency', () => {
    expect(findCurrency(render(['TAG-8841']))).toBeNull();
  });
});
