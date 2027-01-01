export const PASSWORD_REQUIREMENTS = [
  { id: "length", label: "At least 12 characters", test: (value: string) => value.length >= 12 },
  { id: "case", label: "Uppercase and lowercase letters", test: (value: string) => /[A-Z]/.test(value) && /[a-z]/.test(value) },
  { id: "number", label: "A number", test: (value: string) => /\d/.test(value) },
  { id: "symbol", label: "A symbol", test: (value: string) => /[^A-Za-z0-9]/.test(value) },
] as const;

export function getPasswordChecks(password: string) {
  return PASSWORD_REQUIREMENTS.map(({ id, label, test }) => ({ id, label, ok: test(password) }));
}

export function isStrongPassword(password: string) {
  return PASSWORD_REQUIREMENTS.every(({ test }) => test(password));
}
