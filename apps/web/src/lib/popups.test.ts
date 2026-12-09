import { beforeEach, describe, expect, it, vi } from 'vitest';
import { _resetAutoPopup, claimAutoPopup, holdAutoPopup } from './popups';

describe('one automatic popup per page load', () => {
  let modal = false;
  beforeEach(() => { _resetAutoPopup(); modal = false; vi.stubGlobal('document', { querySelector: () => (modal ? {} : null) }); });
  it('first caller wins, later callers wait', () => {
    expect(claimAutoPopup()).toBe(true);
    expect(claimAutoPopup()).toBe(false);
  });
  it('never claims while a modal is on screen', () => {
    modal = true;
    expect(claimAutoPopup()).toBe(false);
  });
  it('the first-visit tour holds the slot', () => {
    holdAutoPopup();
    expect(claimAutoPopup()).toBe(false);
  });
});
