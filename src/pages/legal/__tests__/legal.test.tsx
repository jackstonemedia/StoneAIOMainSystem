import { describe, it, expect } from 'vitest';
import React from 'react';
import { render, screen } from '@testing-library/react';
import TermsOfService from '../TermsOfService';
import PrivacyPolicy from '../PrivacyPolicy';

describe('Legal support + refund copy (Option A, 2026-12-23)', () => {
  it('Terms state 14-day first-charge refund and real contact path', () => {
    render(<TermsOfService />);
    expect(screen.getByText(/within 14 days of that charge/)).toBeTruthy();
    expect(screen.getByText(/refund it in full/)).toBeTruthy();
    expect(screen.getByText(/no partial refunds/)).toBeTruthy();
    expect(screen.getByText(/Beta access granted at no charge has no refund/)).toBeTruthy();
    expect(screen.getByText(/duplicate charges or billing errors/)).toBeTruthy();
    expect(screen.getAllByText(/Support link in the app profile menu/).length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText(/feedback\/support/)).toBeNull();
  });
  it('Privacy contact matches the Support link, no stale channel', () => {
    render(<PrivacyPolicy />);
    expect(screen.getByText(/Support link in the app profile menu/)).toBeTruthy();
    expect(screen.queryByText(/feedback\/support/)).toBeNull();
  });
});
