-- Backfill poin untuk order completed dan rating yang sudah ada sebelum aturan poin aktif.
-- Idempoten: award_points mengembalikan 0 bila (order, source) sudah pernah diberikan.
-- Order walk-in tanpa customer_id dilewati karena tidak punya customer_profiles.

DO $$
DECLARE
  order_row record;
  rating_row record;
BEGIN
  FOR order_row IN
    SELECT id
    FROM public.orders
    WHERE status = 'completed'
      AND customer_id IS NOT NULL
    ORDER BY created_at ASC
  LOOP
    PERFORM public.award_points(order_row.id, 'order_completed');
  END LOOP;

  FOR rating_row IN
    SELECT order_id
    FROM public.ratings
    ORDER BY created_at ASC
  LOOP
    PERFORM public.award_points(rating_row.order_id, 'give_rating');
  END LOOP;
END
$$;
