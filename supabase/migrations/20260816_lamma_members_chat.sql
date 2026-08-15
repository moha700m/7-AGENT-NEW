-- لمّة: عضويات ومطابقة ومحادثات نصية آمنة
-- طبّقي هذه الهجرة بعد database-schema.sql داخل مشروع Supabase المرتبط بالتطبيق.
-- تنبيه: تأكيد الإقامة/الجنس عبر الحقول وحده ليس تحققًا حقيقيًا؛ لا تغيّري eligibility_status إلى approved
-- إلا عبر عملية تحقق أو مراجعة إدارية موثوقة.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS display_name varchar(40),
  ADD COLUMN IF NOT EXISTS city varchar(80),
  ADD COLUMN IF NOT EXISTS phone varchar(20),
  ADD COLUMN IF NOT EXISTS country_code char(2) NOT NULL DEFAULT 'SA',
  ADD COLUMN IF NOT EXISTS age_confirmed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS rules_accepted_at timestamptz,
  ADD COLUMN IF NOT EXISTS eligibility_status varchar(20) NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS interests text[] NOT NULL DEFAULT '{}';

ALTER TABLE public.users
  ADD CONSTRAINT users_country_code_sa CHECK (country_code = 'SA'),
  ADD CONSTRAINT users_eligibility_status CHECK (eligibility_status IN ('pending', 'approved', 'suspended')),
  ADD CONSTRAINT users_display_name_length CHECK (display_name IS NULL OR char_length(trim(display_name)) BETWEEN 2 AND 40),
  ADD CONSTRAINT users_interest_count CHECK (cardinality(interests) <= 5);

CREATE TABLE IF NOT EXISTS public.match_rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  status varchar(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'closed', 'blocked')),
  city varchar(80),
  shared_interests text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz
);

