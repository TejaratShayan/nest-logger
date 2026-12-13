const CENSORED_VALUE = '*******';

const SENSITIVE_FIELDS = new Set([
  'password',
  'authorization',
  'authorization',
  'clientsecret',
  'client_secret',
  'access_token',
]);

const censorshipWithStars = (_value: unknown): string => {
  return CENSORED_VALUE;
};

const maskOtpIfVerificationMessage = (text: string): string => {
  if (text.includes('کد اعتبار سنجی')) {
    return text.replace(/\b\d{4,6}\b/g, CENSORED_VALUE);
  }
  return text;
};

export const censorshipObjectValue = <T>(object: T): T => {
  if (!object || typeof object !== 'object') {
    return object;
  }

  const seen = new WeakSet<object>();
  const traverse = (value: any): void => {
    if (!value || typeof value !== 'object' || seen.has(value)) {
      return;
    }

    seen.add(value);
    // keycloak password structure
    if (value.type === 'password' && value.value) {
      value.value = censorshipWithStars(value.value);
    }

    for (const key of Object.keys(value)) {
      const currentValue = value[key];

      if (SENSITIVE_FIELDS.has(key.toLowerCase()) && currentValue) {
        value[key] = censorshipWithStars(currentValue);
        continue;
      }

      if (key === 'message' && typeof currentValue === 'string') {
        value[key] = maskOtpIfVerificationMessage(currentValue);
        continue;
      }

      if (typeof currentValue === 'object') {
        traverse(currentValue);
      }
    }
  };

  traverse(object);

  return object;
};
