-- Удаление заявок (мягкое: можно подать заново) и результат кика при отклонении.
ALTER TABLE applications ADD COLUMN deleted_at DATETIME;
ALTER TABLE applications ADD COLUMN delete_reason TEXT;
ALTER TABLE applications ADD COLUMN kick_result TEXT;
ALTER TABLE applications ADD COLUMN kick_detail TEXT;
ALTER TABLE applications ADD COLUMN kick_attempted_at DATETIME;
