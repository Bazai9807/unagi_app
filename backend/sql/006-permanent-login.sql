ALTER TABLE messenger_challenges DROP CONSTRAINT messenger_challenges_provider_check;
ALTER TABLE messenger_challenges ADD CONSTRAINT messenger_challenges_provider_check
  CHECK (provider IN ('telegram','whatsapp','telegramDirect','permanent'));
