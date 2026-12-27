"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  Loader2,
  MessageSquare,
  Search,
  ShieldCheck,
  Tag,
  UserPlus,
  X,
} from "lucide-react";

import type { InboxConversationSummary } from "@/lib/whatsapp/inbox-ops";
import { STATUS_TONE_CLASS } from "@/lib/admin/status-tone";
import { cn } from "@/lib/utils";
import { formatDialable, toDialable } from "@/lib/whatsapp/dialable";
import { InboxAvatar } from "./inbox-avatar";

/**
 * A date a person reads, not an ISO string.
 *
 * "Time date hia nahin." The drawer had neither, so a chat gave no sense of
 * how old the relationship was — which is the first thing you want when a
 * stranger's name comes up.
 */
function formatDayMonthYear(value?: string | null): string {
  if (!value) return "unknown";
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) return "unknown";
  return at.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

type CustomerData = {
  id: string;
  fullName: string;
  mobile: string;
  email?: string | null;
  city?: string | null;
  address?: string | null;
  notes?: string;
};

/**
 * The shared shape of the drawer's small inputs.
 *
 * Six fields here each carried their own border, background, focus colour and
 * text colour, written out longhand — which is how three of them ended up
 * with a different focus blue from the other three. One constant, so a field
 * cannot drift from its neighbour.
 */
const FIELD_CLASS =
  "ds-focusable w-full rounded-lg border border-ds-border bg-ds-surface px-2 py-1.5 text-xs text-ds-text-primary transition-colors duration-ds-fast ease-ds placeholder:text-ds-text-muted focus:border-ds-primary focus:outline-none";

const SECTION_LABEL_CLASS =
  "flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-ds-text-secondary";

