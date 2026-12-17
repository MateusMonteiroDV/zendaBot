import type { AgentDecision } from "./types.ts";

export const DEFAULT_REPLY =
  "Hi! I can check available times, book an appointment, list upcoming visits, or cancel an appointment.";

export const TOOL_NAMES: Record<AgentDecision["action"], string> = {
  check_slots: "get_available_slots",
  book: "book_appointment",
  list: "list_appointments",
  cancel: "cancel_appointment",
  reply: "reply",
};

export const TOOL_TO_ACTION: Record<string, Exclude<AgentDecision["action"], "reply">> = {
  get_available_slots: "check_slots",
  book_appointment: "book",
  list_appointments: "list",
  cancel_appointment: "cancel",
};

export const SCHEDULING_TOOLS = [
  {
    type: "function" as const,
    function: {
      name: "get_available_slots",
      description: "Check available appointment time slots for a specific date.",
      parameters: {
        type: "object",
        properties: {
          date: {
            type: "string",
            description: 'Target date in YYYY-MM-DD format, "today", or "tomorrow". Defaults to tomorrow.',
          },
        },
        required: [],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "book_appointment",
      description: "Book a new appointment for a patient on a specific date and time.",
      parameters: {
        type: "object",
        properties: {
          date: {
            type: "string",
            description: 'Booking date in YYYY-MM-DD format, "today", or "tomorrow".',
          },
          time: {
            type: "string",
            description: 'Appointment start time in HH:MM (24-hour) or "10:00 AM" format.',
          },
          clientName: {
            type: "string",
            description: "Patient's full name.",
          },
          serviceName: {
            type: "string",
            description: 'Service or consultation type (e.g., "Dental Checkup").',
          },
        },
        required: ["date", "time", "clientName"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "list_appointments",
      description: "List currently scheduled appointments.",
      parameters: {
        type: "object",
        properties: {},
        required: [],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "cancel_appointment",
      description: "Cancel the latest scheduled appointment.",
      parameters: {
        type: "object",
        properties: {},
        required: [],
      },
    },
  },
];
