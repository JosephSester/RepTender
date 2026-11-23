import { afterEach, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import NotificationOpen, { openRoute } from './NotificationOpen';
import { mockPush, unmockPush } from '../../test/push';

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

afterEach(() => {
  unmockPush();
  vi.restoreAllMocks();
});

it('reads only reptender-open messages with an app route', () => {
  expect(openRoute({ type: 'reptender-open', url: '#/pets/p1' })).toBe('/pets/p1');
  expect(openRoute({ type: 'reptender-open', url: '#/' })).toBe('/');
  expect(openRoute({ type: 'reptender-open', url: 'https://evil.example/' })).toBeUndefined();
  expect(openRoute({ type: 'reptender-open', url: '#/pets/<x>' })).toBeUndefined();
  expect(openRoute({ type: 'other', url: '#/pets/p1' })).toBeUndefined();
  expect(openRoute('#/pets/p1')).toBeUndefined();
  expect(openRoute(null)).toBeUndefined();
});

it("opens the tapped reminder's screen", () => {
  const push = mockPush();
  const { unmount } = render(
    <MemoryRouter initialEntries={['/settings']}>
      <NotificationOpen />
      <Where />
    </MemoryRouter>,
  );
  expect(push.serviceWorker.startMessages).toHaveBeenCalled();
  act(() => push.postFromWorker({ type: 'reptender-open', url: '#/pets/p1/vet' }));
  expect(screen.getByTestId('where')).toHaveTextContent('/pets/p1/vet');
  act(() => push.postFromWorker({ type: 'something-else', url: '#/schedule' }));
  expect(screen.getByTestId('where')).toHaveTextContent('/pets/p1/vet');
  unmount();
  expect(push.listeners.size).toBe(0);
});

it('renders nothing and does nothing without service workers', () => {
  render(
    <MemoryRouter>
      <NotificationOpen />
      <Where />
    </MemoryRouter>,
  );
  expect(screen.getByTestId('where')).toHaveTextContent('/');
});
