type Field = {
  type?: "text" | "email" | "phone" | "date" | "number";
  required?: boolean;
  maxLength?: number;
  minLength?: number;
  choices?: readonly string[];
};
export interface FormDefinition {
  fields: Record<string, Field>;
  whatsapp?: {
    recipients: readonly string[];
    template: string;
    language: string;
    body: readonly string[];
  };
  successRedirect?: string;
}
export type Options = {
  siteId: string;
  turnstile: { siteKey: string };
  forms?: Record<string, FormDefinition>;
} & (
  | FormDefinition
  | { fields?: never; forms: Record<string, FormDefinition> }
);

const identifier = /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/;
function check(ok: unknown, key: string) {
  if (!ok) throw new Error("Invalid astro-forms configuration for " + key);
}
export function definitions(options: Options) {
  check(
    identifier.test(options.siteId) &&
      options.siteId &&
      options.turnstile.siteKey,
    "site",
  );
  const forms = { ...options.forms };
  if (options.fields) {
    check(!forms.default, "duplicate default form");
    const { fields, whatsapp, successRedirect } = options;
    forms.default = { fields, whatsapp, successRedirect };
  }
  check(Object.keys(forms).length, "forms");
  for (const [id, { fields, whatsapp, successRedirect }] of Object.entries(
    forms,
  )) {
    check(
      identifier.test(id) && id.length <= 32 && Object.keys(fields).length,
      id,
    );
    if (successRedirect !== undefined)
      check(
        /^\/(?!\/)/.test(successRedirect) &&
          !/[\\\s\x00-\x1f]/.test(successRedirect),
        id,
      );
    for (const [key, rule] of Object.entries(fields)) {
      check(
        identifier.test(key) &&
          key !== "cf-turnstile-response" &&
          ["text", "email", "phone", "date", "number"].includes(
            rule.type ?? "text",
          ) &&
          Number.isInteger(rule.maxLength ?? 1) &&
          Number.isInteger(rule.minLength ?? 0) &&
          (rule.minLength ?? 0) >= 0 &&
          (rule.maxLength ?? 1024) >= (rule.minLength ?? 1),
        key,
      );
    }
    if (whatsapp) {
      const { recipients, template, language, body } = whatsapp;
      check(
        recipients.length &&
          recipients.length <= 10 &&
          new Set(recipients).size === recipients.length &&
          recipients.every(
            (n) => typeof n === "string" && /^[1-9]\d{6,14}$/.test(n),
          ) &&
          /^[a-z0-9_]+$/.test(template) &&
          /^[a-z]{2,3}(_[A-Z]{2})?$/.test(language) &&
          body.every((key) => Object.hasOwn(fields, key)),
        id,
      );
    }
  }
  return forms;
}

export function validate({ fields }: FormDefinition, input: URLSearchParams) {
  const data: Record<string, string> = Object.create(null);
  const errors: Record<string, string> = Object.create(null);
  for (const key of input.keys()) {
    if (
      (!Object.hasOwn(fields, key) && key !== "cf-turnstile-response") ||
      input.getAll(key).length !== 1
    )
      errors._form = "Unexpected or repeated field.";
  }
  for (const [key, rule] of Object.entries(fields)) {
    const value = (input.get(key) ?? "")
      .normalize("NFC")
      .replace(/\r\n?/g, "\n")
      .trim();
    const type =
      rule.type ?? (key === "email" || key === "phone" ? key : "text");
    if (!value) {
      if (rule.required) errors[key] = "Required.";
      continue;
    }
    if (
      /[\x00-\x08\x0b-\x1f\x7f]/.test(value) ||
      value.length > (rule.maxLength ?? 1024) ||
      value.length < (rule.minLength ?? 0) ||
      (rule.choices && !rule.choices.includes(value))
    )
      errors[key] = "Invalid value or length.";
    else if (
      type === "email" &&
      (value.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))
    )
      errors[key] = "Invalid email.";
    else if (
      type === "phone" &&
      (!/^\+?[0-9 ().-]+$/.test(value) ||
        !/^\d{7,15}$/.test(value.replace(/\D/g, "")))
    )
      errors[key] = "Invalid phone.";
    else if (
      type === "date" &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(value) ||
        new Date(value).toJSON()?.slice(0, 10) !== value)
    )
      errors[key] = "Invalid date.";
    else if (type === "number" && !/^-?\d+(\.\d+)?$/.test(value))
      errors[key] = "Invalid number.";
    else data[key] = value;
  }
  return { data, errors };
}
