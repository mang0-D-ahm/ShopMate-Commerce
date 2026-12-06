"use client";

import * as React from "react";
import { useAuth } from "@/context/auth-context";
import { SUPPORT_TICKETS, USERS } from "@/data/mock-db";
import { useIsHydrated } from "@/hooks/use-hydrated";
import type {
  SupportTicket,
  TicketMessage,
  TicketStatus,
} from "@/types/commerce";

const TICKETS_STORAGE_KEY = "shopmate_tickets_v1";

const EMPTY_LOCAL_TICKETS: SupportTicket[] = [];
const SEEDED_TICKETS_SORTED: SupportTicket[] = [...SUPPORT_TICKETS].sort(
  (a, b) => b.updatedAt.localeCompare(a.updatedAt)
);

type Listener = () => void;
const listeners = new Set<Listener>();

let cachedRaw: string | null = null;
let cachedLocalTickets: SupportTicket[] = EMPTY_LOCAL_TICKETS;

function emitTicketsChange() {
  for (const listener of listeners) {
    listener();
  }
}

function readLocalTicketsSnapshot(): SupportTicket[] {
  if (typeof window === "undefined") {
    return EMPTY_LOCAL_TICKETS;
  }
  try {
    const raw = window.localStorage.getItem(TICKETS_STORAGE_KEY);
    if (raw === cachedRaw) {
      return cachedLocalTickets;
    }
    if (!raw) {
      cachedRaw = raw;
      cachedLocalTickets = EMPTY_LOCAL_TICKETS;
      return cachedLocalTickets;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      cachedRaw = raw;
      cachedLocalTickets = EMPTY_LOCAL_TICKETS;
      return cachedLocalTickets;
    }
    const valid = parsed.filter(
      (entry): entry is SupportTicket =>
        Boolean(entry) &&
        typeof entry === "object" &&
        typeof (entry as SupportTicket).id === "string" &&
        typeof (entry as SupportTicket).ticketNumber === "string" &&
        typeof (entry as SupportTicket).subject === "string" &&
        Array.isArray((entry as SupportTicket).messages)
    );
    cachedRaw = raw;
    cachedLocalTickets = valid;
    return cachedLocalTickets;
  } catch {
    cachedRaw = null;
    cachedLocalTickets = EMPTY_LOCAL_TICKETS;
    return EMPTY_LOCAL_TICKETS;
  }
}

function writeLocalTicketsSnapshot(nextTickets: SupportTicket[]) {
  if (typeof window === "undefined") {
    return;
  }
  try {
    const serialized = JSON.stringify(nextTickets);
    cachedRaw = serialized;
    cachedLocalTickets = nextTickets;
    window.localStorage.setItem(TICKETS_STORAGE_KEY, serialized);
    emitTicketsChange();
  } catch {
    // Ignore storage errors cleanly
  }
}

function subscribeToTickets(listener: Listener): () => void {
  listeners.add(listener);
  if (typeof window === "undefined") {
    return () => {
      listeners.delete(listener);
    };
  }
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === TICKETS_STORAGE_KEY) {
      listener();
    }
  };
  window.addEventListener("storage", handleStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", handleStorage);
  };
}

function getServerTicketsSnapshot(): SupportTicket[] {
  return EMPTY_LOCAL_TICKETS;
}

function mergeTickets(localTickets: SupportTicket[]): SupportTicket[] {
  const byId = new Map<string, SupportTicket>();
  for (const seeded of SUPPORT_TICKETS) {
    byId.set(seeded.id, seeded);
  }
  for (const local of localTickets) {
    byId.set(local.id, local);
  }
  return Array.from(byId.values()).sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt)
  );
}

function generateNextTicketIdentity(existingTickets: SupportTicket[]): {
  id: string;
  ticketNumber: string;
} {
  const existingNumbers = new Set(
    existingTickets.map((t) => t.ticketNumber.toUpperCase())
  );
  const existingIds = new Set(existingTickets.map((t) => t.id.toLowerCase()));
  let seq = 3046;
  let numSeq = 106;
  while (existingNumbers.has(`SUP-${seq}`)) {
    seq += 1;
  }
  while (existingIds.has(`tkt-${numSeq}`)) {
    numSeq += 1;
  }
  return {
    id: `tkt-${numSeq}`,
    ticketNumber: `SUP-${seq}`,
  };
}

