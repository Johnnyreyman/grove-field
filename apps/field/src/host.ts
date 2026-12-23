export interface GroveHostTicket {
  id: string | number;
  title?: string;
  customer_name?: string;
  customer_email?: string;
  customer_phone?: string;
  description?: string;
}

export interface GroveNotesPayload {
  ticketId: string | number;
  text: string;
  message: string;
  elapsed: string;
  profileName: string;
  filled: { label: string; value: string; stepTitle: string; time: string }[];
}

export interface GroveHostResult {
  ok?: boolean;
  error?: string;
}

export interface GroveHost {
  context?: { ticket?: GroveHostTicket };
  submitNotes?: (payload: GroveNotesPayload) => Promise<GroveHostResult>;
  close?: () => Promise<void> | void;
}

declare global {
  interface Window {
    groveHost?: GroveHost;
  }
}
