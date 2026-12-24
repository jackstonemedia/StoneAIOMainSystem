import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { AssistantLauncher } from '../AssistantLauncher';

// Panel mounts API machinery on open; stub it to prove the frame button
// opens it with the page surface/context.
vi.mock('../AssistantPanel', () => ({
  AssistantPanel: (props: any) =>
    props.isOpen ? <div data-testid="assistant-panel" data-surface={props.surface} /> : null,
}));

describe('AssistantLauncher frame variant (PageFrame standard)', () => {
  it('is an icon-only robot button: no visible text, aria-label + tooltip, opens panel', () => {
    render(<AssistantLauncher surface="crm" variant="frame" />);
    const btn = screen.getByRole('button', { name: 'Ask Stone AI' });
    expect(btn.textContent).toBe('');
    expect(btn.getAttribute('title')).toBe('Ask Stone AI');
    // No background (Jack correction 5): transparent, no border/shadow,
    // just the robot. Other frame buttons keep the solid fill.
    expect(btn.className).toContain('bg-transparent');
    expect(btn.className).toContain('hover:bg-transparent');
    expect(btn.className).not.toContain('bg-[var(--ds-button-bg)]');
    expect(btn.className).toContain('border-transparent');
    expect(btn.className).toContain('shadow-none');
    expect(screen.queryByTestId('assistant-panel')).toBeNull();
    fireEvent.click(btn);
    expect(screen.getByTestId('assistant-panel').getAttribute('data-surface')).toBe('crm');
  });
});
