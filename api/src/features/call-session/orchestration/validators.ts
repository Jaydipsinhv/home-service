/**
 * Field Validators
 *
 * Per-field validation with retry tracking.
 * All validation happens in backend code - the LLM never validates.
 *
 * RULES:
 * - Phone: Require exactly 10 digits
 * - Name: Non-empty, reject placeholders
 * - Address: Minimum length, must contain a number
 * - If retryCount > 2: trigger escalation or simplify
 *
 * Domain: Home Services (Electrician job booking)
 */

import { ValidationResult, OrchestrationState } from './types.js';

// ============================================
// Constants
// ============================================

/** Maximum retries before escalation */
export const MAX_RETRIES_BEFORE_ESCALATION = 3;

/** Maximum retries before simplifying question */
export const MAX_RETRIES_BEFORE_SIMPLIFY = 2;

/** Placeholder names to reject */
const PLACEHOLDER_NAMES = new Set([
  'doe', 'test', 'user', 'customer', 'unknown', 'na', 'n/a', 'none',
  'example', 'sample', 'demo', 'default', 'placeholder', 'anonymous',
  'guest', 'xxx', 'asdf', 'qwerty', 'abc', 'name', 'firstname', 'lastname',
  'john doe', 'jane doe'
]);

/** Common confirmation phrases */
const CONFIRMATION_YES = new Set([
  'yes', 'yeah', 'yep', 'yup', 'correct', 'right', "that's right",
  "that's correct", 'exactly', 'sure', 'okay', 'ok', 'sounds good',
  'perfect', 'great', 'confirmed', 'confirm', 'go ahead', 'please do',
  'do it', 'book it', 'that works', 'works for me', 'i confirm', 'uh-huh',
  'absolutely', 'definitely', 'affirmative',
  // Additional common confirmations
  'good', 'we are good', "we're good", 'all good', "that's good", 'thats good',
  'sounds great', 'sounds perfect', 'looks good', 'looks great',
  'yes please', 'yes that is correct', 'yes thats correct',
  'mm-hmm', 'mhm', 'uh huh', 'yea', 'ya', 'yah',
  'please', 'please do that', 'yes do it', 'yes book it',
  'fine', "that's fine", 'thats fine', 'im good', "i'm good",
  'alright', 'all right', 'true', 'indeed',
  'schedule it', 'yes schedule it', 'do it', 'yes do it'
]);

const CONFIRMATION_NO = new Set([
  'no', 'nope', 'nah', 'wrong', "that's wrong", "that's not right",
  'incorrect', 'not correct', 'actually', 'wait', 'hold on', 'stop',
  "that's not correct", 'negative', 'cancel', 'never mind', 'nevermind'
]);

// ============================================
// Name Validation
// ============================================

/**
 * Validate a name field (first_name or last_name)
 */
