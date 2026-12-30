import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import {
  ContentSkeleton,
  DialogProvider,
  ShellSkeleton,
  ToastProvider,
  useDialog,
  useToast,
} from '../feedback';

afterEach(() => {
  vi.useRealTimers();
});

function DialogHarness({ onResult }: { onResult: (value: unknown) => void }) {
  const dialog = useDialog();
  return (
    <div>
      <button
        type="button"
        onClick={async () =>
          onResult(
            await dialog.confirm({
              title: 'Delete this tag?',
              body: 'Removed from every contact.',
              confirmLabel: 'Delete tag',
              danger: true,
            }),
          )
        }
      >
        open-confirm
      </button>
      <button
        type="button"
        onClick={async () =>
          onResult(await dialog.prompt({ title: 'Rename sample', label: 'New title', initialValue: 'Old', confirmLabel: 'Rename' }))
        }
      >
        open-prompt
      </button>
      <button
        type="button"
        onClick={async () => {
          await dialog.alert({ title: 'Heads up', body: 'Something happened.' });
          onResult('alert-done');
        }}
      >
        open-alert
      </button>
    </div>
  );
}

describe('shared dialog (native alert/confirm/prompt replacement)', () => {
  it('confirm resolves true only on the confirm button; danger focuses Cancel', async () => {
    const onResult = vi.fn();
    render(
      <DialogProvider>
        <DialogHarness onResult={onResult} />
      </DialogProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'open-confirm' }));
    expect(screen.getByRole('dialog', { name: 'Delete this tag?' })).toBeTruthy();
    expect(screen.getByText('Removed from every contact.')).toBeTruthy();
    // Safe default: destructive confirm must not be the Enter target.
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete tag' }));
    await act(async () => {});
    expect(onResult).toHaveBeenCalledWith(true);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('confirm resolves false on Cancel and on Escape', async () => {
    const onResult = vi.fn();
    render(
      <DialogProvider>
        <DialogHarness onResult={onResult} />
      </DialogProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'open-confirm' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await act(async () => {});
    expect(onResult).toHaveBeenLastCalledWith(false);

    fireEvent.click(screen.getByRole('button', { name: 'open-confirm' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    await act(async () => {});
    expect(onResult).toHaveBeenLastCalledWith(false);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('prompt returns the edited value, null on cancel', async () => {
    const onResult = vi.fn();
    render(
      <DialogProvider>
        <DialogHarness onResult={onResult} />
      </DialogProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'open-prompt' }));
    const input = screen.getByLabelText('New title') as HTMLInputElement;
    expect(input.value).toBe('Old');
    fireEvent.change(input, { target: { value: 'New name' } });
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    await act(async () => {});
    expect(onResult).toHaveBeenLastCalledWith('New name');

    fireEvent.click(screen.getByRole('button', { name: 'open-prompt' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await act(async () => {});
    expect(onResult).toHaveBeenLastCalledWith(null);
  });

  it('alert resolves on OK', async () => {
    const onResult = vi.fn();
    render(
      <DialogProvider>
        <DialogHarness onResult={onResult} />
      </DialogProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'open-alert' }));
    expect(screen.getByRole('alertdialog', { name: 'Heads up' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    await act(async () => {});
    expect(onResult).toHaveBeenCalledWith('alert-done');
  });

  it('queues dialogs one at a time', async () => {
    const onResult = vi.fn();
    render(
      <DialogProvider>
        <DialogHarness onResult={onResult} />
      </DialogProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'open-confirm' }));
    fireEvent.click(screen.getByRole('button', { name: 'open-alert' }));
    // Only the first dialog is visible; the alert waits its turn.
    expect(screen.getByRole('dialog', { name: 'Delete this tag?' })).toBeTruthy();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await act(async () => {});
    expect(screen.getByRole('alertdialog', { name: 'Heads up' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    await act(async () => {});
    expect(onResult).toHaveBeenCalledWith('alert-done');
  });

  it('fails safe without a provider: confirm=false, prompt=null', async () => {
    const onResult = vi.fn();
    render(<DialogHarness onResult={onResult} />);
    fireEvent.click(screen.getByRole('button', { name: 'open-confirm' }));
    await act(async () => {});
    expect(onResult).toHaveBeenLastCalledWith(false);
    fireEvent.click(screen.getByRole('button', { name: 'open-prompt' }));
    await act(async () => {});
    expect(onResult).toHaveBeenLastCalledWith(null);
  });
});

function ToastHarness({ onUndo }: { onUndo: () => void }) {
  const { toast } = useToast();
  return (
    <div>
      <button type="button" onClick={() => toast('success', 'Sample renamed', { action: { label: 'Undo', onClick: onUndo } })}>
        toast-undo
      </button>
      <button type="button" onClick={() => toast('info', 'Plain toast')}>
        toast-plain
      </button>
    </div>
  );
}

describe('toast pause + undo', () => {
  it('undo action fires and dismisses the toast', async () => {
    const onUndo = vi.fn();
    render(
      <ToastProvider>
        <ToastHarness onUndo={onUndo} />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'toast-undo' }));
    expect(screen.getByText('Sample renamed')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await act(async () => {});
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Sample renamed')).toBeNull();
  });

  it('auto-dismiss pauses on hover and resumes on leave', () => {
    vi.useFakeTimers();
    render(
      <ToastProvider>
        <ToastHarness onUndo={() => {}} />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'toast-plain' }));
    const toastEl = screen.getByText('Plain toast').closest('[role="status"]') as HTMLElement;
    expect(toastEl).toBeTruthy();

    // Hover at 1s in: the remaining 3s must not elapse while hovered.
    act(() => vi.advanceTimersByTime(1000));
    fireEvent.mouseEnter(toastEl);
    expect(toastEl.dataset.paused).toBe('true');
    act(() => vi.advanceTimersByTime(10_000));
    expect(screen.getByText('Plain toast')).toBeTruthy();

    // Leave: resumes with the remaining time, then dismisses.
    fireEvent.mouseLeave(toastEl);
    act(() => vi.advanceTimersByTime(2999));
    expect(screen.getByText('Plain toast')).toBeTruthy();
    act(() => vi.advanceTimersByTime(2));
    expect(screen.queryByText('Plain toast')).toBeNull();
  });

  it('action toasts live longer (8s) so Undo is reachable', () => {
    vi.useFakeTimers();
    render(
      <ToastProvider>
        <ToastHarness onUndo={() => {}} />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'toast-undo' }));
    act(() => vi.advanceTimersByTime(4000));
    expect(screen.getByText('Sample renamed')).toBeTruthy();
    act(() => vi.advanceTimersByTime(4001));
    expect(screen.queryByText('Sample renamed')).toBeNull();
  });
});

describe('shell skeletons are never blank', () => {
  it('shell variant announces loading and paints the frame', () => {
    const { container } = render(<ShellSkeleton variant="shell" />);
    const status = screen.getByRole('status', { name: 'Loading Stone AIO…' });
    expect(status.getAttribute('aria-busy')).toBe('true');
    expect(container.querySelectorAll('.skeleton').length).toBeGreaterThan(10);
  });

  it('public + content variants announce loading', () => {
    render(<ShellSkeleton variant="public" />);
    expect(screen.getByRole('status', { name: 'Loading Stone AIO…' })).toBeTruthy();
    render(<ContentSkeleton />);
    expect(screen.getByRole('status', { name: 'Loading page…' })).toBeTruthy();
  });
});
