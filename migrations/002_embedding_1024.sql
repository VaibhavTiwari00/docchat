-- Voyage models return 256, 512, 1024 or 2048 numbers, not 1536.
-- 001 has already run, so we change the column in a new migration instead of editing 001.
DROP INDEX chunks_embedding_idx;
ALTER TABLE chunks ALTER COLUMN embedding TYPE vector(1024);
CREATE INDEX chunks_embedding_idx ON chunks USING hnsw (embedding vector_cosine_ops);
