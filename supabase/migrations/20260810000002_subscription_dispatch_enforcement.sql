-- وُصلة — Subscription dispatch enforcement
-- الهدف: جعل صلاحية استقبال الطلبات قرارًا نهائيًا على مستوى قاعدة البيانات،
-- وليس مجرد افتراض في محرك المطابقة.

-- خدمة واحدة/خدمتان: trial -> trial_service، rides -> ride، delivery -> delivery، combined -> الاثنين.
CREATE OR REPLACE FUNCTION public.driver_can_receive_service(
    _driver_id UUID,
    _service_type TEXT
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.subscriptions s
        WHERE s.subscriber_id = _driver_id
          AND s.subscriber_type = 'driver'
          AND s.status = 'active'
          AND s.ends_at > NOW()
          AND (
              s.plan = 'combined'
              OR (s.plan = 'rides' AND _service_type = 'ride')
              OR (s.plan = 'delivery' AND _service_type = 'delivery')
              OR (s.plan = 'trial' AND s.trial_service::text = _service_type)
          )
    );
$$;

GRANT EXECUTE ON FUNCTION public.driver_can_receive_service(UUID, TEXT) TO service_role;

-- صلاحية الاستقبال لا تعتمد على زر يدوي مستقل: السائق يجب أن يكون online/available،
-- وغير مشغول، ومشتركًا في الخدمة المطلوبة.
CREATE OR REPLACE FUNCTION public.nearby_drivers(
    _lat DOUBLE PRECISION,
    _lng DOUBLE PRECISION,
    _radius_km DOUBLE PRECISION DEFAULT 25,
    _service_type TEXT DEFAULT 'ride',
    _limit INT DEFAULT 5,
    _require_subscription BOOLEAN DEFAULT TRUE,
    _city_id UUID DEFAULT NULL,
    _gender_pref TEXT DEFAULT NULL
) RETURNS TABLE(
    driver_id UUID,
    telegram_id BIGINT,
    full_name TEXT,
    distance_km DOUBLE PRECISION,
    rating_avg FLOAT,
    car_model TEXT,
    car_plate TEXT,
    car_color TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF _service_type NOT IN ('ride', 'delivery') THEN
        RETURN;
    END IF;

    RETURN QUERY
    SELECT
        d.id,
        u.telegram_id,
        u.full_name,
        6371 * 2 * ASIN(SQRT(
            POWER(SIN(RADIANS(d.last_lat - _lat) / 2), 2) +
            COS(RADIANS(_lat)) * COS(RADIANS(d.last_lat)) *
            POWER(SIN(RADIANS(d.last_lng - _lng) / 2), 2)
        )) AS distance_km,
        d.rating_avg,
        d.car_model,
        d.car_plate,
        d.car_color
    FROM public.drivers d
    JOIN public.users u ON u.id = d.user_id
    WHERE d.is_available = TRUE
      AND d.active_ride_id IS NULL
      AND d.last_lat IS NOT NULL
      AND d.last_lng IS NOT NULL
      AND u.is_active = TRUE
      AND u.kyc_status = 'verified'
      AND (
          d.active_service_mode::text = _service_type
          OR d.active_service_mode::text = 'both'
      )
      AND (_gender_pref IS NULL OR _gender_pref = '' OR u.role = u.role)
      AND (
          _require_subscription = FALSE
          OR public.driver_can_receive_service(d.id, _service_type)
      )
    -- لا نستخدم _city_id هنا لأن drivers.city نص قديم بينما rides.city_id UUID؛
    -- الخلط بينهما سابقًا كان يربط نوعين مختلفين من الهوية الجغرافية.
    ORDER BY distance_km ASC
    LIMIT GREATEST(_limit, 0);
END;
$$;

GRANT EXECUTE ON FUNCTION public.nearby_drivers(DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, TEXT, INT, BOOLEAN, UUID, TEXT) TO service_role;

-- تنظيف الحالة المنتهية دوريًا. لا يغير هذا الصلاحية الفعلية (ends_at هو الحكم النهائي)،
-- لكنه يمنع بقاء سجلات active منتهية إلى أجل غير مسمى.
CREATE OR REPLACE FUNCTION public.expire_elapsed_subscriptions()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    _count INTEGER;
BEGIN
    UPDATE public.subscriptions
       SET status = 'expired', updated_at = NOW()
     WHERE status = 'active'
       AND ends_at <= NOW();

    GET DIAGNOSTICS _count = ROW_COUNT;
    RETURN _count;
END;
$$;

GRANT EXECUTE ON FUNCTION public.expire_elapsed_subscriptions() TO service_role;
