-- Seed data for local development and new environments.
-- Plan prices here are PLACEHOLDERS (0). Real commercial prices are set from
-- the super admin panel (Phase 7) or by editing these rows; no code change needed.

insert into public.subscription_plans
  (code, name, description, price_monthly, price_yearly, trial_days, is_public, is_default_trial, sort_order, limits, features)
values
  ('starter', 'Starter', 'For small teams getting started with professional quotations.',
   499, 4990, 0, true, false, 10,
   '{"max_users": 3, "max_quotations_per_month": 50, "max_products": 200, "max_storage_mb": 500, "max_whatsapp_per_month": 0}',
   '{"pdf_download": true, "customer_portal": false, "advanced_pricing": false, "approvals": false,
     "follow_up_reminders": false, "custom_branding": false, "teams": false, "branches": false,
     "advanced_analytics": false, "custom_roles": false, "api_access": false, "whatsapp": false, "priority_support": false}'),
  ('professional', 'Professional', 'For growing sales teams that need pricing control and approvals.',
   1499, 14990, 14, true, true, 20,
   '{"max_users": 10, "max_quotations_per_month": 500, "max_products": 2000, "max_storage_mb": 5000, "max_whatsapp_per_month": 300}',
   '{"pdf_download": true, "customer_portal": true, "advanced_pricing": true, "approvals": true,
     "follow_up_reminders": true, "custom_branding": true, "teams": false, "branches": false,
     "advanced_analytics": false, "custom_roles": false, "api_access": false, "whatsapp": true, "priority_support": false}'),
  ('business', 'Business', 'For multi-team and multi-branch businesses.',
   3999, 39990, 14, true, false, 30,
   '{"max_users": 50, "max_quotations_per_month": null, "max_products": null, "max_storage_mb": 50000, "max_whatsapp_per_month": 2000}',
   '{"pdf_download": true, "customer_portal": true, "advanced_pricing": true, "approvals": true,
     "follow_up_reminders": true, "custom_branding": true, "teams": true, "branches": true,
     "advanced_analytics": true, "custom_roles": true, "api_access": true, "whatsapp": true, "priority_support": true}')
on conflict (code) do nothing;
