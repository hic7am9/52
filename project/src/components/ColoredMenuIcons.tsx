interface IconProps {
  size?: number | string;
  className?: string;
}

/** Squircle badge with vertical gradient + top gloss, glyph drawn on top */
function Badge({ from, to, size, id, children }: { from: string; to: string; size: number | string; id: string; children: React.ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <defs>
        <linearGradient id={`grad-${id}`} x1="12" y1="1" x2="12" y2="23" gradientUnits="userSpaceOnUse">
          <stop stopColor={from} />
          <stop offset="1" stopColor={to} />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="22" height="22" rx="7" fill={`url(#grad-${id})`} />
      <rect x="2.75" y="2" width="18.5" height="9" rx="4.5" fill="#ffffff" opacity="0.14" />
      {children}
    </svg>
  );
}

/** Dollar sign with coins — external money received (replaces WhatsApp icon) */
export function DollarColoredIcon({ size = 20 }: IconProps) {
  return (
    <Badge from="#34d399" to="#047857" size={size} id="dollar">
      <path d="M12 5v14" stroke="#ffffff" strokeWidth="1.7" strokeLinecap="round" />
      <path
        d="M15.6 8.6c-.7-1.1-2-1.7-3.6-1.7-1.9 0-3.4 1-3.4 2.5 0 3.4 7 1.9 7 5.2 0 1.6-1.6 2.7-3.6 2.7-1.7 0-3.1-.7-3.8-1.9"
        stroke="#ffffff"
        strokeWidth="1.7"
        strokeLinecap="round"
        fill="none"
      />
    </Badge>
  );
}

/** Banknotes with coin — external, directly-paid bookings */
export function CashPaidIcon({ size = 20 }: IconProps) {
  return (
    <Badge from="#4ade80" to="#15803d" size={size} id="cash">
      <rect x="4.2" y="8.2" width="15.6" height="9.2" rx="1.6" stroke="#ffffff" strokeWidth="1.5" fill="none" />
      <circle cx="12" cy="12.8" r="2.2" stroke="#ffffff" strokeWidth="1.4" fill="none" />
      <path d="M6.9 10.7h.01M17.1 14.9h.01" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" />
      <path d="M6.8 6h12.4" stroke="#ffffff" strokeWidth="1.5" strokeLinecap="round" opacity="0.75" />
    </Badge>
  );
}

/** Warm bohemian glyph palette: golden amber + deep espresso */
const GOLD = '#F5B841';
const ESPRESSO = '#3D2314';

/** Clipboard with clock — work schedule · sage bohemian */
export function ScheduleColoredIcon({ size = 20 }: IconProps) {
  return (
    <Badge from="#8FAE72" to="#43602F" size={size} id="schedule">
      <rect x="5.6" y="4.8" width="12.8" height="15.4" rx="2.2" stroke={GOLD} strokeWidth="1.8" fill="none" />
      <rect x="9.3" y="3.2" width="5.4" height="3.2" rx="1.2" fill={ESPRESSO} />
      <circle cx="12" cy="12.6" r="3.2" stroke={ESPRESSO} strokeWidth="1.6" fill="none" />
      <path d="M12 10.9v1.7l1.3 0.9" stroke={ESPRESSO} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <circle cx="16.9" cy="17.4" r="1" fill={GOLD} />
    </Badge>
  );
}

/** Calendar with sun dots — terracotta bohemian */
export function CalendarColoredIcon({ size = 20 }: IconProps) {
  return (
    <Badge from="#E08A5E" to="#9C4A24" size={size} id="calendar">
      <rect x="4.6" y="6" width="14.8" height="13.6" rx="2.2" stroke={GOLD} strokeWidth="1.8" fill="none" />
      <path d="M4.6 10.2h14.8" stroke={GOLD} strokeWidth="1.8" />
      <path d="M8.8 4v3.2M15.2 4v3.2" stroke={ESPRESSO} strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="9" cy="14.2" r="1.3" fill={GOLD} />
      <circle cx="12.5" cy="14.2" r="1.3" fill={ESPRESSO} />
      <circle cx="16" cy="14.2" r="1.3" fill={GOLD} />
      <circle cx="9" cy="17" r="1.3" fill={ESPRESSO} />
      <circle cx="12.5" cy="17" r="1.3" fill={GOLD} />
    </Badge>
  );
}

