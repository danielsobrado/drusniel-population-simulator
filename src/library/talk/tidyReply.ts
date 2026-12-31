const THOUGHTS = /<think>[\s\S]*?(<\/think>|$)/g;
const WHOLE_SENTENCES = /^[\s\S]*[.!?…]["'”’)]*/;

/** A model's text as somebody says it: without its thinking, and ended at the last whole sentence where the limit cut it off. */
export function tidyReply(text: string, { cutOff = false }: { readonly cutOff?: boolean } = {}): string {
  const said = text.replace(THOUGHTS, '').trim();
  if (!cutOff || !said) return said;
  return said.match(WHOLE_SENTENCES)?.[0] ?? `${said}…`;
}
