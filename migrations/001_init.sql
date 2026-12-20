CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid (),
    filename TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    page_count INT,
    status TEXT NOT NULL DEFAULT 'processing', -- processing | ready | failed
    error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE chunks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid (),
    document_id UUID NOT NULL REFERENCES documents (id) ON DELETE CASCADE,
    chunk_index INT NOT NULL,
    page_number INT,
    content TEXT NOT NULL,
    token_count INT,
    embedding vector (1536) NOT NULL -- must equal EMBEDDING_DIM
);

CREATE INDEX chunks_document_idx ON chunks (document_id);

CREATE INDEX chunks_embedding_idx ON chunks USING hnsw (embedding vector_cosine_ops);