-- وُصلة — Subscription hardening
-- الهدف: جعل التجربة المجانية محددة بخدمة واحدة، منع تعدد الاشتراكات النشطة للسائق نفسه،
-- وربط سياسة التجربة بإعدادات المنصة بدل افتراضات موزعة في الكود.

ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS trial_service service_type;

-- الاشتراك التجريبي لا يملك إلا خدمة واحدة.
UPDATE public.subscriptions
SET trial_service = 'ride'
WHERE plan = 'trial'
  AND trial_service IS NULL;

ALTER TABLE public.subscriptions
  DROP CONSTRAINT IF EXISTS subscriptions_trial_service_check;

ALTER TABLE public.subscriptions
  ADD CONSTRAINT subscriptions_trial_service_check
  CHECK (plan <> 'trial' OR trial_service IN ('ride', 'delivery'));

-- لا يسمح النظام بأكثر من اشتراك نشط لنفس صاحب الاشتراك.
CREATE UNIQUE INDEX IF NOT EXISTS uq_active_subscription_per_subscriber
  ON public.subscriptions(subscriber_id, subscriber_type)
  WHERE status = 'active';

-- سياسة التجربة قابلة للتعديل مركزيًا من قاعدة البيانات.
INSERT INTO public.platform_settings (key, value, value_type, description)
VALUES
  ('subscription.trial_service', 'ride', 'string', 'الخدمة الافتراضية المشمولة في التجربة المجانية؛ ride أو delivery'),
  ('subscription.enforce_active_for_dispatch', 'true', 'boolean', 'منع استقبال عروض الطلبات دون اشتراك فعال'),
  ('subscription.expiry_grace_minutes', '0', 'number', 'مهلة السماح بعد انتهاء الاشتراك قبل إيقاف الاستقبال')
ON CONFLICT (key) DO NOTHING;
