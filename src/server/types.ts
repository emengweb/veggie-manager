export type CycleMode = "monthly_anchor" | "fixed_30d";
export type CycleStatus = "active" | "renewed" | "expired" | "cancelled";
export type SuitabilityLevel = "suitable" | "caution" | "unsuitable";
export type MailboxMode =
  | "none"
  | "imap"
  | "gmail_oauth"
  | "graph_oauth"
  | "cfworker"
  | "icloud_url"
  | "remail"
  | "smailr"
  | "http_json"
  | "custom_url";
export type PlanRangeType = "current_month" | "next_30d" | "next_month";
export type PlanClearScope = "from_today" | "month" | "all";

export interface HolidayEntry {
  date: string; // YYYY-MM-DD
  name: string;
  isOffDay: boolean; // true = holiday off-day, false = makeup workday (调休补班)
}

export interface Tag {
  id: number;
  name: string;
  color: string;
  is_system: number;
  created_at: string;
}

export interface QuickLink {
  id: number;
  title: string;
  url: string;
  tags: string[];
  notes: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface AccountMailbox {
  id?: number;
  account_id?: number;
  label: string; // e.g. 母号, 子号1, 子号2, 子号3, 子号4, or custom
  email: string;
  email_type: string;
  mailbox_mode: MailboxMode;
  mailbox_config: string; // JSON string
  sort_order?: number;
  created_at?: string;
  updated_at?: string;
}

export interface Account {
  id: number;
  code: string; // e.g. #001
  account_name: string; // Optional display name
  email: string;
  email_type: string;
  registered_at: string | null; // YYYY-MM-DD HH:mm
  status: string; // active | archived
  notes: string;
  mailbox_mode: MailboxMode;
  mailbox_config: string; // JSON string (primary mailbox mirror)
  mailboxes?: AccountMailbox[];
  created_at: string;
  updated_at: string;
  active_cycle_count?: number;
  latest_expires_at?: string | null;
}

export interface Cycle {
  id: number;
  account_id: number;
  account_name?: string;
  account_code?: string;
  account_email?: string;
  account_mailboxes?: AccountMailbox[];
  planted_at: string; // YYYY-MM-DD HH:mm
  expires_at: string; // YYYY-MM-DD HH:mm
  cycle_mode: CycleMode;
  remind_days: number;
  cost: number;
  is_sold: number; // 0 | 1
  sale_price: number | null;
  sold_at: string | null; // YYYY-MM-DD HH:mm
  status: CycleStatus;
  muted: number; // 0 | 1
  renewed_from_id: number | null;
  notes: string;
  created_at: string;
  updated_at: string;
  tags?: Tag[];
  days_left?: number;
}

export interface PlantingSlot {
  id?: number;
  plan_month: string; // YYYY-MM
  slot_date: string; // YYYY-MM-DD
  planned_count: number;
  actual_count?: number;
  suitability?: SuitabilityEvaluation;
  is_manual?: number;
}

export interface SuitabilityEvaluation {
  plant_date: string; // YYYY-MM-DD
  expiry_date: string; // YYYY-MM-DD
  expiry_weekday: number; // 0=Sun..6=Sat
  expiry_weekday_label: string;
  level: SuitabilityLevel;
  reasons: string[];
  existing_expiry_count: number;
  holiday_name?: string;
  is_makeup_workday?: boolean;
}

export interface AppSettings {
  remind_days: number;
  default_cycle_mode: CycleMode;
  default_cost: number;
  currency_symbol: string;
  timezone: string;
  notify_time: string; // HH:mm
  holiday_buffer_before: number;
  holiday_buffer_after: number;
  makeup_workday_policy: "caution" | "suitable" | "unsuitable";
  daily_expiry_limit: number;
  webhook_enabled: boolean;
  webhook_url: string;
  webhook_secret: string;
  telegram_enabled: boolean;
  telegram_bot_token: string;
  telegram_chat_id: string;
  smtp_enabled: boolean;
  smtp_host: string;
  smtp_port: number;
  smtp_secure: boolean;
  smtp_user: string;
  smtp_pass: string;
  smtp_from: string;
  smtp_to: string;
  holiday_source_url: string;
  holiday_last_sync: string;
}

export interface MailMessage {
  id: string;
  subject: string;
  from: string;
  date: string;
  snippet: string;
  body: string;
  code?: string;
  folder?: string;
}