CREATE TABLE IF NOT EXISTS public.match_room_members (
  room_id uuid NOT NULL REFERENCES public.match_rooms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  joined_at timestamptz NOT NULL DEFAULT now(),
  left_at timestamptz,
  PRIMARY KEY (room_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.chat_messages (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  room_id uuid NOT NULL REFERENCES public.match_rooms(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  body varchar(500) NOT NULL CHECK (char_length(trim(body)) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE TABLE IF NOT EXISTS public.member_blocks (
  blocker_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  blocked_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id),
  CONSTRAINT member_blocks_not_self CHECK (blocker_id <> blocked_id)
);

CREATE TABLE IF NOT EXISTS public.member_reports (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  reporter_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  reported_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  room_id uuid REFERENCES public.match_rooms(id) ON DELETE SET NULL,
  reason varchar(500),
  status varchar(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed', 'actioned', 'dismissed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reviewed_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  CONSTRAINT member_reports_not_self CHECK (reporter_id <> reported_id)
);

CREATE INDEX IF NOT EXISTS idx_lamma_users_eligible_city ON public.users (city) WHERE eligibility_status = 'approved' AND status = 'active';
CREATE INDEX IF NOT EXISTS idx_match_room_members_user ON public.match_room_members (user_id, room_id);
CREATE INDEX IF NOT EXISTS idx_chat_messages_room_time ON public.chat_messages (room_id, created_at);
CREATE INDEX IF NOT EXISTS idx_member_reports_status_time ON public.member_reports (status, created_at DESC);

-- يُحافظ المشغل على حقول العضوية الخاصة عند إنشاء الحساب من auth.users.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.users (
    id, email, full_name, display_name, city, phone, country_code,
    age_confirmed, rules_accepted_at, interests, role, status, eligibility_status
  )
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data ->> 'full_name', split_part(NEW.email, '@', 1)),
    NULLIF(trim(NEW.raw_user_meta_data ->> 'display_name'), ''),
    NULLIF(trim(NEW.raw_user_meta_data ->> 'city'), ''),
    NULLIF(trim(NEW.raw_user_meta_data ->> 'phone'), ''),
    'SA',
    COALESCE((NEW.raw_user_meta_data ->> 'age_confirmed')::boolean, false),
    NULLIF(NEW.raw_user_meta_data ->> 'rules_accepted_at', '')::timestamptz,
    ARRAY[]::text[],
    'customer',
    'active',
    'pending'
  )
  ON CONFLICT (id) DO UPDATE
  SET email = EXCLUDED.email,
      full_name = COALESCE(public.users.full_name, EXCLUDED.full_name),
      updated_at = now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.is_lamma_eligible(target_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.users
    WHERE id = target_id
      AND status = 'active'
      AND eligibility_status = 'approved'
      AND country_code = 'SA'
      AND age_confirmed = true
      AND rules_accepted_at IS NOT NULL
  );
$$;

CREATE OR REPLACE FUNCTION public.is_room_member(target_room_id uuid, target_user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.match_room_members
    WHERE room_id = target_room_id AND user_id = target_user_id AND left_at IS NULL
  );
$$;

-- تعديل الملف من خلال RPC فقط؛ لا تسمح سياسة RLS بتعديل eligibility_status أو رقم الجوال مباشرة.
CREATE OR REPLACE FUNCTION public.update_my_lamma_profile(
  new_display_name varchar,
  new_city varchar,
  new_interests text[]
)
RETURNS public.users
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE updated_user public.users;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'يجب تسجيل الدخول'; END IF;
  IF new_display_name IS NULL OR char_length(trim(new_display_name)) NOT BETWEEN 2 AND 40 THEN
    RAISE EXCEPTION 'الاسم الظاهر غير صالح';
  END IF;
  IF new_city IS NULL OR char_length(trim(new_city)) < 2 THEN
    RAISE EXCEPTION 'المدينة مطلوبة';
  END IF;
  IF cardinality(COALESCE(new_interests, ARRAY[]::text[])) > 5 THEN
    RAISE EXCEPTION 'الحد الأقصى خمسة اهتمامات';
  END IF;

  UPDATE public.users
  SET display_name = trim(new_display_name), city = trim(new_city), interests = COALESCE(new_interests, ARRAY[]::text[]), updated_at = now()
  WHERE id = auth.uid()
  RETURNING * INTO updated_user;
  RETURN updated_user;
END;
$$;

-- تنشئ الدالة غرفة جديدة بعد تحقق عضوية الطرفين. يُستبدل منطق اختيار الطرف الآخر لاحقًا
-- بخدمة مطابقة موثوقة أو Edge Function؛ لا تقبل الدالة حقولًا حساسة من العميل.
CREATE OR REPLACE FUNCTION public.create_lamma_room(other_user_id uuid, preferred_city varchar DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE room_uuid uuid;
DECLARE current_city varchar;
DECLARE common_interests text[];
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_lamma_eligible(auth.uid()) OR NOT public.is_lamma_eligible(other_user_id) THEN
    RAISE EXCEPTION 'لا يمكن بدء المطابقة قبل اعتماد العضوية';
  END IF;
  IF auth.uid() = other_user_id THEN RAISE EXCEPTION 'لا يمكن مطابقة الحساب مع نفسه'; END IF;
  IF EXISTS (SELECT 1 FROM public.member_blocks WHERE (blocker_id = auth.uid() AND blocked_id = other_user_id) OR (blocker_id = other_user_id AND blocked_id = auth.uid())) THEN
    RAISE EXCEPTION 'هذه المطابقة غير متاحة';
  END IF;

  SELECT city INTO current_city FROM public.users WHERE id = auth.uid();
  SELECT ARRAY(SELECT unnest(a.interests) INTERSECT SELECT unnest(b.interests))
    INTO common_interests
  FROM public.users a CROSS JOIN public.users b
  WHERE a.id = auth.uid() AND b.id = other_user_id;

  INSERT INTO public.match_rooms (city, shared_interests)
  VALUES (COALESCE(NULLIF(trim(preferred_city), ''), current_city), COALESCE(common_interests, ARRAY[]::text[]))
  RETURNING id INTO room_uuid;
  INSERT INTO public.match_room_members (room_id, user_id) VALUES (room_uuid, auth.uid()), (room_uuid, other_user_id);
  RETURN room_uuid;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_lamma_room_participants(target_room_id uuid)
RETURNS TABLE (user_id uuid, display_name varchar, city varchar)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT u.id, COALESCE(NULLIF(u.display_name, ''), 'عضوة'), u.city
  FROM public.match_room_members rm
  JOIN public.users u ON u.id = rm.user_id
  WHERE rm.room_id = target_room_id
    AND rm.left_at IS NULL
    AND public.is_room_member(target_room_id);
$$;

CREATE OR REPLACE FUNCTION public.leave_lamma_room(target_room_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.match_room_members SET left_at = now()
  WHERE room_id = target_room_id AND user_id = auth.uid() AND left_at IS NULL;
  UPDATE public.match_rooms SET status = 'closed', closed_at = now()
  WHERE id = target_room_id AND status = 'active';
END;
$$;

CREATE OR REPLACE FUNCTION public.block_lamma_member(target_user_id uuid, target_room_id uuid DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR target_user_id = auth.uid() THEN RAISE EXCEPTION 'إجراء غير صالح'; END IF;
  INSERT INTO public.member_blocks (blocker_id, blocked_id) VALUES (auth.uid(), target_user_id) ON CONFLICT DO NOTHING;
  IF target_room_id IS NOT NULL AND public.is_room_member(target_room_id) THEN
    PERFORM public.leave_lamma_room(target_room_id);
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.report_lamma_member(target_user_id uuid, target_room_id uuid, report_reason varchar DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR target_user_id = auth.uid() THEN RAISE EXCEPTION 'إجراء غير صالح'; END IF;
  IF target_room_id IS NOT NULL AND NOT public.is_room_member(target_room_id) THEN RAISE EXCEPTION 'غرفة غير متاحة'; END IF;
  INSERT INTO public.member_reports (reporter_id, reported_id, room_id, reason)
  VALUES (auth.uid(), target_user_id, target_room_id, NULLIF(trim(report_reason), ''));
END;
$$;

ALTER TABLE public.match_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.match_room_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_reports ENABLE ROW LEVEL SECURITY;

-- احذفي سياسة التحديث المفتوحة إن وجدت؛ التحديث يمر عبر update_my_lamma_profile فقط.
DROP POLICY IF EXISTS "Users can update their own data" ON public.users;
DROP POLICY IF EXISTS "Admins can manage users" ON public.users;
CREATE POLICY "Admins can manage users" ON public.users FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Room members can view rooms" ON public.match_rooms;
CREATE POLICY "Room members can view rooms" ON public.match_rooms FOR SELECT TO authenticated USING (public.is_room_member(id));

DROP POLICY IF EXISTS "Members can view room membership" ON public.match_room_members;
CREATE POLICY "Members can view room membership" ON public.match_room_members FOR SELECT TO authenticated USING (public.is_room_member(room_id));

DROP POLICY IF EXISTS "Members can view messages" ON public.chat_messages;
CREATE POLICY "Members can view messages" ON public.chat_messages FOR SELECT TO authenticated USING (public.is_room_member(room_id));
DROP POLICY IF EXISTS "Members can send messages" ON public.chat_messages;
CREATE POLICY "Members can send messages" ON public.chat_messages FOR INSERT TO authenticated WITH CHECK (
  sender_id = auth.uid() AND public.is_room_member(room_id) AND EXISTS (SELECT 1 FROM public.match_rooms WHERE id = room_id AND status = 'active')
);

DROP POLICY IF EXISTS "Members can manage their own blocks" ON public.member_blocks;
CREATE POLICY "Members can manage their own blocks" ON public.member_blocks FOR SELECT TO authenticated USING (blocker_id = auth.uid());

DROP POLICY IF EXISTS "Members can create reports" ON public.member_reports;
CREATE POLICY "Members can create reports" ON public.member_reports FOR INSERT TO authenticated WITH CHECK (reporter_id = auth.uid());
DROP POLICY IF EXISTS "Admins can manage reports" ON public.member_reports;
CREATE POLICY "Admins can manage reports" ON public.member_reports FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

GRANT EXECUTE ON FUNCTION public.is_lamma_eligible(uuid), public.is_room_member(uuid, uuid), public.get_lamma_room_participants(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_my_lamma_profile(varchar, varchar, text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_lamma_room(uuid, varchar), public.leave_lamma_room(uuid), public.block_lamma_member(uuid, uuid), public.report_lamma_member(uuid, uuid, varchar) TO authenticated;

COMMIT;
