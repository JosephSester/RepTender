import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import PushSync from './PushSync';
import { resetDb } from '../../db/db';
import { updateSettings } from '../../db/settings';
import { createPet } from '../../db/pets';
import { logFeeding } from '../../db/feedings';
import { createVetVisit } from '../../db/vetVisits';
import { turnOnPush } from './pushActions';
import { mockPush, mockPushServer, TEST_ENDPOINT, unmockPush, type ServerCall } from '../../test/push';

const now = new Date(2026, 10, 22, 12, 0);
const DEVICE = '0123456789abcdef0123456789abcdef';
const iso = (d: number, h: number) => new Date(2026, 10, d, h, 0).toISOString();
const pause = (ms = 50) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
const titles = (call: ServerCall) => (call.body as { reminders: { title: string; at: string }[] }).reminders.map((r) => [r.at, r.title]);

let noodleId: string;

beforeEach(async () => {
  await resetDb();
  const noodle = await createPet({ name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 7, usualFoodItem: 'Pinky mouse' });
  noodleId = noodle.id;
  await logFeeding({ petId: noodle.id, at: iso(17, 18), foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate' });
});

afterEach(() => {
  unmockPush();
  vi.restoreAllMocks();
});

async function turnedOn() {
  await updateSettings({ pushDeviceId: DEVICE, pushEnabled: true });
  mockPush({ permission: 'granted', subscribed: true });
  return mockPushServer();
}

it('sends the subscription and the next 14 days of reminders once', async () => {
  const server = await turnedOn();
  await createVetVisit({ petId: noodleId, date: '2026-11-01', nextAppointment: iso(30, 10), clinic: 'Exotic Vets' });
  render(<PushSync now={now} delayMs={0} />);
  await vi.waitFor(() => expect(server.calls).toHaveLength(1));
  expect(server.calls[0]).toMatchObject({
    method: 'PUT',
    path: `/api/devices/${DEVICE}`,
    body: { subscription: { endpoint: TEST_ENDPOINT }, tz: expect.any(String) },
  });
  expect(titles(server.calls[0])).toEqual([
    [iso(24, 18), 'Feed Noodle · 1 Pinky mouse'],
    [iso(25, 9), 'Noodle is 1 day late'],
    [iso(29, 18), 'Vet tomorrow · Noodle'],
    [iso(30, 8), 'Vet in 2 hours · Noodle'],
  ]);
  await pause();
  expect(server.calls).toHaveLength(1); // nothing changed: no second request
});

it('sends the new list after a feeding is logged', async () => {
  const server = await turnedOn();
  render(<PushSync now={now} delayMs={0} />);
  await vi.waitFor(() => expect(server.calls).toHaveLength(1));
  await logFeeding({ petId: noodleId, at: iso(22, 11), foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate' });
  await vi.waitFor(() => expect(server.calls).toHaveLength(2));
  expect(titles(server.calls[1])).toEqual([
    [iso(29, 18), 'Feed Noodle · 1 Pinky mouse'],
    [iso(30, 9), 'Noodle is 1 day late'],
  ]);
});

it('sends again when the app comes back to the foreground', async () => {
  const server = await turnedOn();
  render(<PushSync now={now} delayMs={0} />);
  await vi.waitFor(() => expect(server.calls).toHaveLength(1));
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await vi.waitFor(() => expect(server.calls).toHaveLength(2));
  expect(server.calls[1].body).toEqual(server.calls[0].body);
});

it('tries again when the phone goes back online after a failed send', async () => {
  await updateSettings({ pushDeviceId: DEVICE, pushEnabled: true });
  mockPush({ permission: 'granted', subscribed: true });
  const server = mockPushServer({ PUT: 0 });
  render(<PushSync now={now} delayMs={0} />);
  await vi.waitFor(() => expect(server.fetchMock).toHaveBeenCalledTimes(1));
  const ok = mockPushServer();
  act(() => {
    window.dispatchEvent(new Event('online'));
  });
  await vi.waitFor(() => expect(ok.calls).toHaveLength(1));
});

it('tries a failed send again a little later while the app stays open', async () => {
  await updateSettings({ pushDeviceId: DEVICE, pushEnabled: true });
  mockPush({ permission: 'granted', subscribed: true });
  const failing = mockPushServer({ PUT: 503 });
  render(<PushSync now={now} delayMs={0} retryMs={150} />);
  await vi.waitFor(() => expect(failing.calls.length).toBeGreaterThanOrEqual(1));
  const ok = mockPushServer();
  await vi.waitFor(() => expect(ok.calls).toHaveLength(1), { timeout: 3000 });
  await pause(400);
  expect(ok.calls).toHaveLength(1); // sent: no more retries
});

it('waits for the delay after a burst of changes and sends once', async () => {
  const server = await turnedOn();
  render(<PushSync now={now} delayMs={80} />);
  await vi.waitFor(() => expect(server.calls).toHaveLength(1));
  await logFeeding({ petId: noodleId, at: iso(22, 10), foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate' });
  await logFeeding({ petId: noodleId, at: iso(22, 11), foodItem: 'Pinky mouse', quantity: 1, outcome: 'ate' });
  await pause(30);
  expect(server.calls).toHaveLength(1);
  await vi.waitFor(() => expect(server.calls).toHaveLength(2));
  await pause(150);
  expect(server.calls).toHaveLength(2);
});

it('does nothing while notifications are off or the subscription is gone', async () => {
  await updateSettings({ pushDeviceId: DEVICE, pushEnabled: false });
  mockPush({ permission: 'granted', subscribed: true });
  const server = mockPushServer();
  const { unmount } = render(<PushSync now={now} delayMs={0} />);
  await pause();
  expect(server.calls).toEqual([]);
  unmount();

  unmockPush();
  await updateSettings({ pushEnabled: true });
  const push = mockPush({ permission: 'denied' });
  const again = mockPushServer();
  render(<PushSync now={now} delayMs={0} />);
  await vi.waitFor(() => expect(push.pushManager.getSubscription).toHaveBeenCalled());
  await pause();
  expect(again.calls).toEqual([]);
});

it('sends the full list when notifications are turned on again after the phone settings dropped them', async () => {
  await updateSettings({ pushDeviceId: DEVICE, pushEnabled: true }); // still "on", but no subscription any more
  const push = mockPush({ permission: 'granted' });
  const server = mockPushServer();
  render(<PushSync now={now} delayMs={0} />);
  await vi.waitFor(() => expect(push.pushManager.getSubscription).toHaveBeenCalled());
  await pause();
  expect(server.calls).toEqual([]);
  await act(() => turnOnPush());
  const puts = () => server.calls.filter((c) => c.method === 'PUT');
  await vi.waitFor(() => expect(puts().length).toBeGreaterThanOrEqual(1), { timeout: 5000 });
  expect((puts()[0].body as { reminders: unknown[] }).reminders).toEqual([]); // registering
  await vi.waitFor(() => expect(puts()).toHaveLength(2), { timeout: 5000 });
  expect(titles(puts()[1])).toEqual([
    [iso(24, 18), 'Feed Noodle · 1 Pinky mouse'],
    [iso(25, 9), 'Noodle is 1 day late'],
  ]);
  await pause();
  expect(puts()).toHaveLength(2);
});