export interface CreateTicketInput {
  subject: string;
  category: SupportTicket["category"];
  message: string;
  orderNumber?: string;
  rmaNumber?: string;
  customerId?: string;
  customerName?: string;
  customerEmail?: string;
  aiHandoff?: boolean;
}

export type TicketActionResult =
  | { ok: true; ticket: SupportTicket }
  | { ok: false; error: string };

export interface AddStaffReplyInput {
  authorName: string;
  body: string;
  isInternalNote?: boolean;
}

export interface TicketsContextValue {
  tickets: SupportTicket[];
  getCustomerTickets: (
    userIdOrEmail: string,
    customerEmail?: string
  ) => SupportTicket[];
  getTicketById: (ticketId: string) => SupportTicket | null;
  createTicket: (input: CreateTicketInput) => TicketActionResult;
  addTicketMessage: (ticketId: string, body: string) => TicketActionResult;
  resolveTicket: (ticketId: string) => TicketActionResult;
  assignTicket: (
    ticketId: string,
    staffMemberNameOrId: string | null
  ) => TicketActionResult;
  updateTicketStatus: (
    ticketId: string,
    status: TicketStatus
  ) => TicketActionResult;
  addStaffReply: (
    ticketId: string,
    input: AddStaffReplyInput
  ) => TicketActionResult;
}

const TicketsContext = React.createContext<TicketsContextValue | null>(null);

function filterCustomerTickets(
  list: SupportTicket[],
  userIdOrEmail: string,
  customerEmail?: string
): SupportTicket[] {
  const primary = userIdOrEmail.trim();
  const primaryLower = primary.toLowerCase();
  const secondaryLower = customerEmail?.trim().toLowerCase();
  if (!primary && !secondaryLower) return [];

  return list.filter((ticket) => {
    const ticketEmailLower = ticket.customerEmail.toLowerCase();
    return (
      ticket.customerId === primary ||
      ticketEmailLower === primaryLower ||
      (Boolean(secondaryLower) && ticketEmailLower === secondaryLower)
    );
  });
}

function findTicketByIdOrNumber(
  list: SupportTicket[],
  ticketId: string
): SupportTicket | null {
  const normalized = ticketId.trim().toLowerCase();
  if (!normalized) return null;
  return (
    list.find(
      (t) =>
        t.id.toLowerCase() === normalized ||
        t.ticketNumber.toLowerCase() === normalized
    ) ?? null
  );
}