export function InboxCustomerDrawer({
  conversation,
  customerData,
  onClose,
  onUpdateStatus,
  onAddNote,
  onCustomerLinked,
  busy,
}: {
  conversation: InboxConversationSummary & { metadata?: Record<string, unknown> };
  customerData?: CustomerData | null;
  onClose: () => void;
  onUpdateStatus: (status: "open" | "pending" | "resolved" | "archived") => Promise<void>;
  onAddNote: (note: string) => Promise<void>;
  onCustomerLinked?: (customer: CustomerData) => void;
  busy: boolean;
}) {
  const [noteText, setNoteText] = useState("");
  const [savingNote, setSavingNote] = useState(false);

  // Customer creation / linking inline state
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [showSearchModal, setShowSearchModal] = useState(false);
  const [nameInput, setNameInput] = useState(conversation.customerName || "");
  const [emailInput, setEmailInput] = useState("");
  const [cityInput, setCityInput] = useState("");
  const [submittingCustomer, setSubmittingCustomer] = useState(false);
  const [customerError, setCustomerError] = useState("");

  // Customer search state
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<CustomerData[]>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    setNameInput(conversation.customerName || "");
  }, [conversation.customerName]);


  const notesList = (
    Array.isArray(conversation.metadata?.internal_notes)
      ? conversation.metadata.internal_notes
      : []
  ) as Array<{ text: string; created_at: string; author_id?: string | null }>;

  const handleNoteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteText.trim() || savingNote) return;
    setSavingNote(true);
    try {
      await onAddNote(noteText.trim());
      setNoteText("");
    } finally {
      setSavingNote(false);
    }
  };

  const handleCreateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nameInput.trim() || submittingCustomer) return;
    setSubmittingCustomer(true);
    setCustomerError("");

    try {
      const res = await fetch(`/api/admin/whatsapp-inbox/conversations/${conversation.id}/customer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          name: nameInput.trim(),
          mobile: conversation.phoneNumber,
          email: emailInput.trim() || null,
          city: cityInput.trim() || null,
        }),
      });

      const data = (await res.json()) as {
        ok?: boolean;
        customer?: CustomerData;
        error?: string;
      };

      if (!res.ok || !data.customer) {
        throw new Error(data.error || "Failed to create customer profile.");
      }

      onCustomerLinked?.(data.customer);
      setShowCreateForm(false);
    } catch (err: unknown) {
      setCustomerError(err instanceof Error ? err.message : "Error creating customer");
    } finally {
      setSubmittingCustomer(false);
    }
  };

  const handleSearchCustomers = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim() || searchQuery.trim().length < 2) return;
    setSearching(true);

    try {
      const res = await fetch(`/api/admin/whatsapp-inbox/conversations/${conversation.id}/customer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "search", query: searchQuery.trim() }),
      });
      const data = (await res.json()) as { ok?: boolean; customers?: CustomerData[] };
      if (res.ok && data.customers) {
        setSearchResults(data.customers);
      }
    } finally {
      setSearching(false);
    }
  };

  const handleLinkCustomer = async (customerId: string) => {
    setSubmittingCustomer(true);
    setCustomerError("");

    try {
      const res = await fetch(`/api/admin/whatsapp-inbox/conversations/${conversation.id}/customer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "link", customerId }),
      });

      const data = (await res.json()) as {
        ok?: boolean;
        customer?: CustomerData;
        error?: string;
      };

      if (!res.ok || !data.customer) {
        throw new Error(data.error || "Failed to link customer profile.");
      }

      onCustomerLinked?.(data.customer);
      setShowSearchModal(false);
    } catch (err: unknown) {
      setCustomerError(err instanceof Error ? err.message : "Error linking customer");
    } finally {
      setSubmittingCustomer(false);
    }
  };

  const hasFlowSubmission = Boolean(conversation.metadata?.latest_flow_submission);
  const crmLeadId = conversation.metadata?.crm_lead_id ? String(conversation.metadata.crm_lead_id) : null;

  return (
    <div className="flex h-full flex-col border-l border-ds-border bg-ds-surface">
      <div className="ds-glass-strong sticky top-0 z-10 flex h-14 items-center justify-between border-b border-ds-glass-hairline px-4">
        <h3 className="text-xs font-bold uppercase tracking-wider text-ds-text-primary">Customer Details</h3>
        <button
          type="button"
          onClick={onClose}
          className="ds-pressable ds-focusable inline-flex h-8 w-8 items-center justify-center rounded-full text-ds-text-muted hover:bg-ds-surface-sunken hover:text-ds-text-primary"
          aria-label="Close drawer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto p-4 text-xs">
        {/* Profile Summary Card */}
        <div className="space-y-2 rounded-xl bg-ds-surface-sunken p-3.5 ring-1 ring-ds-border">
          {/*
            The face of the card.

            There is no photo to put here, and it is better to say so than to
            leave a grey circle that reads as a fault: the WhatsApp Cloud API
            gives a business the customer's name and number and nothing else —
            no profile photo exists on it at any tier, only in WhatsApp's own
            apps. The colour is theirs, the same one as in the list and the
            chat header, so the person is recognisable across all three.
          */}
          <div className="flex items-center gap-3 pb-1">
            <InboxAvatar
              name={customerData?.fullName || conversation.customerName}
              phoneNumber={conversation.phoneNumber}
              size="lg"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold text-ds-text-primary">
                {customerData?.fullName || conversation.customerName || "Customer"}
              </p>
              <a
                href={`tel:${toDialable(conversation.phoneNumber) ?? ""}`}
                className="ds-focusable mt-0.5 block truncate font-mono text-[11px] text-ds-primary hover:underline"
              >
                {formatDialable(conversation.phoneNumber)}
              </a>
              <p className="mt-0.5 text-[10px] text-ds-text-muted">
                WhatsApp does not share a customer&apos;s profile photo with a business.
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-ds-border pt-2">
            <span className="truncate text-[11px] font-semibold text-ds-text-secondary">
              First seen {formatDayMonthYear(conversation.createdAt)}
            </span>
            {customerData?.id ? (
              <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-bold", STATUS_TONE_CLASS.success)}>
                <CheckCircle2 className="h-3 w-3" /> CRM Linked
              </span>
            ) : (
              <span className={cn("shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold", STATUS_TONE_CLASS.warning)}>
                Unlinked Contact
              </span>
            )}
          </div>

          <div className="space-y-1 text-ds-text-secondary">
            <p>Last message {formatDayMonthYear(conversation.lastMessageAt)}</p>
            {customerData?.email && <p className="truncate">{customerData.email}</p>}
            {customerData?.city && <p className="capitalize">{customerData.city}</p>}
          </div>

          {customerData?.id ? (
            <div className="flex flex-col gap-1.5 border-t border-ds-border pt-2">
              <Link
                href={`/admin/customers/${customerData.id}`}
                className="ds-focusable inline-flex items-center gap-1.5 rounded text-[11px] font-bold text-ds-primary hover:underline"
              >
                Open full CRM profile <ExternalLink className="h-3.5 w-3.5" />
              </Link>
            </div>
          ) : (
            <div className="space-y-2 border-t border-ds-border pt-2">
              <p className="text-[11px] text-ds-text-muted">
                Connect this WhatsApp contact to the DigiConnect CRM to unify customer history.
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowCreateForm((v) => !v);
                    setShowSearchModal(false);
                  }}
                  className="ds-pressable ds-focusable inline-flex items-center gap-1 rounded-full bg-ds-primary px-2.5 py-1.5 font-bold text-ds-on-primary shadow-ds-sm hover:bg-ds-primary-hover"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>{showCreateForm ? "Close Form" : "Create Profile"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowSearchModal((v) => !v);
                    setShowCreateForm(false);
                  }}
                  className="ds-pressable ds-focusable inline-flex items-center gap-1 rounded-full border border-ds-border-strong bg-ds-surface px-2.5 py-1.5 font-bold text-ds-text-secondary hover:bg-ds-surface-sunken hover:text-ds-text-primary"
                >
                  <Search className="h-3.5 w-3.5" />
                  <span>Link Existing</span>
                </button>
              </div>
            </div>
          )}

          {/* Inline Create Customer Form */}
          {showCreateForm && !customerData?.id && (
            <form
              onSubmit={handleCreateCustomer}
              className="mt-3 space-y-2 rounded-lg bg-ds-primary-soft p-3 ring-1 ring-ds-primary-border"
            >
              <p className="text-[11px] font-bold text-ds-text-primary">New CRM Customer Profile</p>
              {customerError && <p className="text-[11px] text-ds-danger">{customerError}</p>}
              <div className="space-y-1">
                <label htmlFor="drawer-customer-name" className="block text-[10px] font-bold text-ds-text-secondary">
                  Full Name
                </label>
                <input
                  id="drawer-customer-name"
                  type="text"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  required
                  placeholder="Customer Name"
                  className={FIELD_CLASS}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="drawer-customer-email" className="block text-[10px] font-bold text-ds-text-secondary">
                  Email (optional)
                </label>
                <input
                  id="drawer-customer-email"
                  type="email"
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  placeholder="customer@example.com"
                  className={FIELD_CLASS}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="drawer-customer-city" className="block text-[10px] font-bold text-ds-text-secondary">
                  City (optional)
                </label>
                <input
                  id="drawer-customer-city"
                  type="text"
                  value={cityInput}
                  onChange={(e) => setCityInput(e.target.value)}
                  placeholder="e.g. Patna, Kolkata"
                  className={FIELD_CLASS}
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowCreateForm(false)}
                  className="ds-pressable ds-focusable rounded-full px-2.5 py-1 text-xs text-ds-text-secondary hover:bg-ds-surface hover:text-ds-text-primary"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingCustomer}
                  className="ds-pressable ds-focusable inline-flex items-center gap-1 rounded-full bg-ds-primary px-3 py-1 text-xs font-bold text-ds-on-primary hover:bg-ds-primary-hover disabled:opacity-50"
                >
                  {submittingCustomer && <Loader2 className="h-3 w-3 animate-spin" />}
                  Save Customer
                </button>
              </div>
            </form>
          )}

          {/* Inline Link Existing Search */}
          {showSearchModal && !customerData?.id && (
            <div className="mt-3 space-y-2 rounded-lg bg-ds-surface p-3 shadow-ds-sm ring-1 ring-ds-border">
              <p className="text-[11px] font-bold text-ds-text-primary">Search &amp; Link Existing Customer</p>
              {customerError && <p className="text-[11px] text-ds-danger">{customerError}</p>}
              <form onSubmit={handleSearchCustomers} className="flex gap-1.5">
                <label htmlFor="drawer-customer-search" className="sr-only">
                  Search customers by name, mobile or email
                </label>
                <input
                  id="drawer-customer-search"
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Name, mobile or email..."
                  className={FIELD_CLASS}
                />
                <button
                  type="submit"
                  disabled={searching}
                  className="ds-pressable ds-focusable shrink-0 rounded-full bg-ds-primary px-3 py-1 text-xs font-bold text-ds-on-primary hover:bg-ds-primary-hover disabled:opacity-50"
                >
                  {searching ? <Loader2 className="h-3 w-3 animate-spin" /> : "Search"}
                </button>
              </form>

              {searchResults.length > 0 && (
                <div className="max-h-40 space-y-1.5 overflow-y-auto pt-1">
                  {searchResults.map((cust) => (
                    <div
                      key={cust.id}
                      className="flex items-center justify-between rounded-lg bg-ds-surface-sunken p-2 ring-1 ring-ds-border"
                    >
                      <div className="min-w-0 pr-2">
                        <p className="truncate text-[11px] font-bold text-ds-text-primary">{cust.fullName}</p>
                        <p className="font-mono text-[10px] text-ds-text-muted">+91 {cust.mobile.slice(-10)}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleLinkCustomer(cust.id)}
                        disabled={submittingCustomer}
                        className="ds-pressable ds-focusable shrink-0 rounded-full bg-ds-primary px-2.5 py-0.5 text-[10px] font-bold text-ds-on-primary hover:bg-ds-primary-hover disabled:opacity-50"
                      >
                        Link
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* WhatsApp Flow & CRM Lead Integration Pill */}
        {(hasFlowSubmission || crmLeadId) && (
          <div className={cn("space-y-1.5 rounded-xl p-3", STATUS_TONE_CLASS.success)}>
            <div className="flex items-center gap-1.5 text-[11px] font-bold">
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>WhatsApp Flow &amp; CRM Lead</span>
            </div>
            <p className="text-[11px] text-ds-text-secondary">
              Flow Enquiry: <span className="font-semibold text-ds-text-primary">DigiConnect Customer Support</span>
            </p>
            {crmLeadId && (
              <Link
                href={`/admin/leads?q=${conversation.phoneNumber}`}
                className="ds-focusable inline-flex items-center gap-1 rounded pt-0.5 text-[11px] font-bold text-ds-success hover:underline"
              >
                View Pipeline Lead <ExternalLink className="h-3 w-3" />
              </Link>
            )}
          </div>
        )}

        {/* Conversation Status */}
        <div className="space-y-1.5">
          <label htmlFor="inbox-status-select" className={SECTION_LABEL_CLASS}>
            <Tag className="h-3.5 w-3.5 text-ds-text-muted" /> Conversation Status
          </label>
          <select
            id="inbox-status-select"
            value={conversation.status}
            disabled={busy}
            onChange={(e) => onUpdateStatus(e.target.value as "open" | "pending" | "resolved" | "archived")}
            className="ds-focusable h-ds-control-md w-full rounded-lg border border-ds-border bg-ds-surface px-3 text-xs text-ds-text-primary transition-colors duration-ds-fast ease-ds focus:border-ds-primary focus:outline-none disabled:cursor-not-allowed disabled:bg-ds-disabled-surface disabled:text-ds-disabled-text"
          >
            <option value="open">Open (Active)</option>
            <option value="pending">Pending (Awaiting reply)</option>
            <option value="resolved">Resolved (Done)</option>
            <option value="archived">Archived</option>
          </select>
        </div>

        {/* WhatsApp Consent Scope */}
        <div className="space-y-1 rounded-xl bg-ds-surface-sunken p-3 text-[11px] ring-1 ring-ds-border">
          <div className="flex items-center gap-1.5 font-bold text-ds-text-primary">
            <ShieldCheck className="h-3.5 w-3.5 text-ds-success" />
            <span>WhatsApp Permissions</span>
          </div>
          <p className="text-ds-text-secondary">
            Service Scope: <span className="font-semibold text-ds-success">Allowed</span>
          </p>
          <p className="text-ds-text-secondary">
            Marketing Scope: <span className="font-semibold text-ds-text-primary">Standard Opt-In</span>
          </p>
        </div>

        {/* Internal Notes */}
        <div className="space-y-2 border-t border-ds-border pt-3">
          <div className="flex items-center justify-between">
            <span className={SECTION_LABEL_CLASS}>
              <MessageSquare className="h-3.5 w-3.5 text-ds-text-muted" /> Internal Notes
            </span>
            <span className="text-[10px] text-ds-text-muted">Team only</span>
          </div>

          {notesList.length > 0 ? (
            <div className="max-h-36 space-y-1.5 overflow-y-auto">
              {notesList.map((n, i) => (
                <div key={i} className="space-y-0.5 rounded-lg bg-ds-surface-sunken p-2 text-ds-text-secondary ring-1 ring-ds-border">
                  <p className="text-[11.5px] leading-relaxed">{n.text}</p>
                  <p className="text-[10px] text-ds-text-muted">
                    {new Date(n.created_at).toLocaleDateString([], {
                      month: "short",
                      day: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[11px] italic text-ds-text-muted">No internal notes yet.</p>
          )}

          <form onSubmit={handleNoteSubmit} className="space-y-1.5 pt-1">
            <label htmlFor="drawer-internal-note" className="sr-only">
              Add an internal note
            </label>
            <textarea
              id="drawer-internal-note"
              rows={2}
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              placeholder="Add internal note about customer..."
              className="ds-focusable w-full resize-none rounded-lg border border-ds-border bg-ds-surface p-2 text-xs text-ds-text-primary transition-colors duration-ds-fast ease-ds placeholder:text-ds-text-muted focus:border-ds-primary focus:outline-none"
            />
            <button
              type="submit"
              disabled={savingNote || !noteText.trim()}
              className="ds-pressable ds-focusable w-full rounded-full bg-ds-primary py-2 text-center text-xs font-bold text-ds-on-primary shadow-ds-sm hover:bg-ds-primary-hover disabled:opacity-50 disabled:shadow-none"
            >
              {savingNote ? "Saving..." : "Add Note"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
