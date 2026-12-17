/*
# Fix fn_notify_change trigger: no owner_id field on locations

1. Problem
- Adding a location failed with: record "new" has no field "owner_id" (SQLSTATE 42703).
- The trigger function used one combined CASE expression inside COALESCE, so Postgres
  planned all branches for every table — including `NEW.owner_id` which exists on
  cleaning_logs/technicians but NOT on locations/apartments/bookings.
2. Fix
- Rewrote public.fn_notify_change() so each table reads only its own owner column
  (user_id for bookings/apartments/locations, owner_id for cleaning_logs/technicians).
- No schema changes, no policy changes, no grants changes.
3. Security
- Function stays SECURITY DEFINER with search_path = public; ACLs unchanged.
*/

CREATE OR REPLACE FUNCTION public.fn_notify_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_summary text;
  v_owner uuid;
BEGIN
  IF TG_TABLE_NAME IN ('bookings','apartments','locations') THEN
    v_owner := COALESCE(NEW.user_id, OLD.user_id, v_actor);
  ELSIF TG_TABLE_NAME IN ('cleaning_logs','technicians') THEN
    v_owner := COALESCE(NEW.owner_id, OLD.owner_id, v_actor);
  ELSE
    v_owner := v_actor;
  END IF;

  IF TG_OP = 'DELETE' THEN
    CASE TG_TABLE_NAME
      WHEN 'bookings' THEN v_summary := 'حذف حجز: ' || COALESCE(OLD.guest_name, 'ضيف') || ' — ' || COALESCE(OLD.apartment_id::text, '');
      WHEN 'apartments' THEN v_summary := 'حذف شقة: ' || COALESCE(OLD.name, '');
      WHEN 'locations' THEN v_summary := 'حذف منطقة: ' || COALESCE(OLD.name, '');
      WHEN 'cleaning_logs' THEN v_summary := 'حذف سجل تنظيف';
      WHEN 'technicians' THEN v_summary := 'حذف فني: ' || COALESCE(OLD.name, '');
      ELSE v_summary := NULL;
    END CASE;
  ELSE
    CASE TG_TABLE_NAME
      WHEN 'bookings' THEN
        IF TG_OP = 'INSERT' THEN v_summary := 'إضافة حجز: ' || COALESCE(NEW.guest_name, 'ضيف');
        ELSE v_summary := 'تعديل حجز: ' || COALESCE(NEW.guest_name, 'ضيف'); END IF;
      WHEN 'apartments' THEN
        IF TG_OP = 'INSERT' THEN v_summary := 'إضافة شقة: ' || COALESCE(NEW.name, '');
        ELSE v_summary := 'تعديل شقة: ' || COALESCE(NEW.name, ''); END IF;
      WHEN 'locations' THEN
        IF TG_OP = 'INSERT' THEN v_summary := 'إضافة منطقة: ' || COALESCE(NEW.name, '');
        ELSE v_summary := 'تعديل منطقة: ' || COALESCE(NEW.name, ''); END IF;
      WHEN 'cleaning_logs' THEN
        IF TG_OP = 'INSERT' THEN v_summary := 'تنظيف جديد';
        ELSE v_summary := 'تعديل سجل تنظيف'; END IF;
      WHEN 'technicians' THEN
        IF TG_OP = 'INSERT' THEN v_summary := 'إضافة فني: ' || COALESCE(NEW.name, '');
        ELSE v_summary := 'تعديل فني: ' || COALESCE(NEW.name, ''); END IF;
      ELSE v_summary := NULL;
    END CASE;
  END IF;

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
$function$;
