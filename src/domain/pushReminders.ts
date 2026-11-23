import { addDays, differenceInCalendarDays, format, isValid, subDays, subHours, subMinutes } from 'date-fns';
import type { Pet, VetVisit } from './types';
import { atTime } from './dates';
import { nextFeedingDue } from './feeding';
import { careNextDue } from './care';
import { careEvent, feedingEvent, vetEvent } from './reminders';
import type { CareSource, FeedingSource } from './schedule';

/** One notification for the push server to send at `at` (ISO). The id is stable per occurrence, so a re-sync never repeats one. */
export interface PushReminder {
  id: string;
  at: string;
  title: string;
  body: string;
  /** Where a tap on the notification opens the app (a hash route). */
  url: string;
}

/** An active pet and its vet visits (for their next appointments). */
export interface VetSource {
  pet: Pick<Pet, 'id' | 'name'>;
  visits: readonly VetVisit[];
}

/** How far ahead the phone hands reminders to the server. */
export const PUSH_WINDOW_DAYS = 14;
/** A reminder that just passed stays in the list this long, so a re-sync can't remove it before the server's 60 s tick sends it. */
export const PUSH_GRACE_MINUTES = 10;
/** The server takes at most 200; the phone sends the earliest 100. */
export const MAX_PUSH_REMINDERS = 100;
/** The one "N is 1 day late" follow-up goes out the morning after the due day. */
export const LATE_REMINDER_TIME = '09:00';
/** A vet appointment is reminded the evening before, and again 2 hours before. */
export const VET_EVENING_TIME = '18:00';
export const VET_HOURS_BEFORE = 2;

/** The server's limits (server/src/validate.js): longer text is cut, odd characters in ids are replaced. */
const MAX_TITLE = 120;
const MAX_BODY = 240;
const SAFE_ID = /^[A-Za-z0-9_-]{1,60}$/;
const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);
const idPart = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 60);
/** A hash route to `path`, or Home when an (imported) id can't be part of one. */
const route = (id: string, path: string) => (SAFE_ID.test(id) ? `#/pets/${id}${path}` : '#/');

/**
 * Push plan, reminder content: every reminder from now (minus the grace) to PUSH_WINDOW_DAYS ahead, sorted by time.
 * - Feeding: "Feed Noodle · 1 Pinky mouse" at the next due time, plus "Noodle is 1 day late" at 09:00 the next morning.
 *   Both drop out once a feeding is logged, because the list is rebuilt from the new due date.
 * - Care task: each occurrence in the window (its time of day, or 09:00), assuming it is done on its due day.
 * - Vet appointment: 18:00 the day before, and 2 hours before.
 * Pets that were never fed have no due time, so they get no feeding reminder.
 */
export function buildPushReminders(
  feedings: readonly FeedingSource[],
  care: readonly CareSource[],
  vets: readonly VetSource[],
  now: Date,
): PushReminder[] {
  const from = subMinutes(now, PUSH_GRACE_MINUTES).getTime();
  const until = addDays(now, PUSH_WINDOW_DAYS).getTime();
  const out = new Map<string, PushReminder>();
  const add = (kind: string, key: string, at: Date, title: string, body: string, url: string) => {
    if (!isValid(at) || at.getTime() <= from || at.getTime() > until) return;
    const iso = at.toISOString();
    const id = `${kind}:${key}:${iso}`;
    out.set(id, { id, at: iso, title: clip(title, MAX_TITLE), body: clip(body, MAX_BODY), url });
  };

  for (const { pet, feedings: list } of feedings) {
    const due = nextFeedingDue(pet, list);
    if (!due || !isValid(due)) continue;
    const { title } = feedingEvent(pet, due);
    const url = route(pet.id, '');
    add('feed', idPart(pet.id), due, title, 'Tap to log the feeding.', url);
    add('late', idPart(pet.id), atTime(addDays(due, 1), LATE_REMINDER_TIME), `${pet.name} is 1 day late`, `${title} was due yesterday.`, url);
  }

  for (const { task, pet, completions } of care) {
    const due = careNextDue(task, completions);
    if (!isValid(due) || task.intervalDays < 1) continue;
    // Late tasks: skip whole intervals up to the window, then every occurrence inside it.
    const behind = Math.max(0, differenceInCalendarDays(new Date(from), due));
    let day = addDays(due, Math.floor(behind / task.intervalDays) * task.intervalDays);
    for (let i = 0; i <= PUSH_WINDOW_DAYS + 1 && isValid(day); i++, day = addDays(day, task.intervalDays)) {
      const event = careEvent(task, pet?.name, day);
      if (event.start.getTime() > until) break;
      add('care', idPart(task.id), event.start, event.title, 'Tap to tick it off on the Schedule.', '#/schedule');
    }
  }

  for (const { pet, visits } of vets) {
    for (const visit of visits) {
      const event = vetEvent(pet.name, visit);
      if (!event || event.start.getTime() <= from) continue;
      const when = `${format(event.start, 'h:mm a')}${event.location ? ` at ${event.location}` : ''}`;
      const url = route(pet.id, '/vet');
      const key = `${idPart(pet.id)}:${event.start.toISOString()}`; // two visits naming the same appointment remind once
      add('vet-eve', key, atTime(subDays(event.start, 1), VET_EVENING_TIME), `Vet tomorrow · ${pet.name}`, when, url);
      add('vet-soon', key, subHours(event.start, VET_HOURS_BEFORE), `Vet in ${VET_HOURS_BEFORE} hours · ${pet.name}`, when, url);
    }
  }

  return [...out.values()]
    .sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id))
    .slice(0, MAX_PUSH_REMINDERS);
}
