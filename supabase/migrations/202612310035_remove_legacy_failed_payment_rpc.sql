-- Remove the obsolete four-argument payment.failed RPC.
-- The active webhook uses the five-argument, event-deduplicated overload.
drop function if exists public.webhook_mark_razorpay_payment_failed(text, text, bigint, text);
