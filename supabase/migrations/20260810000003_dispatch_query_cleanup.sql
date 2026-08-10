-- وُصلة — Dispatch query cleanup
-- إزالة شرط gender placeholder غير المدعوم في نموذج البيانات الحالي.
-- لا يتم اختلاق مطابقة جنس قبل إضافة حقل/سياسة موثوقة لها.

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
      AND (
          _require_subscription = FALSE
          OR public.driver_can_receive_service(d.id, _service_type)
      )
    ORDER BY distance_km ASC
    LIMIT GREATEST(_limit, 0);
END;
$$;

GRANT EXECUTE ON FUNCTION public.nearby_drivers(DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, TEXT, INT, BOOLEAN, UUID, TEXT) TO service_role;