export function validateName(value: string | undefined): ValidationResult {
  if (!value || value.trim() === '') {
    return {
      valid: false,
      error: 'Name is required',
      calmMessage: 'Could you please tell me your name?'
    };
  }

  const normalized = value.trim();

  // Check for placeholder names
  if (PLACEHOLDER_NAMES.has(normalized.toLowerCase())) {
    return {
      valid: false,
      error: 'Placeholder name detected',
      calmMessage: 'I need your actual name please.'
    };
  }

  // Check for minimum length (at least 2 characters)
  if (normalized.length < 2) {
    return {
      valid: false,
      error: 'Name too short',
      calmMessage: 'Could you spell that for me please?'
    };
  }

  // Check for invalid characters (allow letters, spaces, hyphens, apostrophes)
  if (!/^[a-zA-Z\s\-']+$/.test(normalized)) {
    return {
      valid: false,
      error: 'Name contains invalid characters',
      calmMessage: 'I want to make sure I have that right. Could you spell your name for me?'
    };
  }

  return {
    valid: true,
    normalized
  };
}

// ============================================
// Full Name Parsing and Validation
// ============================================

/**
 * Parse a full name into first and last name components
 * Returns { firstName, lastName } - lastName may be undefined if only first name provided
 */
export function parseFullName(fullName: string): { firstName?: string; lastName?: string } {
  const trimmed = fullName.trim();

  if (!trimmed) {
    return {};
  }

  // Split by whitespace
  const parts = trimmed.split(/\s+/);

  if (parts.length === 0) {
    return {};
  }

  if (parts.length === 1) {
    // Only first name provided
    return { firstName: parts[0] };
  }

  // First name is the first part, last name is everything else (handles multi-part last names)
  const firstName = parts[0];
  const lastName = parts.slice(1).join(' ');

  return { firstName, lastName };
}

/**
 * Validate a full name (both first and last if provided)
 * Returns normalized values for both first_name and last_name
 */
export function validateFullName(value: string | undefined): ValidationResult & {
  parsedFirstName?: string;
  parsedLastName?: string;
} {
  if (!value || value.trim() === '') {
    return {
      valid: false,
      error: 'Name is required',
      calmMessage: 'Could you please tell me your full name?'
    };
  }

  const { firstName, lastName } = parseFullName(value);

  if (!firstName) {
    return {
      valid: false,
      error: 'Could not parse name',
      calmMessage: 'Could you please tell me your name?'
    };
  }

  // Validate first name
  const firstNameValidation = validateName(firstName);
  if (!firstNameValidation.valid) {
    return firstNameValidation;
  }

  // Single-word input: accept as first name only, let last_name fallback step collect it
  if (!lastName) {
    return {
      valid: true,
      normalized: firstName,
      parsedFirstName: firstName,
      parsedLastName: undefined
    };
  }

  // Validate last name
  const lastNameValidation = validateName(lastName);
  if (!lastNameValidation.valid) {
    return lastNameValidation;
  }

  return {
    valid: true,
    normalized: value.trim(),
    parsedFirstName: firstName,
    parsedLastName: lastName
  };
}

// ============================================
// Phone Validation
// ============================================

/**
 * Convert spoken number words to digits
 * Handles patterns like "double nine", "triple five", "oh", "zero", etc.
 *
 * Examples:
 * - "double nine zero four five" -> "99045"
 * - "triple five one two three four" -> "5551234"
 * - "nine oh four" -> "904"
 */
function convertSpokenToDigits(spoken: string): string {
  let result = spoken.toLowerCase();

  // Word to digit mapping
  const wordToDigit: Record<string, string> = {
    'zero': '0', 'oh': '0', 'o': '0',
    'one': '1',
    'two': '2', 'to': '2', 'too': '2',
    'three': '3',
    'four': '4', 'for': '4',
    'five': '5',
    'six': '6',
    'seven': '7',
    'eight': '8',
    'nine': '9',
    'niner': '9' // Military/aviation pronunciation
  };

  // Handle "double X" patterns (e.g., "double nine" -> "99")
  result = result.replace(/\bdouble\s+(\w+)/gi, (_, word) => {
    const digit = wordToDigit[word.toLowerCase()] || word;
    return digit + digit;
  });

  // Handle "triple X" patterns (e.g., "triple five" -> "555")
  result = result.replace(/\btriple\s+(\w+)/gi, (_, word) => {
    const digit = wordToDigit[word.toLowerCase()] || word;
    return digit + digit + digit;
  });

  // Replace remaining number words with digits
  for (const [word, digit] of Object.entries(wordToDigit)) {
    // Use word boundary to avoid partial matches
    const regex = new RegExp(`\\b${word}\\b`, 'gi');
    result = result.replace(regex, digit);
  }

  return result;
}

/**
 * Validate phone number
 * STRICT: Requires exactly 10 digits
 *
 * Handles both numeric input and spoken formats:
 * - "4085551234"
 * - "double nine zero four five double nine zero nine seven"
 * - "nine oh four five five five one two three four"
 *
 * Error messages are designed to be warm and conversational,
 * not robotic or repetitive.
 */
export function validatePhone(value: string | undefined): ValidationResult {
  if (!value || value.trim() === '') {
    return {
      valid: false,
      error: 'Phone number is required',
      calmMessage: 'And what\'s a good number to reach you at?'
    };
  }

  // First, convert any spoken words to digits
  const converted = convertSpokenToDigits(value);

  // Extract digits only
  const digitsOnly = converted.replace(/\D/g, '');

  // Check for exactly 10 digits (US phone)
  if (digitsOnly.length < 10) {
    // Provide varied, natural responses based on how many digits we got
    let calmMessage: string;
    if (digitsOnly.length === 0) {
      calmMessage = 'I didn\'t quite catch that. Could you give me your phone number?';
    } else if (digitsOnly.length <= 3) {
      calmMessage = 'I think I only got the area code. Could you give me the full number?';
    } else if (digitsOnly.length <= 6) {
      calmMessage = `I only got ${digitsOnly.length} digits so far. Could you give me the full 10-digit number?`;
    } else {
      calmMessage = `I got ${digitsOnly.length} digits: ${digitsOnly}. I need a full 10-digit number. Could you say it again?`;
    }

    return {
      valid: false,
      error: `Phone number incomplete (${digitsOnly.length}/10 digits)`,
      calmMessage
    };
  }

  if (digitsOnly.length > 10) {
    // Take last 10 digits (in case country code was included)
    const normalized = digitsOnly.slice(-10);
    return {
      valid: true,
      normalized: normalized
    };
  }

  return {
    valid: true,
    normalized: digitsOnly
  };
}

// ============================================
// Address Validation
// ============================================

/**
 * Validate a service address
 * Requires minimum length and must contain a number (street number)
 */
export function validateAddress(value: string | undefined): ValidationResult {
  if (!value || value.trim() === '') {
    return {
      valid: false,
      error: 'Address is required',
      calmMessage: 'What is the address where you need the service?'
    };
  }

  // Convert spoken numbers to digits (e.g., "nine zero nine" → "909")
  let normalized = convertSpokenNumbersToDigits(value.trim());

  // Must be at least 5 characters
  if (normalized.length < 5) {
    return {
      valid: false,
      error: 'Address too short',
      calmMessage: 'Could you give me the full street address?'
    };
  }

  // Must contain at least one number (street number)
  if (!/\d/.test(normalized)) {
    return {
      valid: false,
      error: 'Address missing street number',
      calmMessage: 'Could you include the street number in the address?'
    };
  }

  return {
    valid: true,
    normalized
  };
}

/**
 * Convert spoken number words to digits in an address string.
 * Handles individual digits ("nine zero nine" → "909") and
 * common number words ("twenty three" → "23").
 */
function convertSpokenNumbersToDigits(text: string): string {
  const singleDigits: Record<string, string> = {
    zero: '0', one: '1', two: '2', three: '3', four: '4',
    five: '5', six: '6', seven: '7', eight: '8', nine: '9'
  };

  const teens: Record<string, string> = {
    ten: '10', eleven: '11', twelve: '12', thirteen: '13', fourteen: '14',
    fifteen: '15', sixteen: '16', seventeen: '17', eighteen: '18', nineteen: '19'
  };

  const tens: Record<string, string> = {
    twenty: '20', thirty: '30', forty: '40', fifty: '50',
    sixty: '60', seventy: '70', eighty: '80', ninety: '90'
  };

  // First pass: convert sequences of single digit words to number strings
  // e.g., "nine zero nine" → "909"
  let result = text;
  const digitWordPattern = /\b(zero|one|two|three|four|five|six|seven|eight|nine)(\s+(zero|one|two|three|four|five|six|seven|eight|nine))+\b/gi;
  result = result.replace(digitWordPattern, (match) => {
    return match.split(/\s+/).map(w => singleDigits[w.toLowerCase()] || w).join('');
  });

  // Second pass: convert tens + single digit (e.g., "twenty three" → "23")
  const tensPattern = /\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\s+(one|two|three|four|five|six|seven|eight|nine)\b/gi;
  result = result.replace(tensPattern, (_, t, d) => {
    const tensVal = parseInt(tens[t.toLowerCase()] || '0');
    const onesVal = parseInt(singleDigits[d.toLowerCase()] || '0');
    return String(tensVal + onesVal);
  });

  // Third pass: standalone teens and tens
  for (const [word, num] of Object.entries({ ...teens, ...tens })) {
    const re = new RegExp(`\\b${word}\\b`, 'gi');
    result = result.replace(re, num);
  }

  // Fourth pass: any remaining standalone single digit words
  for (const [word, digit] of Object.entries(singleDigits)) {
    const re = new RegExp(`\\b${word}\\b`, 'gi');
    result = result.replace(re, digit);
  }

  return result;
}

// ============================================
// Slot Validation
// ============================================

/**
 * Validate slot selection
 */
export function validateSlotSelection(
  slotId: string | undefined,
  availableSlots: Array<{ slotId: string }> | undefined
): ValidationResult {
  if (!slotId) {
    return {
      valid: false,
      error: 'No slot selected',
      calmMessage: 'Which time would you prefer?'
    };
  }

  if (!availableSlots || availableSlots.length === 0) {
    return {
      valid: false,
      error: 'No slots available',
      calmMessage: 'Let me check for available times.'
    };
  }

  // Find the full slot object from available slots
  const selectedSlot = availableSlots.find(s => s.slotId === slotId);
  if (!selectedSlot) {
    return {
      valid: false,
      error: 'Invalid slot selection',
      calmMessage: 'I don\'t see that time available. Could you choose from the options I mentioned?'
    };
  }

  // Return the full slot object as normalized so all properties are preserved
  return {
    valid: true,
    normalized: selectedSlot
  };
}

// ============================================
// Confirmation Validation
// ============================================

/**
 * Detect confirmation response from transcript
 */
export function detectConfirmation(transcript: string): 'yes' | 'no' | 'unclear' | 'correction' {
  // Normalize: lowercase, trim, and remove punctuation for matching
  const normalized = transcript.toLowerCase().trim();
  const noPunctuation = normalized.replace(/[.,!?;:'"]/g, '').trim();

  // Check for correction indicators FIRST - these are explicit correction patterns
  // Only detect as correction if they're providing actual correction content
  const correctionPatterns = [
    /it's\s+\w+/,           // "it's John" or "it's 123 Main St"
    /should be\s+\w+/,      // "should be Smith"
    /change.*to\s+\w+/,     // "change it to Monday"
    /instead.*\w+/,         // "instead of" with actual content
    /my name is\s+\w+/,     // "my name is John"
    /the address is\s+\w+/, // "the address is..."
    /the time is\s+\w+/,    // "the time is..."
  ];

  for (const pattern of correctionPatterns) {
    if (pattern.test(normalized)) {
      return 'correction';
    }
  }

  // Check for explicit NO - negatives take precedence over yes
  for (const phrase of CONFIRMATION_NO) {
    if (noPunctuation === phrase ||
        noPunctuation.startsWith(phrase + ' ') ||
        noPunctuation.includes(' ' + phrase + ' ') ||
        noPunctuation.endsWith(' ' + phrase)) {
      return 'no';
    }
  }

  // Check for explicit yes (only after ruling out no/correction)
  // Try multiple matching strategies for flexibility
  for (const phrase of CONFIRMATION_YES) {
    // Exact match (with or without punctuation stripped)
    if (noPunctuation === phrase || normalized === phrase) {
      return 'yes';
    }
    // Starts with phrase
    if (noPunctuation.startsWith(phrase + ' ') || normalized.startsWith(phrase + ' ')) {
      return 'yes';
    }
    // Ends with phrase
    if (noPunctuation.endsWith(' ' + phrase) || normalized.endsWith(' ' + phrase)) {
      return 'yes';
    }
  }

  // Additional flexible matching for short affirmative responses
  // Single word responses that are clearly affirmative
  const singleWordYes = ['yes', 'yeah', 'yep', 'yup', 'sure', 'okay', 'ok', 'good',
                         'great', 'perfect', 'fine', 'correct', 'right', 'alright',
                         'absolutely', 'definitely', 'confirmed', 'yea', 'ya', 'yah'];
  if (singleWordYes.includes(noPunctuation)) {
    return 'yes';
  }

  return 'unclear';
}

// ============================================
// Retry Management
// ============================================

/**
 * Increment retry count for a field
 */
export function incrementRetry(
  state: OrchestrationState,
  field: string
): { count: number; shouldEscalate: boolean; shouldSimplify: boolean } {
  const currentCount = state.retryCountByField[field] || 0;
  const newCount = currentCount + 1;

  return {
    count: newCount,
    shouldEscalate: newCount >= MAX_RETRIES_BEFORE_ESCALATION,
    shouldSimplify: newCount >= MAX_RETRIES_BEFORE_SIMPLIFY
  };
}

/**
 * Reset retry count for a field (after successful capture)
 */
export function resetRetry(state: OrchestrationState, field: string): void {
  delete state.retryCountByField[field];
}

/**
 * Check if any field has exceeded retry limit
 */
export function hasExceededRetries(state: OrchestrationState): boolean {
  return Object.values(state.retryCountByField).some(
    count => count >= MAX_RETRIES_BEFORE_ESCALATION
  );
}
