import type { ContactFormValues } from '@/lib/validators/contact';

const VALID_SUBSCRIPTION_STATUSES = new Set([
  'subscribed',
  'pending',
  'unsubscribed',
  'suppressed',
]);

export function normalizeSubscriptionStatus(value: string | undefined): string {
  if (value && VALID_SUBSCRIPTION_STATUSES.has(value)) {
    return value;
  }

  return 'subscribed';
}

export function cleanPayload(values: ContactFormValues): Record<string, unknown> {
  const normalizedSubscriptionStatus = normalizeSubscriptionStatus(values.subscriptionStatus);

  const normalizedCategory = values.category?.trim() || undefined;

  const normalizedLabels = Array.from(
    new Set(
      (values.labels ?? [])
        .map((value) => value.trim())
        .filter((value) => value.length > 0),
    ),
  );

  const resolvePrimaryPhone = () => {
    const candidates = [values.mobile, values.telephone, values.additionalNumber, values.phone];
    for (const candidate of candidates) {
      const normalized = candidate?.trim();
      if (normalized) {
        return normalized;
      }
    }

    return undefined;
  };

  const mergedCustomFields: Record<string, unknown> = {
    ...(values.customFields ?? {}),
  };

  const csvCustomFieldMap: Array<[string, string | undefined]> = [
    ['company', values.company?.trim()],
    ['country', values.country?.trim()],
    ['city', values.city?.trim()],
    ['telephone', values.telephone?.trim()],
    ['mobile', values.mobile?.trim()],
    ['additionalNumber', values.additionalNumber?.trim()],
    ['designation', values.designation?.trim()],
    ['department', values.department?.trim()],
    ['leadSource', values.leadSource?.trim()],
  ];

  for (const [key, fieldValue] of csvCustomFieldMap) {
    if (fieldValue) {
      mergedCustomFields[key] = fieldValue;
    } else if (key in mergedCustomFields) {
      delete mergedCustomFields[key];
    }
  }

  const payload: Record<string, unknown> = {
    fullName: values.fullName?.trim() || undefined,
    email: values.email?.trim() || undefined,
    phone: resolvePrimaryPhone(),
    company: values.company?.trim() || undefined,
    category: normalizedCategory,
    labels: normalizedLabels,
    customFields: Object.keys(mergedCustomFields).length ? mergedCustomFields : undefined,
    notes: values.notes?.trim() || undefined,
    subscriptionStatus: normalizedSubscriptionStatus,
  };

  return payload;
}
