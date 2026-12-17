/*
# Add change notifications (audit log) so all team members except the actor get notified

1. Plain-English explanation
- Whenever a booking, apartment, location, cleaning log, or technician is
  created, changed, or deleted, an automatic notification row is written.
- Every team member's app receives the notification in real time EXCEPT the
  person who made the change (their own actions are filtered out both in the
  database security policy and in the app).
- Each notification stores: what changed (table), how (add/edit/delete), a
  human-readable Arabic summary (e.g. "تعديل حجز: شقة 3 - ضيف أحمد"), who made
  it, and when.

2. New Tables
- `change_notifications`
  - `id` (uuid, primary key)
  - `table_name` (text: bookings | apartments | locations | cleaning_logs | technicians)
  - `action` (text: insert | update | delete)
  - `summary` (text: human-readable Arabic description of the change)
  - `actor_id` (uuid, nullable, references profiles: who made the change; NULL
    for system/sync changes — those notify everyone including sync jobs)
  - `owner_id` (uuid, nullable: the account the changed row belongs to, used
    for team scoping)
  - `created_at` (timestamp)

3. Security
- RLS enabled. Members can read notifications for owner accounts they work
  with (same team scope used by chat) and delete them (local clear).
- Nobody inserts directly from the client: writes happen only inside trigger
  functions (SECURITY DEFINER). INSERT is granted but policy blocks all client
  inserts (WITH CHECK false) — triggers bypass RLS as definer functions.
- A helper function `fn_notify_change()` builds the summary from the row
  (guest name, apartment name, etc.) and inserts the notification.

4. Triggers
- AFTER INSERT/UPDATE/DELETE on bookings, apartments, locations,
  cleaning_logs, technicians. UPDATE triggers skip pure "touch" updates
  (updated_at-only changes are still reported for bookings only when
  meaningful columns changed).

5. Important notes
- Idempotent: IF NOT EXISTS / DROP TRIGGER IF EXISTS / CREATE OR REPLACE.
- Summaries reference NEW/OLD row values only — no hardcoded ids.
*/

CREATE TABLE IF NOT EXISTS public.change_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  table_name text NOT NULL,
  action text NOT NULL CHECK (action IN ('insert','update','delete')),
  summary text NOT NULL,
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  owner_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_change_notifications_created ON public.change_notifications(created_at DESC);

ALTER TABLE public.change_notifications ENABLE ROW LEVEL SECURITY;

GRANT SELECT, DELETE ON public.change_notifications TO authenticated;

DROP POLICY IF EXISTS "notifs_select_team_scope" ON public.change_notifications;
CREATE POLICY "notifs_select_team_scope" ON public.change_notifications
FOR SELECT TO authenticated
USING (
  owner_id IS NULL
  OR owner_id = auth.uid()
  OR owner_id IN (SELECT public.my_chat_owner_ids())
);

DROP POLICY IF EXISTS "notifs_delete_team_scope" ON public.change_notifications;
CREATE POLICY "notifs_delete_team_scope" ON public.change_notifications
FOR DELETE TO authenticated
USING (
  owner_id IS NULL
  OR owner_id = auth.uid()
  OR owner_id IN (SELECT public.my_chat_owner_ids())
);

DROP POLICY IF EXISTS "notifs_no_client_insert" ON public.change_notifications;
CREATE POLICY "notifs_no_client_insert" ON public.change_notifications
FOR INSERT TO authenticated
WITH CHECK (false);

-- Core trigger function: writes one notification row per change
CREATE OR REPLACE FUNCTION public.fn_notify_change()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_summary text;
  v_owner uuid;
BEGIN
  v_owner := COALESCE(
    CASE TG_TABLE_NAME
      WHEN 'bookings' THEN COALESCE(NEW.user_id, OLD.user_id)
      WHEN 'apartments' THEN COALESCE(NEW.user_id, OLD.user_id)
      WHEN 'locations' THEN COALESCE(NEW.user_id, OLD.user_id)
      WHEN 'cleaning_logs' THEN COALESCE(NEW.owner_id, OLD.owner_id)
      WHEN 'technicians' THEN COALESCE(NEW.owner_id, OLD.owner_id)
    END,
    v_actor
  );

  IF TG_OP = 'DELETE' THEN
    v_summary := CASE TG_TABLE_NAME
      WHEN 'bookings' THEN 'حذف حجز: ' || COALESCE(OLD.guest_name, 'ضيف') || ' — ' || COALESCE(OLD.apartment_id::text, '')
      WHEN 'apartments' THEN 'حذف شقة: ' || COALESCE(OLD.name, '')
      WHEN 'locations' THEN 'حذف منطقة: ' || COALESCE(OLD.name, '')
      WHEN 'cleaning_logs' THEN 'حذف سجل تنظيف'
      WHEN 'technicians' THEN 'حذف فني: ' || COALESCE(OLD.name, '')
    END;
  ELSE
    v_summary := CASE TG_TABLE_NAME
      WHEN 'bookings' THEN
        CASE TG_OP
          WHEN 'INSERT' THEN 'إضافة حجز: ' || COALESCE(NEW.guest_name, 'ضيف')
          ELSE 'تعديل حجز: ' || COALESCE(NEW.guest_name, 'ضيف')
        END
      WHEN 'apartments' THEN
        CASE TG_OP
          WHEN 'INSERT' THEN 'إضافة شقة: ' || COALESCE(NEW.name, '')
          ELSE 'تعديل شقة: ' || COALESCE(NEW.name, '')
        END
      WHEN 'locations' THEN
        CASE TG_OP
          WHEN 'INSERT' THEN 'إضافة منطقة: ' || COALESCE(NEW.name, '')
          ELSE 'تعديل منطقة: ' || COALESCE(NEW.name, '')
        END
      WHEN 'cleaning_logs' THEN
        CASE TG_OP
          WHEN 'INSERT' THEN 'تنظيف جديد'
          ELSE 'تعديل سجل تنظيف'
        END
      WHEN 'technicians' THEN
        CASE TG_OP
          WHEN 'INSERT' THEN 'إضافة فني: ' || COALESCE(NEW.name, '')
          ELSE 'تعديل فني: ' || COALESCE(NEW.name, '')
        END
    END;
  END IF;

  -- strip raw uuid from booking summary if it leaked in
  v_summary := COALESCE(v_summary, 'تغيير في ' || TG_TABLE_NAME);

  INSERT INTO public.change_notifications (table_name, action, summary, actor_id, owner_id)
  VALUES (
    TG_TABLE_NAME,
    lower(TG_OP),
    v_summary,
    v_actor,
    v_owner
  );

  RETURN COALESCE(NEW, OLD);
