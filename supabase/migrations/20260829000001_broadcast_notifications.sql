-- وُصلة — Broadcast Notifications & User Preferences
-- الهدف: تمكين بث رسائل جماعية من لوحة الإدارة للسائقين والعملاء،
-- مع احترام تفضيلات المستخدم (الاشتراك في الإشعارات) وتحديد النطاق بالمدينة.
--
-- مبادئ:
-- - لا رقم/سياسة في الكود: حدود الإرسال (batch/delay) تُقرأ من platform_settings.
-- - احترام الانسحاب: المستخدم الذي يُعطّل الاستقبال لا يصله البث.
-- - التدقيق: كل حملة بث تُسجَّل في audit_log وجدول broadcasts.

-- ============================================================
-- 1. User notification preferences + unified city
-- ============================================================

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS broadcast_opt_in BOOLEAN NOT NULL DEFAULT TRUE;

-- مدينة موحّدة على مستوى المستخدم (تُملأ من drivers.city للمسجلين سابقاً)
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS city TEXT;

-- تعبئة المدينة للمستخدمين الذين لديهم سجل سائق
UPDATE public.users u
  SET city = d.city
  FROM public.drivers d
  WHERE d.user_id = u.id
    AND u.city IS NULL
    AND d.city IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_users_city ON public.users(city) WHERE city IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_users_role_active ON public.users(role, is_active);

-- ============================================================
-- 2. Broadcasts log table
-- ============================================================

CREATE TABLE IF NOT EXISTS public.broadcasts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_telegram_id BIGINT NOT NULL,
    audience TEXT NOT NULL,          -- 'drivers' | 'riders'
    city TEXT,                        -- NULL = كل المدن
    message TEXT NOT NULL,
    total_recipients INT NOT NULL DEFAULT 0,
    delivered INT NOT NULL DEFAULT 0,
    failed INT NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'completed',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_broadcasts_created ON public.broadcasts(created_at DESC);

ALTER TABLE public.broadcasts ENABLE ROW LEVEL SECURITY;

-- ============================================================
-- 3. Settings: حدود الإرسال (لا أرقام في الكود)
-- ============================================================

INSERT INTO public.platform_settings (key, value, value_type, description) VALUES
    ('broadcast.batch_size', '25', 'number', 'عدد المستلمين في الدفعة الواحدة لإرسال البث'),
    ('broadcast.batch_delay_ms', '1000', 'number', 'التأخير بين دفعات البث لتفادي حدوث تيليجرام (مللي ثانية)')
ON CONFLICT (key) DO NOTHING;

-- ============================================================
-- 4. RPC: جلب مستلمي البث
--    - audience: 'drivers' | 'riders'
--    - city: NULL تعني كل المدن
--    تحترم broadcast_opt_in و is_active ولا تُرجع بيانات حساسة.
-- ============================================================

CREATE OR REPLACE FUNCTION public.broadcast_recipients(
    _audience TEXT,
    _city TEXT DEFAULT NULL
)
RETURNS TABLE(telegram_id BIGINT)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT u.telegram_id
    FROM public.users u
    WHERE u.is_active = TRUE
      AND u.broadcast_opt_in = TRUE
      AND (
          (_audience = 'drivers' AND u.role = 'driver'
              AND EXISTS (SELECT 1 FROM public.drivers d WHERE d.user_id = u.id))
          OR
          (_audience = 'riders' AND u.role = 'rider'
              AND EXISTS (SELECT 1 FROM public.riders r WHERE r.user_id = u.id))
      )
      AND (_city IS NULL OR u.city = _city)
    ORDER BY u.telegram_id ASC;
$$;

GRANT EXECUTE ON FUNCTION public.broadcast_recipients(TEXT, TEXT) TO service_role;

-- ============================================================
-- 5. RPC: تبديل تفضيل استقبال البث لمستخدم
-- ============================================================

CREATE OR REPLACE FUNCTION public.set_broadcast_opt_in(
    _telegram_id BIGINT,
    _opt_in BOOLEAN
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    UPDATE public.users SET broadcast_opt_in = _opt_in, updated_at = NOW()
    WHERE telegram_id = _telegram_id;
    RETURN FOUND;
END;
$$;

GRANT EXECUTE ON FUNCTION public.set_broadcast_opt_in(BIGINT, BOOLEAN) TO service_role;

-- ============================================================
-- 6. RPC: قائمة المدن التي بها مستخدمون نشطون (لقائمة الإدارة)
-- ============================================================

CREATE OR REPLACE FUNCTION public.active_cities()
RETURNS TABLE(city TEXT, users_count BIGINT)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT u.city, COUNT(*)::BIGINT AS users_count
    FROM public.users u
    WHERE u.is_active = TRUE
      AND u.city IS NOT NULL
      AND u.broadcast_opt_in = TRUE
    GROUP BY u.city
    ORDER BY users_count DESC;
$$;

GRANT EXECUTE ON FUNCTION public.active_cities() TO service_role;
