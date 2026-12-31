import { describe, it, expect } from 'vitest';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { Button } from '../button';

describe('Button component', () => {
  it('renders correctly with default props', () => {
    render(<Button>Click me</Button>);
    const button = screen.getByRole('button', { name: /click me/i });
    
    expect(button).toBeInTheDocument();
    // Rollout: neutral ds button tokens, same as shared/Button.
    expect(button).toHaveClass('bg-[var(--ds-button-bg)]');
    expect(button).toHaveClass('text-[var(--ds-button-text)]');
    expect(button).toHaveClass('rounded-[var(--radius-control)]');
  });

  it('renders correctly with secondary variant', () => {
    render(<Button variant="secondary">Secondary</Button>);
    expect(screen.getByRole('button')).toHaveClass('bg-[var(--ds-button-bg)]');
    
    const button = screen.getByRole('button', { name: /secondary/i });
    expect(button).toHaveClass('text-[var(--ds-button-text)]');
  });

  it('handles the disabled state', () => {
    render(<Button disabled>Disabled</Button>);
    const button = screen.getByRole('button', { name: /disabled/i });
    
    expect(button).toBeDisabled();
    expect(button).toHaveClass('disabled:opacity-45');
  });
});
