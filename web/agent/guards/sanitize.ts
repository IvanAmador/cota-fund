export function sanitizeText(input: string, maxChars: number): string {
  return input
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200d\u2060\ufeff]/g, "")
    .replace(/[^\S\n]+/g, " ")
    .trim()
    .slice(0, maxChars);
}