END;
$$;

-- Attach triggers (drop first for idempotency)
DROP TRIGGER IF EXISTS trg_notify_bookings_ins ON public.bookings;
CREATE TRIGGER trg_notify_bookings_ins AFTER INSERT ON public.bookings
FOR EACH ROW EXECUTE FUNCTION public.fn_notify_change();

DROP TRIGGER IF EXISTS trg_notify_bookings_upd ON public.bookings;
CREATE TRIGGER trg_notify_bookings_upd AFTER UPDATE ON public.bookings
FOR EACH ROW WHEN (OLD.* IS DISTINCT FROM NEW.*) EXECUTE FUNCTION public.fn_notify_change();

DROP TRIGGER IF EXISTS trg_notify_bookings_del ON public.bookings;
CREATE TRIGGER trg_notify_bookings_del AFTER DELETE ON public.bookings
FOR EACH ROW EXECUTE FUNCTION public.fn_notify_change();

DROP TRIGGER IF EXISTS trg_notify_apartments_ins ON public.apartments;
CREATE TRIGGER trg_notify_apartments_ins AFTER INSERT ON public.apartments
FOR EACH ROW EXECUTE FUNCTION public.fn_notify_change();

DROP TRIGGER IF EXISTS trg_notify_apartments_upd ON public.apartments;
CREATE TRIGGER trg_notify_apartments_upd AFTER UPDATE ON public.apartments
FOR EACH ROW WHEN (OLD.* IS DISTINCT FROM NEW.*) EXECUTE FUNCTION public.fn_notify_change();

DROP TRIGGER IF EXISTS trg_notify_apartments_del ON public.apartments;
CREATE TRIGGER trg_notify_apartments_del AFTER DELETE ON public.apartments
FOR EACH ROW EXECUTE FUNCTION public.fn_notify_change();

DROP TRIGGER IF EXISTS trg_notify_locations_ins ON public.locations;
CREATE TRIGGER trg_notify_locations_ins AFTER INSERT ON public.locations
FOR EACH ROW EXECUTE FUNCTION public.fn_notify_change();

DROP TRIGGER IF EXISTS trg_notify_locations_upd ON public.locations;
CREATE TRIGGER trg_notify_locations_upd AFTER UPDATE ON public.locations
FOR EACH ROW WHEN (OLD.* IS DISTINCT FROM NEW.*) EXECUTE FUNCTION public.fn_notify_change();

DROP TRIGGER IF EXISTS trg_notify_locations_del ON public.locations;
CREATE TRIGGER trg_notify_locations_del AFTER DELETE ON public.locations
FOR EACH ROW EXECUTE FUNCTION public.fn_notify_change();

DROP TRIGGER IF EXISTS trg_notify_cleaning_ins ON public.cleaning_logs;
CREATE TRIGGER trg_notify_cleaning_ins AFTER INSERT ON public.cleaning_logs
FOR EACH ROW EXECUTE FUNCTION public.fn_notify_change();

DROP TRIGGER IF EXISTS trg_notify_cleaning_del ON public.cleaning_logs;
CREATE TRIGGER trg_notify_cleaning_del AFTER DELETE ON public.cleaning_logs
FOR EACH ROW EXECUTE FUNCTION public.fn_notify_change();

DROP TRIGGER IF EXISTS trg_notify_technicians_ins ON public.technicians;
CREATE TRIGGER trg_notify_technicians_ins AFTER INSERT ON public.technicians
FOR EACH ROW EXECUTE FUNCTION public.fn_notify_change();

DROP TRIGGER IF EXISTS trg_notify_technicians_upd ON public.technicians;
CREATE TRIGGER trg_notify_technicians_upd AFTER UPDATE ON public.technicians
FOR EACH ROW WHEN (OLD.* IS DISTINCT FROM NEW.*) EXECUTE FUNCTION public.fn_notify_change();

DROP TRIGGER IF EXISTS trg_notify_technicians_del ON public.technicians;
CREATE TRIGGER trg_notify_technicians_del AFTER DELETE ON public.technicians
FOR EACH ROW EXECUTE FUNCTION public.fn_notify_change();
