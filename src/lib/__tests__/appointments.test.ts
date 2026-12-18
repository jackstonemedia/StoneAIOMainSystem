/**
 * Calendar appointment save — Tier 2 follow-ups (Fix B).
 * A failed POST/PUT must throw so the mutation's onError fires (honest
 * error toast, nothing added). It must never return a local-only id for a
 * save the server never saw.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockApiClient = vi.hoisted(() => ({
  post: vi.fn(),
  put: vi.fn(),
  delete: vi.fn(),
}));

vi.mock('../apiClient', () => ({ apiClient: mockApiClient }));

import { saveAppointment, deleteAppointment, mergeCalendarAppointments } from '../appointments';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('saveAppointment', () => {
  it('create returns the server record', async () => {
    mockApiClient.post.mockResolvedValueOnce({ data: { id: 'apt_1', title: 'Intro call' } });
    const saved = await saveAppointment({ title: 'Intro call' });
    expect(saved).toEqual({ id: 'apt_1', title: 'Intro call' });
    expect(mockApiClient.post).toHaveBeenCalledWith('/business/appointments', { title: 'Intro call' });
  });

  it('edit PUTs to the appointment id and returns the server record', async () => {
    mockApiClient.put.mockResolvedValueOnce({ data: { id: 'apt_1', title: 'Moved' } });
    const saved = await saveAppointment({ id: 'apt_1', title: 'Moved' });
    expect(saved).toEqual({ id: 'apt_1', title: 'Moved' });
    expect(mockApiClient.put).toHaveBeenCalledWith('/business/appointments/apt_1', { id: 'apt_1', title: 'Moved' });
  });

  it('a failed create throws — no local id, no swallowed error', async () => {
    mockApiClient.post.mockRejectedValueOnce(new Error('Request failed with status code 500'));
    await expect(saveAppointment({ title: 'Intro call' })).rejects.toThrow('500');
  });

  it('a failed edit throws and the original is untouched by this function', async () => {
    mockApiClient.put.mockRejectedValueOnce(new Error('Request failed with status code 500'));
    await expect(saveAppointment({ id: 'apt_1', title: 'Moved' })).rejects.toThrow('500');
  });

  it('a successful create with no body still returns a stand-in id (server saved it)', async () => {
    mockApiClient.post.mockResolvedValueOnce({ data: null });
    const saved = await saveAppointment({ title: 'Intro call' });
    expect(saved.id).toMatch(/^apt-/);
    expect(saved.title).toBe('Intro call');
  });
});

describe('deleteAppointment (Tranche A fix 19)', () => {
  it('a successful delete returns the id', async () => {
    mockApiClient.delete.mockResolvedValueOnce({ data: { success: true } });
    await expect(deleteAppointment('apt_1')).resolves.toBe('apt_1');
    expect(mockApiClient.delete).toHaveBeenCalledWith('/business/appointments/apt_1');
  });

  it('a failed delete throws — the page must NOT remove the appointment or toast success', async () => {
    mockApiClient.delete.mockRejectedValueOnce(new Error('Request failed with status code 500'));
    await expect(deleteAppointment('apt_1')).rejects.toThrow('500');
  });
});

describe('mergeCalendarAppointments (meeting double-book display, 2026-12-18)', () => {
  const apt = (id: string, title = 'Meeting') => ({ id, title }) as any;

  it('a just-created meeting present in BOTH createdEvents and the refetched server list renders once', () => {
    const saved = apt('apt_1');
    const merged = mergeCalendarAppointments([saved], [saved], {}, []);
    expect(merged).toHaveLength(1);
    expect(merged[0].id).toBe('apt_1');
  });

  it('a created meeting not yet on the server still shows immediately', () => {
    const merged = mergeCalendarAppointments([apt('apt_old')], [apt('apt_new')], {}, []);
    expect(merged.map((a: any) => a.id)).toEqual(['apt_new', 'apt_old']);
  });

  it('edits overlay the server copy and deleted ids are filtered from both lists', () => {
    const merged = mergeCalendarAppointments(
      [apt('apt_1', 'Old title'), apt('apt_2')],
      [apt('apt_1', 'Old title'), apt('apt_3')],
      { apt_1: apt('apt_1', 'New title') },
      ['apt_2', 'apt_3'],
    );
    expect(merged).toHaveLength(1);
    expect(merged[0].title).toBe('New title');
  });

  it('duplicate ids inside either list collapse to one', () => {
    const merged = mergeCalendarAppointments(
      [apt('apt_1'), apt('apt_1')],
      [apt('apt_2'), apt('apt_2')],
      {},
      [],
    );
    expect(merged.map((a: any) => a.id)).toEqual(['apt_2', 'apt_1']);
  });
});
