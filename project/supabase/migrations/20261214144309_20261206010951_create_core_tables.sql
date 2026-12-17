/*
# Core PMS tables (profiles, locations, apartments, bookings, guests_archive, deleted_bookings)

1. Plain-English explanation
The application database was empty, which made the app hang on its loading
screen (every startup query failed). This migration creates the core data
tables the frontend reads and writes: user profiles, locations, apartments,
bookings, archived guests, and iCal deletion markers.

2. New tables
- `profiles`: one row per auth user (id = auth.users.id), full_name, email,
  phone, role ('user'|'admin'), account_status
  ('active'|'pending'|'blocked'|'suspended'|'expired'),
  subscription_ends_at, blocked_reason, last_sign_in_at.
- `locations`: apartment locations with a display order, owner-scoped.
- `apartments`: rental units with status
  ('occupied'|'ready'|'not_ready'|'maintenance'), optional iCal url,
  current_booking_id link, owner-scoped.
- `bookings`: reservations with guest info, source
  ('airbnb'|'gathern'|'whatsapp'|'direct'), dates, price/balance/paid,
  payment_method, soft-delete flag `archived`, iCal sync fields, attachment.
- `guests_archive`: denormalized history of checked-out bookings with rating.
- `deleted_bookings`: markers for bookings removed from the external iCal feed.

3. Modified tables
- `auth.users`: a trigger `on_auth_user_created` inserts a matching
  `profiles` row on signup, copying full_name/phone from user metadata
  (account_status defaults to 'active' so new signups can use the app).
- Updates `profiles.last_sign_in_at` on each login via trigger.

4. Security
- RLS enabled on every new table.
- `profiles`: users read/update their own row only.
- All data tables: owner-scoped CRUD via user_id = auth.uid(), with
  user_id defaulted to auth.uid() so client inserts that omit it succeed.
  Team sharing (owner sees data, members act) is handled in a later migration.
- Grants to `authenticated` (this app requires sign-in).

5. Important notes
- All statements are idempotent (IF NOT EXISTS / drop-then-create policies).
- No hard FK on apartments.current_booking_id to allow bookings to be
  deleted while referenced.
*/

-- ---------- profiles ----------
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  phone text,
  role text NOT NULL DEFAULT 'user'
    CHECK (role IN ('user','admin')),
  account_status text NOT NULL DEFAULT 'active'
    CHECK (account_status IN ('active','pending','blocked','suspended','expired')),
  subscription_ends_at timestamptz,
  blocked_reason text,
  last_sign_in_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE ON public.profiles TO authenticated;

DROP POLICY IF EXISTS "Users can read own profile" ON public.profiles;
CREATE POLICY "Users can read own profile"
ON public.profiles FOR SELECT
TO authenticated
USING (auth.uid() = id);

DROP POLICY IF EXISTS "Users can insert own profile" ON public.profiles;
CREATE POLICY "Users can insert own profile"
ON public.profiles FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
CREATE POLICY "Users can update own profile"
ON public.profiles FOR UPDATE
TO authenticated
USING (auth.uid() = id)
WITH CHECK (auth.uid() = id);

