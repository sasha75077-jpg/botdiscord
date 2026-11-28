-- Канал Discord, куда бот публикует заявку, поданную с сайта.
ALTER TABLE applications ADD COLUMN target_channel_id TEXT;
