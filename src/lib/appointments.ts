/**
 * Calendar appointment save — the single place the calendar page writes an
 * appointment to the server.
 *
 * This deliberately throws on a failed POST/PUT. An earlier version caught
 * the failure inside the mutation and returned a local-only id
 * (`apt-local-*`), so the page toasted "Appointment scheduled" and showed a
 * phantom appointment for a save the server never saw. A failed save must
 * reach the mutation's onError (honest error toast, nothing added locally),
 * never masquerade as a success.
 *
 * The create fallback (`apt-${Date.now()}`) only runs when the POST
 * succeeded (2xx) but returned no body: the appointment IS saved
 * server-side, and the list refetches right after, so the stand-in id is
 * replaced by the real record on the next render.
 */
import { apiClient } from './apiClient';
import type { Appointment } from '../types/business';

export async function saveAppointment(payload: any): Promise<Appointment> {
  const isEdit = Boolean(payload.id);
  if (isEdit) {
    const { data } = await apiClient.put(`/business/appointments/${payload.id}`, payload);
    return data || payload;
  }
  const { data } = await apiClient.post('/business/appointments', payload);
  return data || { ...payload, id: `apt-${Date.now()}` };
}

/**
 * Delete an appointment — throws on failure (Tranche A fix 19).
 *
 * The calendar page's delete mutation used to catch the DELETE error inside
 * mutationFn ("ignore delete failure in optimistic cleanup") and return the
 * id anyway, so onSuccess always ran: the appointment vanished from the
 * local lists and "Appointment deleted" toasted for a delete the server
 * never performed. A failed delete must reach the mutation's onError
 * (honest error toast, appointment stays listed), never masquerade as a
 * success. Same rule as saveAppointment above.
 */
export async function deleteAppointment(id: string): Promise<string> {
  await apiClient.delete(`/business/appointments/${id}`);
  return id;
}

/**
 * Merge the calendar page's local overlays with the server list.
 *
 * The page keeps `createdEvents` (saved this session), `editedEvents`
 * (in-place edits), and `deletedEventIds` on top of the server list.
 * On create, onSuccess adds the saved record to createdEvents AND
 * invalidates the appointments query — so after the refetch the same
 * record (same id) exists in both lists. Concatenating them rendered
 * every newly created meeting twice until reload (Jack, 2026-12-18).
 *
 * Rule: the server list is authoritative. A created record shows only
 * until the server list contains its id; edits overlay either copy;
 * deleted ids are filtered; every id appears at most once.
 */
export function mergeCalendarAppointments(
  serverAppointments: Appointment[],
  createdEvents: Appointment[],
  editedEvents: Record<string, Appointment>,
  deletedEventIds: string[],
): Appointment[] {
  const deletedSet = new Set(deletedEventIds);
  const serverIds = new Set(serverAppointments.map((apt) => apt.id));
  const applyEdit = (apt: Appointment) =>
    editedEvents[apt.id] ? { ...apt, ...editedEvents[apt.id] } : apt;

  const seenCreated = new Set<string>();
  const updatedCreated = createdEvents
    .filter((apt) => {
      if (deletedSet.has(apt.id) || serverIds.has(apt.id) || seenCreated.has(apt.id)) return false;
      seenCreated.add(apt.id);
      return true;
    })
    .map(applyEdit);

  const seenBase = new Set<string>();
  const updatedBase = serverAppointments
    .filter((apt) => {
      if (deletedSet.has(apt.id) || seenBase.has(apt.id)) return false;
      seenBase.add(apt.id);
      return true;
    })
    .map(applyEdit);

  return [...updatedCreated, ...updatedBase];
}
