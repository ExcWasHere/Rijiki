-- Aturan poin awal Rijiki. Idempoten: hanya menyisipkan source yang belum ada,
-- sehingga aman dijalankan ulang dan tidak menimpa nilai yang sudah diubah owner.
-- Nilai mengikuti default fitur poin: order selesai 100 poin, memberi rating 20 poin.

INSERT INTO public.point_earning_rules
  (source, calculation_type, points_value, amount_unit, is_active)
SELECT 'order_completed'::public.point_rule_source, 'fixed'::public.point_calculation_type, 100, NULL, true
WHERE NOT EXISTS (
  SELECT 1 FROM public.point_earning_rules WHERE source = 'order_completed'
);

INSERT INTO public.point_earning_rules
  (source, calculation_type, points_value, amount_unit, is_active)
SELECT 'give_rating'::public.point_rule_source, 'fixed'::public.point_calculation_type, 20, NULL, true
WHERE NOT EXISTS (
  SELECT 1 FROM public.point_earning_rules WHERE source = 'give_rating'
);
