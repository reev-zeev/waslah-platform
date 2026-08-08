-- وُصلة — Platform Settings Migration
-- إعدادات قابلة للتغيير (أسعار، فترات، أنصاف أقطار) — لا أرقام مبرمجة في الكود
-- وفق الخطة التقنية (docs/plan.md): أي سعر/سياسة قيمة هنا وليست داخل الكود

CREATE TABLE IF NOT EXISTS public.platform_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    value_type TEXT NOT NULL DEFAULT 'string',  -- string | number | boolean | json
    description TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by TEXT
);

ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;

-- ============================================================
-- Seed: القيم الافتراضية حسب الخطة
-- ============================================================

INSERT INTO public.platform_settings (key, value, value_type, description) VALUES
    -- الاشتراكات (الخطة: 250 خدمة واحدة، 400 للخدمتين — بعد شهر مجاني كامل)
    ('subscription.trial_months', '1', 'number', 'مدة التجربة المجانية بالأشهر'),
    ('subscription.price.rides', '250', 'number', 'اشتراك المشاوير فقط (شهري)'),
    ('subscription.price.delivery', '250', 'number', 'اشتراك التوصيل فقط (شهري)'),
    ('subscription.price.combined', '400', 'number', 'اشتراك الخدمتين معاً (شهري)'),
    ('subscription.price.merchant_basic', '249', 'number', 'اشتراك المتجر الصغير (شهري)'),
    ('subscription.price.merchant_premium', '399', 'number', 'اشتراك المطعم (شهري)'),
    ('subscription.price.enterprise', '999', 'number', 'اشتراك المؤسسة (شهري)'),

    -- التوزيع (المطابقة)
    ('dispatch.search_radius_km', '5', 'number', 'نصف قطر البحث عن السائق'),
    ('dispatch.offer_ttl_seconds', '60', 'number', 'مهلة قبول العرض بالثواني'),
    ('dispatch.ride_expiry_seconds', '420', 'number', 'انتهاء صلاحية الطلب المعلق'),
    ('dispatch.batch_window_ms', '3000', 'number', 'نافذة التجميع للمطابقة الدفعية'),

    -- الفوترة
    ('billing.vat_rate', '0.15', 'number', 'ضريبة القيمة المضافة'),
    ('billing.invoice_due_days', '7', 'number', 'مهلة سداد الفاتورة بالأيام'),

    -- الأمان
    ('fraud.max_rides_per_hour', '10', 'number', 'الحد الأقصى للرحلات لكل ساعة')
ON CONFLICT (key) DO NOTHING;

-- RPC: قراءة إعداد (مع تحويل النوع في طبقة التطبيق)
CREATE OR REPLACE FUNCTION public.get_setting(_key TEXT)
RETURNS TABLE(key TEXT, value TEXT, value_type TEXT)
LANGUAGE sql SECURITY DEFINER STABLE AS $$
    SELECT key, value, value_type FROM public.platform_settings WHERE key = _key;
$$;

-- RPC: تعيين إعداد (للوحة الإدارة لاحقاً)
CREATE OR REPLACE FUNCTION public.set_setting(_key TEXT, _value TEXT, _value_type TEXT DEFAULT 'string', _by TEXT DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
    INSERT INTO public.platform_settings (key, value, value_type, updated_at, updated_by)
    VALUES (_key, _value, _value_type, NOW(), _by)
    ON CONFLICT (key) DO UPDATE SET
        value = EXCLUDED.value,
        value_type = EXCLUDED.value_type,
        updated_at = NOW(),
        updated_by = EXCLUDED.updated_by;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_setting(TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.set_setting(TEXT, TEXT, TEXT, TEXT) TO service_role;
