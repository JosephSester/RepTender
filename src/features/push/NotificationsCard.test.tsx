import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLiveQuery } from 'dexie-react-hooks';
import { NotificationsCard } from './NotificationsCard';
import { BLOCKED_TEXT } from './pushActions';
import { resetDb } from '../../db/db';
import { getSettings, updateSettings } from '../../db/settings';
import { mockPush, mockPushServer, TEST_ENDPOINT, unmockPush } from '../../test/push';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const DEVICE = '0123456789abcdef0123456789abcdef';

/** The card with live settings, as SettingsScreen renders it. */
function Harness() {
  const settings = useLiveQuery(() => getSettings(), []);
  return settings ? <NotificationsCard settings={settings} /> : null;
}

beforeEach(async () => {
  await resetDb();
});

afterEach(() => {
  delete (navigator as { userAgent?: string }).userAgent;
  delete (navigator as { standalone?: boolean }).standalone;
  unmockPush();
  vi.restoreAllMocks();
});

describe('where push is not available', () => {
  it('explains the browser cannot do it', async () => {
    render(<Harness />);
    expect(await screen.findByText(/This browser can't show notifications from RepTender/)).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('on an iPhone in Safari, explains the Home Screen app is needed', async () => {
    Object.defineProperty(navigator, 'userAgent', { value: IPHONE, configurable: true });
    mockPush();
    render(<Harness />);
    expect(await screen.findByText(/only work in the RepTender app on your Home Screen/)).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

describe('turning on', () => {
  it('asks permission, subscribes, registers this phone and shows On', async () => {
    const push = mockPush();
    const server = mockPushServer();
    render(<Harness />);
    await userEvent.click(await screen.findByRole('button', { name: 'Turn on notifications' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Notifications are on.');
    expect(await screen.findByText(/This phone gets feeding, care and vet reminders for the next 14 days/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send a test notification' })).toBeEnabled();
    expect(push.requestPermission).toHaveBeenCalledTimes(1);

    const settings = await getSettings();
    expect(settings.pushEnabled).toBe(true);
    expect(settings.pushDeviceId).toMatch(/^[0-9a-f]{32}$/);
    expect(server.calls).toEqual([
      { method: 'GET', path: '/api/vapid-public-key' },
      {
        method: 'PUT',
        path: `/api/devices/${settings.pushDeviceId}`,
        body: { subscription: expect.objectContaining({ endpoint: TEST_ENDPOINT }), reminders: [], tz: expect.any(String) },
      },
    ]);
  });

  it('keeps the device id from before', async () => {
    await updateSettings({ pushDeviceId: DEVICE, pushEnabled: false });
    mockPush();
    const server = mockPushServer();
    render(<Harness />);
    await userEvent.click(await screen.findByRole('button', { name: 'Turn on notifications' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Notifications are on.');
    expect(server.calls[1].path).toBe(`/api/devices/${DEVICE}`);
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Turn off notifications' })).toBeEnabled());
  });

  it('keeps a new device id even when registering fails, and reuses it on the next try', async () => {
    mockPush();
    const failing = mockPushServer({ PUT: 503 });
    render(<Harness />);
    await userEvent.click(await screen.findByRole('button', { name: 'Turn on notifications' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('(503)');
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Turn on notifications' })).toBeEnabled());
    const saved = await getSettings();
    expect(saved.pushDeviceId).toMatch(/^[0-9a-f]{32}$/);
    expect(saved.pushEnabled).toBeUndefined();
    expect(failing.calls[1].path).toBe(`/api/devices/${saved.pushDeviceId}`);
    const server = mockPushServer();
    await userEvent.click(screen.getByRole('button', { name: 'Turn on notifications' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Notifications are on.');
    expect(server.calls[1].path).toBe(`/api/devices/${saved.pushDeviceId}`);
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Turn off notifications' })).toBeEnabled());
  });

  it('shows how to unblock when permission is denied, and changes nothing', async () => {
    mockPush({ answer: 'denied' });
    const server = mockPushServer();
    render(<Harness />);
    await userEvent.click(await screen.findByRole('button', { name: 'Turn on notifications' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(BLOCKED_TEXT);
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Turn on notifications' })).toBeEnabled());
    expect(server.calls).toEqual([]);
    expect((await getSettings()).pushEnabled).toBeUndefined();
  });

  it('says so when the reminder server cannot be reached', async () => {
    mockPush();
    mockPushServer({ GET: 0 });
    render(<Harness />);
    await userEvent.click(await screen.findByRole('button', { name: 'Turn on notifications' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't reach the reminder server.");
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Turn on notifications' })).toBeEnabled());
    expect((await getSettings()).pushEnabled).toBeUndefined();
  });

  it('ignores a second tap while the first is running', async () => {
    const push = mockPush();
    mockPushServer();
    render(<Harness />);
    const button = await screen.findByRole('button', { name: 'Turn on notifications' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(await screen.findByRole('status')).toHaveTextContent('Notifications are on.');
    expect(push.requestPermission).toHaveBeenCalledTimes(1);
    expect(push.pushManager.subscribe).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Turn off notifications' })).toBeEnabled());
  });

  it('shows the blocked help before the tap when notifications are blocked', async () => {
    mockPush({ permission: 'denied', answer: 'denied' });
    render(<Harness />);
    expect(await screen.findByText(BLOCKED_TEXT)).toBeInTheDocument();
  });
});

describe('when on', () => {
  beforeEach(async () => {
    await updateSettings({ pushDeviceId: DEVICE, pushEnabled: true });
  });

  it('sends a test notification through the server', async () => {
    mockPush({ permission: 'granted', subscribed: true });
    const server = mockPushServer();
    render(<Harness />);
    await userEvent.click(await screen.findByRole('button', { name: 'Send a test notification' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Test sent. It should arrive in a few seconds.');
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Send a test notification' })).toBeEnabled());
    expect(server.calls).toEqual([{ method: 'POST', path: `/api/devices/${DEVICE}/test` }]);
  });

  it('explains what to do when the server no longer knows this phone', async () => {
    mockPush({ permission: 'granted', subscribed: true });
    mockPushServer({ POST: 410 });
    render(<Harness />);
    await userEvent.click(await screen.findByRole('button', { name: 'Send a test notification' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("The reminder server doesn't know this phone any more.");
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Send a test notification' })).toBeEnabled());
  });

  it('turns off: unsubscribes, tells the server and shows Off', async () => {
    const push = mockPush({ permission: 'granted', subscribed: true });
    const subscription = push.state.subscription!;
    const server = mockPushServer();
    render(<Harness />);
    await userEvent.click(await screen.findByRole('button', { name: 'Turn off notifications' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Notifications are off for this phone.');
    expect(await screen.findByRole('button', { name: 'Turn on notifications' })).toBeEnabled();
    expect(subscription.unsubscribe).toHaveBeenCalled();
    expect(server.calls).toEqual([{ method: 'DELETE', path: `/api/devices/${DEVICE}` }]);
    expect(await getSettings()).toMatchObject({ pushEnabled: false, pushDeviceId: DEVICE });
  });

  it('turns off even when the server cannot be reached', async () => {
    mockPush({ permission: 'granted', subscribed: true });
    mockPushServer({ DELETE: 0 });
    render(<Harness />);
    await userEvent.click(await screen.findByRole('button', { name: 'Turn off notifications' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Notifications are off for this phone.');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Turn on notifications' })).toBeEnabled());
  });

  it('shows Off when the phone lost its subscription (blocked in the phone settings)', async () => {
    mockPush({ permission: 'denied' });
    render(<Harness />);
    expect(await screen.findByRole('button', { name: 'Turn on notifications' })).toBeInTheDocument();
    expect(screen.getByText(BLOCKED_TEXT)).toBeInTheDocument();
  });
});
