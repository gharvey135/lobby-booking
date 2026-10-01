import { createLiveClient } from './tablelist.js';
import { createMockClient } from './mock.js';

// Mock unless explicitly live, so a missing setting can never touch the real account.
export const mode = () => (process.env.TABLELIST_MODE === 'live' ? 'live' : 'mock');

export function getClient() {
  if (mode() === 'mock') return createMockClient();
  return createLiveClient({
    apiKey: process.env.TABLELIST_API_KEY,
    venueId: process.env.TABLELIST_VENUE_ID,
  });
}