/** Door with handle — checkout · mustard bohemian with espresso glyph */
export function DoorColoredIcon({ size = 20 }: IconProps) {
  return (
    <Badge from="#EDBE55" to="#9C6D14" size={size} id="door">
      <path d="M8 19.5V5.8A1.8 1.8 0 0 1 9.8 4h4.4A1.8 1.8 0 0 1 16 5.8v13.7" stroke={ESPRESSO} strokeWidth="1.8" fill="none" strokeLinecap="round" />
      <path d="M5.2 19.5h13.6" stroke={ESPRESSO} strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="13.6" cy="12.2" r="1.3" fill={ESPRESSO} stroke={GOLD} strokeWidth="0.9" />
      <path d="M7.2 7.2h-1M7.2 16.8h-1" stroke={ESPRESSO} strokeWidth="1.6" strokeLinecap="round" />
    </Badge>
  );
}

/** Wallet — guest archive · plum bohemian */
export function ArchiveColoredIcon({ size = 20 }: IconProps) {
  return (
    <Badge from="#B06B9E" to="#5C2A52" size={size} id="archive">
      <rect x="3.8" y="7" width="16.4" height="12.2" rx="2.2" stroke={GOLD} strokeWidth="1.8" fill="none" />
      <path d="M3.8 10.6h16.4" stroke={GOLD} strokeWidth="1.8" />
      <circle cx="15.8" cy="14.6" r="1.6" fill={ESPRESSO} stroke={GOLD} strokeWidth="0.9" />
      <path d="M6.2 5.2h4" stroke={ESPRESSO} strokeWidth="1.6" strokeLinecap="round" />
    </Badge>
  );
}

/** Wrench — technicians · copper-bohemian */
export function TechniciansColoredIcon({ size = 20 }: IconProps) {
  return (
    <Badge from="#C97B4A" to="#6B3410" size={size} id="technicians">
      <path d="M14.8 6.2a3.2 3.2 0 0 0-4.3 4L5.6 15a1.6 1.6 0 1 0 2.3 2.3l4.9-4.9a3.2 3.2 0 0 0 4-4.3l-2.2 2.2-1.9-.5-.5-1.9 2.6-1.7Z" stroke={GOLD} strokeWidth="1.6" fill="none" strokeLinejoin="round" />
      <circle cx="7" cy="17" r="0.9" fill={GOLD} />
    </Badge>
  );
}

/** File with rising chart — reports hub */
export function ReportsColoredIcon({ size = 20 }: IconProps) {
  return (
    <Badge from="#22d3ee" to="#0e7490" size={size} id="reports">
      <path d="M7 3.8h6.6L18 8.2V19a1.2 1.2 0 0 1-1.2 1.2H7A1.2 1.2 0 0 1 5.8 19V5a1.2 1.2 0 0 1 1.2-1.2Z" stroke="#ffffff" strokeWidth="1.5" fill="none" strokeLinejoin="round" />
      <path d="M13.6 3.8v4.4H18" stroke="#ffffff" strokeWidth="1.5" fill="none" strokeLinejoin="round" />
      <path d="M8.6 16.6v-2.4M11.4 16.6v-4.2M14.2 16.6v-3" stroke="#ffffff" strokeWidth="1.6" strokeLinecap="round" />
    </Badge>
  );
}

/** Sparkle burst — cleaning log */
export function CleaningColoredIcon({ size = 20 }: IconProps) {
  return (
    <Badge from="#4ade80" to="#166534" size={size} id="cleaning">
      <path d="M11 4.8l1.5 4.2 4.2 1.5-4.2 1.5L11 16.2l-1.5-4.2-4.2-1.5 4.2-1.5L11 4.8Z" fill="#ffffff" />
      <path d="M17.3 14.9l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8.8-2Z" fill="#ffffff" opacity="0.9" />
    </Badge>
  );
}

/** People — team */
export function TeamColoredIcon({ size = 20 }: IconProps) {
  return (
    <Badge from="#fb923c" to="#c2410c" size={size} id="team">
      <circle cx="9.4" cy="9.2" r="2.7" stroke="#ffffff" strokeWidth="1.5" fill="none" />
      <path d="M4.4 18.2c.7-2.8 2.7-4.4 5-4.4s4.3 1.6 5 4.4" stroke="#ffffff" strokeWidth="1.5" fill="none" strokeLinecap="round" />
      <circle cx="16.6" cy="9.8" r="2" stroke="#ffffff" strokeWidth="1.4" fill="none" />
      <path d="M16.9 14.1c1.7.3 2.9 1.6 3.3 3.5" stroke="#ffffff" strokeWidth="1.4" fill="none" strokeLinecap="round" />
    </Badge>
  );
}

