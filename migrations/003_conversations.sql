-- Part 6A: a conversation keeps the questions and answers about one document, so a
-- follow-up such as "And in other cities?" can be understood. Deleting a document deletes
-- its conversations, and deleting a conversation deletes its messages (cascade).
CREATE TABLE conversations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid (),
    document_id UUID NOT NULL REFERENCES documents (id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX conversations_document_idx ON conversations (document_id);

-- The id is a growing number, not a UUID: it gives the exact order of the messages, even
-- for the question and answer that are saved in the same transaction (same created_at).
CREATE TABLE messages (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    conversation_id UUID NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content TEXT NOT NULL,
    sources JSONB, -- assistant messages only: the sources the answer cites
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX messages_conversation_idx ON messages (conversation_id, id);
