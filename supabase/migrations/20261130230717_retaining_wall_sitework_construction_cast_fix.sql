-- Cast fix for retaining-wall sitework construction.
-- Live applied this after 20261130230627; the create-or-replace bodies in
-- 20261130230627 already use ::numeric / to_jsonb(...::text), so this file is
-- intentionally a no-op for fresh resets while preserving migration history parity.
select 1;