export function TicketsProvider({ children }: { children: React.ReactNode }) {
  const { currentUser } = useAuth();
  const localTickets = React.useSyncExternalStore(
    subscribeToTickets,
    readLocalTicketsSnapshot,
    getServerTicketsSnapshot
  );

  const tickets = React.useMemo(
    () => mergeTickets(localTickets),
    [localTickets]
  );

  const getCustomerTickets = React.useCallback(
    (userIdOrEmail: string, customerEmail?: string) =>
      filterCustomerTickets(tickets, userIdOrEmail, customerEmail),
    [tickets]
  );

  const getTicketById = React.useCallback(
    (ticketId: string) => findTicketByIdOrNumber(tickets, ticketId),
    [tickets]
  );

  const createTicket = React.useCallback(
    (input: CreateTicketInput): TicketActionResult => {
      const subject = input.subject.trim();
      const message = input.message.trim();
      if (!subject) {
        return { ok: false, error: "Please enter a ticket subject." };
      }
      if (!message) {
        return { ok: false, error: "Please describe your issue or question." };
      }

      const customerId = input.customerId ?? currentUser?.id ?? "guest";
      const customerName =
        input.customerName ?? currentUser?.fullName ?? "Guest Customer";
      const customerEmail =
        input.customerEmail ?? currentUser?.email ?? "guest@example.com";

      const currentLocal = readLocalTicketsSnapshot();
      const merged = mergeTickets(currentLocal);
      const { id, ticketNumber } = generateNextTicketIdentity(merged);
      const nowIso = new Date().toISOString();

      const firstMessage: TicketMessage = {
        id: `tm-${id}-1`,
        senderId: customerId,
        senderName: customerName,
        senderRole: "customer",
        body: message,
        createdAt: nowIso,
      };

      const newTicket: SupportTicket = {
        id,
        ticketNumber,
        customerId,
        customerName,
        customerEmail,
        subject,
        category: input.category,
        priority: "medium",
        status: "open",
        orderNumber: input.orderNumber?.trim() || undefined,
        rmaNumber: input.rmaNumber?.trim() || undefined,
        aiHandoff: Boolean(input.aiHandoff),
        messages: [firstMessage],
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      writeLocalTicketsSnapshot([newTicket, ...currentLocal]);
      return { ok: true, ticket: newTicket };
    },
    [currentUser]
  );

  const addTicketMessage = React.useCallback(
    (ticketId: string, body: string): TicketActionResult => {
      const trimmed = body.trim();
      if (!trimmed) {
        return { ok: false, error: "Reply message cannot be empty." };
      }

      const currentLocal = readLocalTicketsSnapshot();
      const merged = mergeTickets(currentLocal);
      const target = findTicketByIdOrNumber(merged, ticketId);

      if (!target) {
        return { ok: false, error: "Support ticket not found." };
      }
      if (target.status === "closed") {
        return {
          ok: false,
          error: "This ticket is closed and can no longer receive replies.",
        };
      }

      const nowIso = new Date().toISOString();
      const nextMessage: TicketMessage = {
        id: `tm-${target.id}-${target.messages.length + 1}-${Date.now()}`,
        senderId: currentUser?.id ?? target.customerId,
        senderName: currentUser?.fullName ?? target.customerName,
        senderRole: "customer",
        body: trimmed,
        createdAt: nowIso,
      };

      const nextStatus =
        target.status === "pending_customer" || target.status === "resolved"
          ? "open"
          : target.status;

      const updatedTicket: SupportTicket = {
        ...target,
        status: nextStatus,
        messages: [...target.messages, nextMessage],
        updatedAt: nowIso,
      };

      const nextLocal = [
        updatedTicket,
        ...currentLocal.filter((t) => t.id !== target.id),
      ];
      writeLocalTicketsSnapshot(nextLocal);
      return { ok: true, ticket: updatedTicket };
    },
    [currentUser]
  );

  const resolveTicket = React.useCallback(
    (ticketId: string): TicketActionResult => {
      const currentLocal = readLocalTicketsSnapshot();
      const merged = mergeTickets(currentLocal);
      const target = findTicketByIdOrNumber(merged, ticketId);

      if (!target) {
        return { ok: false, error: "Support ticket not found." };
      }
      if (target.status === "closed") {
        return { ok: false, error: "This ticket is already closed." };
      }

      const nowIso = new Date().toISOString();
      const updatedTicket: SupportTicket = {
        ...target,
        status: "resolved",
        updatedAt: nowIso,
      };

      const nextLocal = [
        updatedTicket,
        ...currentLocal.filter((t) => t.id !== target.id),
      ];
      writeLocalTicketsSnapshot(nextLocal);
      return { ok: true, ticket: updatedTicket };
    },
    []
  );

  const assignTicket = React.useCallback(
    (
      ticketId: string,
      staffMemberNameOrId: string | null
    ): TicketActionResult => {
      const currentLocal = readLocalTicketsSnapshot();
      const target = findTicketByIdOrNumber(
        mergeTickets(currentLocal),
        ticketId
      );
      if (!target) {
        return { ok: false, error: "Support ticket not found." };
      }

      const clean = staffMemberNameOrId?.trim() || null;
      const matchedStaff = clean
        ? USERS.find(
            (u) =>
              u.userType === "staff" &&
              (u.id === clean ||
                u.fullName.toLowerCase() === clean.toLowerCase())
          )
        : null;

      const updatedTicket: SupportTicket = {
        ...target,
        assignedStaffId: matchedStaff?.id ?? undefined,
        assignedStaffName: clean
          ? matchedStaff?.fullName ?? clean
          : undefined,
        updatedAt: new Date().toISOString(),
      };

      writeLocalTicketsSnapshot([
        updatedTicket,
        ...currentLocal.filter((t) => t.id !== target.id),
      ]);
      return { ok: true, ticket: updatedTicket };
    },
    []
  );

  const updateTicketStatus = React.useCallback(
    (ticketId: string, status: TicketStatus): TicketActionResult => {
      const currentLocal = readLocalTicketsSnapshot();
      const target = findTicketByIdOrNumber(
        mergeTickets(currentLocal),
        ticketId
      );
      if (!target) {
        return { ok: false, error: "Support ticket not found." };
      }

      const updatedTicket: SupportTicket = {
        ...target,
        status,
        updatedAt: new Date().toISOString(),
      };

      writeLocalTicketsSnapshot([
        updatedTicket,
        ...currentLocal.filter((t) => t.id !== target.id),
      ]);
      return { ok: true, ticket: updatedTicket };
    },
    []
  );

  const addStaffReply = React.useCallback(
    (ticketId: string, input: AddStaffReplyInput): TicketActionResult => {
      const cleanBody = input.body.trim();
      if (!cleanBody) {
        return { ok: false, error: "Message cannot be empty." };
      }

      const currentLocal = readLocalTicketsSnapshot();
      const target = findTicketByIdOrNumber(
        mergeTickets(currentLocal),
        ticketId
      );
      if (!target) {
        return { ok: false, error: "Support ticket not found." };
      }

      const nowIso = new Date().toISOString();
      const isInternal = Boolean(input.isInternalNote);

      const newMessage: TicketMessage = {
        id: `tm-${target.id}-staff-${Date.now()}`,
        senderId: currentUser?.id ?? "staff-06",
        senderName: input.authorName.trim() || "ShopMate Support",
        senderRole: "staff",
        body: cleanBody,
        isInternal,
        createdAt: nowIso,
      };

      const nextStatus: TicketStatus =
        !isInternal && target.status === "open"
          ? "pending_customer"
          : target.status;

      const updatedTicket: SupportTicket = {
        ...target,
        status: nextStatus,
        messages: [...target.messages, newMessage],
        updatedAt: nowIso,
      };

      writeLocalTicketsSnapshot([
        updatedTicket,
        ...currentLocal.filter((t) => t.id !== target.id),
      ]);
      return { ok: true, ticket: updatedTicket };
    },
    [currentUser]
  );

  const value = React.useMemo<TicketsContextValue>(
    () => ({
      tickets,
      getCustomerTickets,
      getTicketById,
      createTicket,
      addTicketMessage,
      resolveTicket,
      assignTicket,
      updateTicketStatus,
      addStaffReply,
    }),
    [
      tickets,
      getCustomerTickets,
      getTicketById,
      createTicket,
      addTicketMessage,
      resolveTicket,
      assignTicket,
      updateTicketStatus,
      addStaffReply,
    ]
  );

  return (
    <TicketsContext.Provider value={value}>{children}</TicketsContext.Provider>
  );
}

export function useTickets(): TicketsContextValue {
  const ctx = React.useContext(TicketsContext);
  if (!ctx) {
    throw new Error("useTickets must be used within a TicketsProvider");
  }
  const isHydrated = useIsHydrated();

  return React.useMemo<TicketsContextValue>(() => {
    if (isHydrated) {
      return ctx;
    }
    return {
      ...ctx,
      tickets: SEEDED_TICKETS_SORTED,
      getCustomerTickets: (userIdOrEmail: string, customerEmail?: string) =>
        filterCustomerTickets(
          SEEDED_TICKETS_SORTED,
          userIdOrEmail,
          customerEmail
        ),
      getTicketById: (ticketId: string) =>
        findTicketByIdOrNumber(SEEDED_TICKETS_SORTED, ticketId),
    };
  }, [ctx, isHydrated]);
}
