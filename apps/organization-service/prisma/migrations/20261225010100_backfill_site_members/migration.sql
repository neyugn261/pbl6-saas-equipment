-- Only explicit site assignments qualify. Never infer access from the company alone.
INSERT INTO customer_site_members(membership_id,customer_id,customer_site_id,full_name,status)
SELECT id, customer_id, customer_site_id, 'Nhân viên ' || left(user_id::text,8), 'ACTIVE'
FROM customer_user_memberships
WHERE customer_site_id IS NOT NULL AND status='ACTIVE' AND membership_kind='MEMBER'
ON CONFLICT DO NOTHING;
