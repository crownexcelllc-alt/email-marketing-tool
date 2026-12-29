import { Edit3, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { SubscriptionStatusBadge } from '@/components/contacts/subscription-status-badge';
import type { Contact } from '@/lib/types/contact';

export interface ContactsTableColumn {
  id: string;
  label: string;
  type: 'static' | 'custom';
  customFieldKey?: string;
}

export const CONTACTS_TABLE_BASE_COLUMNS: ContactsTableColumn[] = [
  { id: 'name', label: 'Name', type: 'static' },
  { id: 'email', label: 'Email', type: 'static' },
  { id: 'phone', label: 'Phone', type: 'static' },
  { id: 'company', label: 'Company', type: 'static' },
  { id: 'status', label: 'Status', type: 'static' },
  { id: 'category', label: 'Category', type: 'static' },
  { id: 'createdBy', label: 'Created By', type: 'static' },
  { id: 'createdAt', label: 'Created At', type: 'static' },
  { id: 'labels', label: 'Labels', type: 'static' },
];

function formatCellValue(value: unknown): string {
  if (value === null || value === undefined || value === '') {
    return '-';
  }

  if (Array.isArray(value)) {
    const normalized = value.map((item) => String(item)).filter((item) => item.trim().length > 0);
    return normalized.length > 0 ? normalized.join(', ') : '-';
  }

  if (typeof value === 'object') {
    return JSON.stringify(value);
  }

  return String(value);
}

interface ContactsTableProps {
  contacts: Contact[];
  columns: ContactsTableColumn[];
  visibleColumnIds: string[];
  isLoading?: boolean;
  readOnly?: boolean;
  selectedIds: string[];
  deletingId?: string | null;
  onToggleSelectAll: (checked: boolean) => void;
  onToggleSelect: (contactId: string, checked: boolean) => void;
  onEdit: (contact: Contact) => void;
  onDelete: (contact: Contact) => void;
  onToggleSubscription?: (contact: Contact, enabled: boolean) => void | Promise<void>;
}

function LoadingRows({ columnCount }: { columnCount: number }) {
  return (
    <>
      {Array.from({ length: 8 }).map((_, idx) => (
        <TableRow key={idx}>
          {Array.from({ length: columnCount }).map((_, columnIndex) => (
            <TableCell key={columnIndex}>
              <Skeleton className="h-4 w-24" />
            </TableCell>
          ))}
        </TableRow>
      ))}
    </>
  );
}

// Older CSV imports kept headers such as "First Name" in customFields.
function importedText(contact: Contact, key: string): string {
  const value = contact.customFields?.[key];
  return typeof value === 'string' ? value.trim() : '';
}

function getDisplayName(contact: Contact): string {
  const first = contact.firstName?.trim() || importedText(contact, 'First Name');
  const last = contact.lastName?.trim() || importedText(contact, 'Last Name');
  return contact.fullName?.trim() || [first, last].filter(Boolean).join(' ') || 'Unnamed Contact';
}

function ContactText({ value }: { value?: string }) {
  return <span className="block max-w-60 truncate" title={value}>{value || '-'}</span>;
}

export function ContactsTable({
  contacts,
  columns,
  visibleColumnIds,
  isLoading = false,
  readOnly = false,
  selectedIds,
  deletingId,
  onToggleSelectAll,
  onToggleSelect,
  onEdit,
  onDelete,
  onToggleSubscription,
}: ContactsTableProps) {
  const [subscriptionPendingId, setSubscriptionPendingId] = useState<string | null>(null);
  const isAllSelected = contacts.length > 0 && selectedIds.length === contacts.length;
  const visibleColumns = columns.filter((column) => visibleColumnIds.includes(column.id));
  const tableColumnCount = visibleColumns.length + (readOnly ? 0 : 2);

  return (
    <Table className="whitespace-nowrap [&_td]:py-2">
      <TableHeader>
        <TableRow>
          {!readOnly ? (
            <TableHead className="w-10">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-zinc-700 bg-zinc-900"
                checked={isAllSelected}
                onChange={(event) => onToggleSelectAll(event.target.checked)}
              />
            </TableHead>
          ) : null}
          {visibleColumns.map((column) => (
            <TableHead key={column.id}>
              <ContactText value={column.label} />
            </TableHead>
          ))}
          {!readOnly ? (
            <TableHead className="sticky right-0 border-l bg-white text-center">Actions</TableHead>
          ) : null}
        </TableRow>
      </TableHeader>
      <TableBody>
        {isLoading ? (
          <LoadingRows columnCount={tableColumnCount} />
        ) : contacts.length === 0 ? (
          <TableRow>
            <TableCell colSpan={tableColumnCount} className="py-14 text-center">
              <div className="space-y-1">
                <p className="text-sm font-medium text-zinc-200">No contacts found</p>
                <p className="text-xs text-zinc-500">
                  Try adjusting filters or add a new contact.
                </p>
              </div>
            </TableCell>
          </TableRow>
        ) : (
          contacts.map((contact) => (
            <TableRow key={contact.id}>
              {!readOnly ? (
                <TableCell>
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-zinc-700 bg-zinc-900"
                    checked={selectedIds.includes(contact.id)}
                    onChange={(event) => onToggleSelect(contact.id, event.target.checked)}
                  />
                </TableCell>
              ) : null}
              {visibleColumns.map((column) => {
                if (column.type === 'custom') {
                  const customValue = column.customFieldKey
                    ? contact.customFields?.[column.customFieldKey]
                    : undefined;
                  return (
                    <TableCell key={column.id} className="text-zinc-300">
                      <ContactText value={formatCellValue(customValue)} />
                    </TableCell>
                  );
                }

                switch (column.id) {
                  case 'name':
                    return (
                      <TableCell key={column.id} className="font-medium">
                        <ContactText value={getDisplayName(contact)} />
                      </TableCell>
                    );
                  case 'email':
                    return (
                      <TableCell key={column.id} className="text-zinc-300">
                        <ContactText value={contact.email} />
                      </TableCell>
                    );
                  case 'phone':
                    return (
                      <TableCell key={column.id} className="text-zinc-300">
                        <ContactText value={contact.phone} />
                      </TableCell>
                    );
                  case 'company':
                    return (
                      <TableCell key={column.id} className="text-zinc-300">
                        <ContactText value={contact.company || importedText(contact, 'Company Name')} />
                      </TableCell>
                    );
                  case 'status':
                    return (
                      <TableCell key={column.id}>
                        <div className="flex items-center gap-2">
                          <SubscriptionStatusBadge value={contact.subscriptionStatus} />
                          {!readOnly && onToggleSubscription ? (
                            <label
                              className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-zinc-500"
                              title={
                                contact.subscriptionStatus === 'unsubscribed' ||
                                contact.subscriptionStatus === 'suppressed'
                                  ? 'Subscription disabled. Click to enable.'
                                  : 'Subscription enabled. Click to disable.'
                              }
                            >
                              <input
                                type="checkbox"
                                className="h-3.5 w-3.5 rounded border-zinc-700 bg-zinc-900"
                                disabled={subscriptionPendingId === contact.id}
                                checked={
                                  contact.subscriptionStatus !== 'unsubscribed' &&
                                  contact.subscriptionStatus !== 'suppressed'
                                }
                                onChange={async (event) => {
                                  const enabled = event.target.checked;
                                  setSubscriptionPendingId(contact.id);
                                  try {
                                    await onToggleSubscription(contact, enabled);
                                  } finally {
                                    setSubscriptionPendingId(null);
                                  }
                                }}
                              />
                              {subscriptionPendingId === contact.id
                                ? '...'
                                : contact.subscriptionStatus === 'unsubscribed' ||
                                    contact.subscriptionStatus === 'suppressed'
                                  ? 'Disabled'
                                  : 'Enabled'}
                            </label>
                          ) : null}
                        </div>
                      </TableCell>
                    );
                  case 'category':
                    return (
                      <TableCell key={column.id} className="text-xs text-zinc-300">
                        <ContactText value={contact.category} />
                      </TableCell>
                    );
                  case 'createdBy':
                    return (
                      <TableCell key={column.id} className="text-zinc-300">
                        <ContactText value={contact.createdBy?.fullName || contact.createdBy?.email} />
                      </TableCell>
                    );
                  case 'createdAt': {
                    const createdAt = contact.createdAt ? new Date(contact.createdAt) : null;
                    const formattedCreatedAt =
                      createdAt && !Number.isNaN(createdAt.getTime())
                        ? createdAt.toLocaleString()
                        : undefined;

                    return (
                      <TableCell key={column.id} className="text-zinc-300">
                        <ContactText value={formattedCreatedAt} />
                      </TableCell>
                    );
                  }
                  case 'labels':
                    return (
                      <TableCell key={column.id}>
                        <div className="flex items-center gap-1" title={contact.labels.join(', ')}>
                          {contact.labels.length === 0 ? (
                            <span className="text-xs text-zinc-500">No labels</span>
                          ) : (
                            <>
                              <span className="max-w-44 truncate rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-[11px] text-zinc-300">
                                {contact.labels[0]}
                              </span>
                              {contact.labels.length > 1 && (
                                <span className="text-xs">+{contact.labels.length - 1}</span>
                              )}
                            </>
                          )}
                        </div>
                      </TableCell>
                    );
                  default:
                    return (
                      <TableCell key={column.id} className="text-zinc-300">
                        -
                      </TableCell>
                    );
                }
              })}
              {!readOnly ? <TableCell className="sticky right-0 border-l bg-white px-2">
                <div className="flex justify-center gap-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    title="Edit contact"
                    aria-label={`Edit ${contact.email || getDisplayName(contact)}`}
                    className="size-8"
                    onClick={() => onEdit(contact)}
                  >
                    <Edit3 className="size-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    title={deletingId === contact.id ? 'Deleting...' : 'Delete contact'}
                    aria-label={`Delete ${contact.email || getDisplayName(contact)}`}
                    className="size-8 text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                    onClick={() => onDelete(contact)}
                    disabled={deletingId === contact.id}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              </TableCell> : null}
            </TableRow>
          ))
        )}
      </TableBody>
    </Table>
  );
}
