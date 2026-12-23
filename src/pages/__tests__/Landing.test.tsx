import { describe, it, expect } from 'vitest';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Landing from '../Landing';

// Phase 1 cohesion: the public website must sell the actual launch product
// (service-business OS) with no invented proof or dead controls.
describe('Landing page honesty', () => {
  it('positions for service-based businesses with a real pricing section', () => {
    const { container } = render(
      <MemoryRouter>
        <Landing />
      </MemoryRouter>
    );
    expect(screen.getByText(/Built for service-based businesses/)).toBeInTheDocument();
    expect(screen.getByText(/Capture leads\. Respond fast\./)).toBeInTheDocument();
    expect(container.querySelector('#features')).not.toBeNull();
    expect(container.querySelector('#pricing')).not.toBeNull();
    expect(container.querySelector('#beta')).not.toBeNull();
    expect(screen.getByText('$99')).toBeInTheDocument();
  });

  it('contains no invented stats, dead links, or parked-product claims', () => {
    const { container } = render(
      <MemoryRouter>
        <Landing />
      </MemoryRouter>
    );
    const text = container.textContent ?? '';
    for (const banned of ['12k+', '4,500', '2.4M', '99.9%', 'Cloud Computer', 'Autonomous AI SDR', 'Claude-level', 'creators', 'Watch Demo', '500+ apps']) {
      expect(text).not.toContain(banned);
    }
    const deadLinks = Array.from(container.querySelectorAll('a')).filter(
      (a) => a.getAttribute('href') === '#' || a.getAttribute('href') === '#526tures'
    );
    expect(deadLinks).toHaveLength(0);
  });

  it('auth CTAs stay relative off marketing hosts (app host/localhost)', () => {
    const { container } = render(
      <MemoryRouter>
        <Landing />
      </MemoryRouter>
    );
    const hrefs = Array.from(container.querySelectorAll('a')).map((a) => a.getAttribute('href'));
    expect(hrefs).toContain('/login');
    expect(hrefs).toContain('/signup');
    expect(hrefs.some((h) => h?.includes('app.stoneaio.com'))).toBe(false);
  });
});