/** Shield with check — admin */
export function AdminColoredIcon({ size = 20 }: IconProps) {
  return (
    <Badge from="#94a3b8" to="#334155" size={size} id="admin">
      <path d="M12 3.8l6.7 2.5v5.2c0 4.3-2.8 7.2-6.7 8.7-3.9-1.5-6.7-4.4-6.7-8.7V6.3L12 3.8Z" fill="#ffffff" opacity="0.22" />
      <path d="M12 3.8l6.7 2.5v5.2c0 4.3-2.8 7.2-6.7 8.7-3.9-1.5-6.7-4.4-6.7-8.7V6.3L12 3.8Z" stroke="#ffffff" strokeWidth="1.5" fill="none" strokeLinejoin="round" />
      <path d="M9.1 12.1l2.1 2.1 3.7-4" stroke="#ffffff" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </Badge>
  );
}

/** Gear — settings */
export function SettingsColoredIcon({ size = 20 }: IconProps) {
  return (
    <Badge from="#cbd5e1" to="#475569" size={size} id="settings">
      <circle cx="12" cy="12" r="3.1" stroke="#ffffff" strokeWidth="1.5" fill="none" />
      <circle cx="12" cy="12" r="1" fill="#ffffff" />
      <path d="M12 4.4v2.2M12 17.4v2.2M4.4 12h2.2M17.4 12h2.2M6.6 6.6l1.6 1.6M15.8 15.8l1.6 1.6M17.4 6.6l-1.6 1.6M8.2 15.8l-1.6 1.6" stroke="#ffffff" strokeWidth="1.7" strokeLinecap="round" />
    </Badge>
  );
}

/** Door with arrow out — sign out */
export function LogoutColoredIcon({ size = 20 }: IconProps) {
  return (
    <Badge from="#fb7185" to="#be123c" size={size} id="logout">
      <path d="M10.2 5.2H7A1.6 1.6 0 0 0 5.4 6.8v10.4A1.6 1.6 0 0 0 7 18.8h3.2" stroke="#ffffff" strokeWidth="1.5" fill="none" strokeLinecap="round" />
      <path d="M13.8 8.4L17.4 12l-3.6 3.6M17.2 12H9.6" stroke="#ffffff" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </Badge>
  );
}

/** Layered buildings — my accounts (multi-select switcher) */
export function AccountsColoredIcon({ size = 20 }: IconProps) {
  return (
    <Badge from="#38bdf8" to="#0369a1" size={size} id="accounts">
      <rect x="5" y="8.6" width="6.4" height="10" rx="1" stroke="#ffffff" strokeWidth="1.5" fill="none" />
      <path d="M8.2 11.4h.01M8.2 14.2h.01M8.2 16.6h.01" stroke="#ffffff" strokeWidth="1.4" strokeLinecap="round" />
      <rect x="12.6" y="5.4" width="6.4" height="13.2" rx="1" stroke="#ffffff" strokeWidth="1.5" fill="none" />
      <path d="M15.8 8.4h.01M15.8 11.2h.01M15.8 14h.01M14 16.6h3.6" stroke="#ffffff" strokeWidth="1.4" strokeLinecap="round" />
    </Badge>
  );
}

/** Chat bubbles — team groups & messaging */
export function ChatColoredIcon({ size = 20 }: IconProps) {
  return (
    <Badge from="#a78bfa" to="#6d28d9" size={size} id="chat">
      <path d="M4.6 7.2A2.4 2.4 0 0 1 7 4.8h10a2.4 2.4 0 0 1 2.4 2.4v6.2a2.4 2.4 0 0 1-2.4 2.4H9.6l-3.8 3.4v-3.4H7a2.4 2.4 0 0 1-2.4-2.4V7.2Z" stroke="#ffffff" strokeWidth="1.5" fill="none" strokeLinejoin="round" />
      <path d="M8.4 9.2h7.2M8.4 12h4.4" stroke="#ffffff" strokeWidth="1.4" strokeLinecap="round" />
    </Badge>
  );
}
