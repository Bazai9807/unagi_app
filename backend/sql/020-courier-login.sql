ALTER TABLE courier_accounts
  ADD COLUMN login_hash text UNIQUE,
  ADD COLUMN phone_cipher text,
  ADD COLUMN password_hash text;