-- ---------- create profile on signup / track sign-in ----------
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, email, phone)
  VALUES (
    NEW.id,
    coalesce(NEW.raw_user_meta_data ->> 'full_name', ''),
    coalesce(NEW.email, ''),
    NEW.raw_user_meta_data ->> 'phone'
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

CREATE OR REPLACE FUNCTION public.handle_user_signin()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.profiles
  SET last_sign_in_at = NEW.last_sign_in_at
  WHERE id = NEW.id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_signin ON auth.users;
CREATE TRIGGER on_auth_user_signin
AFTER UPDATE OF last_sign_in_at ON auth.users
FOR EACH ROW
WHEN (NEW.last_sign_in_at IS NOT NULL)
EXECUTE FUNCTION public.handle_user_signin();

-- ---------- locations ----------
CREATE TABLE IF NOT EXISTS public.locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  name text NOT NULL,
  display_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.locations ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.locations TO authenticated;

DROP POLICY IF EXISTS "select_own_locations" ON public.locations;
CREATE POLICY "select_own_locations"
ON public.locations FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_locations" ON public.locations;
CREATE POLICY "insert_own_locations"
ON public.locations FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "update_own_locations" ON public.locations;
CREATE POLICY "update_own_locations"
ON public.locations FOR UPDATE
TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "delete_own_locations" ON public.locations;
CREATE POLICY "delete_own_locations"
ON public.locations FOR DELETE
TO authenticated
USING (auth.uid() = user_id);

-- ---------- apartments ----------
CREATE TABLE IF NOT EXISTS public.apartments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  location_id uuid REFERENCES public.locations(id) ON DELETE SET NULL,
  name text NOT NULL,
  apt_number text,
  unit_type text,
  building_number text,
  floor_number text,
  maps_url text,
  airbnb_account text,
  display_order integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'ready'
    CHECK (status IN ('occupied','ready','not_ready','maintenance')),
  maintenance_note text,
  current_booking_id uuid,
  ical_url text,
  airbnb_listing_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.apartments ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.apartments TO authenticated;

DROP POLICY IF EXISTS "select_own_apartments" ON public.apartments;
CREATE POLICY "select_own_apartments"
ON public.apartments FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_apartments" ON public.apartments;
CREATE POLICY "insert_own_apartments"
ON public.apartments FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "update_own_apartments" ON public.apartments;
CREATE POLICY "update_own_apartments"
ON public.apartments FOR UPDATE
TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "delete_own_apartments" ON public.apartments;
CREATE POLICY "delete_own_apartments"
ON public.apartments FOR DELETE
TO authenticated
USING (auth.uid() = user_id);

-- ---------- bookings ----------
CREATE TABLE IF NOT EXISTS public.bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  apartment_id uuid NOT NULL REFERENCES public.apartments(id) ON DELETE CASCADE,
  guest_name text NOT NULL,
  guest_phone text,
  guest_email text,
  source text NOT NULL DEFAULT 'whatsapp'
    CHECK (source IN ('airbnb','gathern','whatsapp','direct')),
  check_in date NOT NULL,
  check_out date NOT NULL,
  total_price numeric,
  balance numeric NOT NULL DEFAULT 0,
  paid boolean NOT NULL DEFAULT true,
  payment_method text
    CHECK (payment_method IN ('cash','bank_transfer','visa','mada')),
  notes text,
  archived boolean NOT NULL DEFAULT false,
  external_uid text,
  sync_source text,
  attachment_url text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_bookings_apartment ON public.bookings (apartment_id);
CREATE INDEX IF NOT EXISTS idx_bookings_check_in ON public.bookings (check_in);
CREATE INDEX IF NOT EXISTS idx_bookings_user ON public.bookings (user_id);

ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.bookings TO authenticated;

DROP POLICY IF EXISTS "select_own_bookings" ON public.bookings;
CREATE POLICY "select_own_bookings"
ON public.bookings FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_bookings" ON public.bookings;
CREATE POLICY "insert_own_bookings"
ON public.bookings FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "update_own_bookings" ON public.bookings;
CREATE POLICY "update_own_bookings"
ON public.bookings FOR UPDATE
TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "delete_own_bookings" ON public.bookings;
CREATE POLICY "delete_own_bookings"
ON public.bookings FOR DELETE
TO authenticated
USING (auth.uid() = user_id);

-- ---------- guests_archive ----------
CREATE TABLE IF NOT EXISTS public.guests_archive (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  apartment_id uuid,
  apartment_name text,
  apartment_number text,
  location_name text,
  guest_name text NOT NULL,
  guest_phone text,
  guest_email text,
  source text,
  check_in date,
  check_out date,
  total_price numeric,
  balance numeric,
  paid boolean,
  payment_method text,
  notes text,
  rating integer CHECK (rating BETWEEN 1 AND 5),
  archived_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_archive_user ON public.guests_archive (user_id, archived_at);

ALTER TABLE public.guests_archive ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.guests_archive TO authenticated;

DROP POLICY IF EXISTS "select_own_archive" ON public.guests_archive;
CREATE POLICY "select_own_archive"
ON public.guests_archive FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_archive" ON public.guests_archive;
CREATE POLICY "insert_own_archive"
ON public.guests_archive FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "update_own_archive" ON public.guests_archive;
CREATE POLICY "update_own_archive"
ON public.guests_archive FOR UPDATE
TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "delete_own_archive" ON public.guests_archive;
CREATE POLICY "delete_own_archive"
ON public.guests_archive FOR DELETE
TO authenticated
USING (auth.uid() = user_id);

-- ---------- deleted_bookings (iCal removal markers) ----------
CREATE TABLE IF NOT EXISTS public.deleted_bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  apartment_id uuid NOT NULL,
  ical_uid text NOT NULL,
  check_in date NOT NULL,
  check_out date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_deleted_bookings_uid ON public.deleted_bookings (ical_uid);

ALTER TABLE public.deleted_bookings ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, DELETE ON public.deleted_bookings TO authenticated;

DROP POLICY IF EXISTS "select_own_deleted_bookings" ON public.deleted_bookings;
CREATE POLICY "select_own_deleted_bookings"
ON public.deleted_bookings FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_deleted_bookings" ON public.deleted_bookings;
CREATE POLICY "insert_own_deleted_bookings"
ON public.deleted_bookings FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "delete_own_deleted_bookings" ON public.deleted_bookings;
CREATE POLICY "delete_own_deleted_bookings"
ON public.deleted_bookings FOR DELETE
TO authenticated
USING (auth.uid() = user_id);

-- ---------- updated_at touch trigger for apartments ----------
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS apartments_touch_updated_at ON public.apartments;
CREATE TRIGGER apartments_touch_updated_at
BEFORE UPDATE ON public.apartments
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();