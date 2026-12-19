export type Role = 'text' | 'dim' | 'success' | 'warning' | 'error' | 'accent';

const BG = '30;33;39';
const FG: Record<Role, string> = {
  text: '215;218;224',
  dim: '139;146;158',
  success: '127;216;143',
  warning: '229;192;123',
  error: '240;113;120',
  accent: '126;200;227',
};

export function sgr(role: Role, text: string): string {
  const bold = role === 'error' ? '1;' : '';
  return `\x1b[${bold}38;2;${FG[role]};48;2;${BG}m${text}\x1b[0m`;
}

export function paint(role: Role, text: string): string {
  if ('NO_COLOR' in process.env || !process.stdout.isTTY) {
    return text;
  }
  return sgr(role, text);
}
