// Match backend Pydantic str_strip_whitespace=True + Unicode code-point max_length checks.
// Native HTML maxLength counts UTF-16 code units and silently truncates pasted supplementary
// characters (such as emoji), so forms validate code points without truncating user input.
export const PROJECT_NAME_MAX = 100;
export const FAQ_QUESTION_MAX = 1000;
export const FAQ_ANSWER_MAX = 4000;

export function unicodeLength(value) {
  return Array.from(String(value ?? "")).length;
}

export function lengthError(value, max, label) {
  const count = unicodeLength(String(value ?? "").trim());
  if (count <= max) return "";
  return `${label} must be ${max} characters or fewer (currently ${count}).`;
}
