/**
 * Mock Data for Home Services
 *
 * Time slot templates for service scheduling.
 */

// Morning service windows (8 AM - 12 PM)
export const MORNING_SLOTS = [
  { time: '08:00', display: '8:00 AM' },
  { time: '09:00', display: '9:00 AM' },
  { time: '10:00', display: '10:00 AM' },
  { time: '11:00', display: '11:00 AM' },
];

// Afternoon service windows (1 PM - 5 PM)
export const AFTERNOON_SLOTS = [
  { time: '13:00', display: '1:00 PM' },
  { time: '14:00', display: '2:00 PM' },
  { time: '15:00', display: '3:00 PM' },
  { time: '16:00', display: '4:00 PM' },
];

// All available time slots
export const ALL_SLOTS = [...MORNING_SLOTS, ...AFTERNOON_SLOTS];

// Service visit duration in minutes
export const SERVICE_DURATION_MINUTES = 60;

// Maximum days ahead for scheduling
export const MAX_DAYS_AHEAD = 30;
