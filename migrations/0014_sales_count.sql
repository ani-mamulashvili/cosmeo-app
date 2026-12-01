-- Cosmeo — D1 migration 0014: correct users.sales_count (audit DB-3).
--
-- sales_count was never updated, so every member showed 0 sales. From now on
-- worker/routes/listings.js recounts it whenever a listing is marked sold or
-- put back on sale; this sets the right number for everyone once. A sale is
-- a listing marked sold (sold_at set or status 'sold'); deleting a sold
-- listing later keeps it counted.
UPDATE users SET sales_count = (
  SELECT count(*) FROM listings
  WHERE listings.seller_id = users.id AND (listings.sold_at IS NOT NULL OR listings.status = 'sold')
);
