const TEXT_MARK = "'";

export function asTypedText(text: string): string {
  return TEXT_MARK + text;
}

export function typedText(content: string): string | null {
  return content.startsWith(TEXT_MARK) ? content.slice(TEXT_MARK.length) : null;
}
