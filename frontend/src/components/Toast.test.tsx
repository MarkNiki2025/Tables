import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nextProvider } from 'react-i18next';
import { i18n } from '@i18n';
import { ToastProvider, useToast } from './Toast';

function Shows({ onClose }: { onClose: () => void }) {
  const show = useToast();
  return (
    <>
      <button
        type="button"
        onClick={() =>
          show('Перше', { label: 'Дія', onSelect: () => {} }, { key: 'joined', onClose })
        }
      >
        перше
      </button>
      <button
        type="button"
        onClick={() =>
          show('Друге', { label: 'Дія', onSelect: () => {} }, { key: 'joined', onClose })
        }
      >
        друге
      </button>
    </>
  );
}

function renderToasts() {
  const onClose = vi.fn();
  render(
    <I18nextProvider i18n={i18n}>
      <ToastProvider>
        <Shows onClose={onClose} />
      </ToastProvider>
    </I18nextProvider>,
  );
  return { onClose };
}

const notices = () => screen.queryAllByRole('listitem');

describe('notices', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('updates a notice shown under the same key and restarts its timer', () => {
    renderToasts();

    fireEvent.click(screen.getByText('перше'));
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    fireEvent.click(screen.getByText('друге'));
    expect(notices()).toHaveLength(1);
    act(() => {
      vi.advanceTimersByTime(10_000);
    });

    expect(notices()).toHaveLength(1);
    expect(notices()[0]?.textContent).toContain('Друге');
    act(() => {
      vi.advanceTimersByTime(6_000);
    });
    expect(notices()).toHaveLength(0);
  });

  it('keeps a notice while it has focus or the pointer and closes it after', () => {
    const { onClose } = renderToasts();
    fireEvent.click(screen.getByText('перше'));
    const notice = notices()[0]!;

    fireEvent.focus(screen.getByRole('button', { name: 'Дія' }));
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(notices()).toHaveLength(1);

    fireEvent.blur(screen.getByRole('button', { name: 'Дія' }));
    fireEvent.mouseEnter(notice);
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(notices()).toHaveLength(1);

    fireEvent.mouseLeave(notice);
    act(() => {
      vi.advanceTimersByTime(15_000);
    });
    expect(notices()).toHaveLength(0);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('closes with its close button or Esc', () => {
    const { onClose } = renderToasts();

    fireEvent.click(screen.getByText('перше'));
    fireEvent.click(screen.getByRole('button', { name: 'Закрити' }));
    expect(notices()).toHaveLength(0);

    fireEvent.click(screen.getByText('перше'));
    fireEvent.keyDown(screen.getByRole('button', { name: 'Дія' }), { key: 'Escape' });
    expect(notices()).toHaveLength(0);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('announces a notice once after it stops changing', () => {
    renderToasts();
    const announced = () => document.querySelector('[data-toast-announcer]')?.textContent;

    fireEvent.click(screen.getByText('перше'));
    fireEvent.click(screen.getByText('друге'));
    expect(announced()).toBe('');

    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(announced()).toBe('Друге');
  });
});
