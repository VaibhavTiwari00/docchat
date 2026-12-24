// DocChat frontend: plain JavaScript, no framework and no build step.
// Every piece of text from the server is shown with textContent, never innerHTML, so text
// inside a document (even a <script> tag) is displayed as text and never runs (XSS).

const $ = (id) => document.getElementById(id);
const els = {
  uploadForm: $('upload-form'),
  file: $('file'),
  uploadButton: $('upload-button'),
  status: $('status'),
  askForm: $('ask-form'),
  question: $('question'),
  askButton: $('ask-button'),
  answer: $('answer'),
  sources: $('sources'),
};

let documentId = null;

function setStatus(text, isError = false) {
  els.status.textContent = text;
  els.status.className = isError ? 'error' : 'muted';
}

function setAskEnabled(enabled) {
  els.question.disabled = !enabled;
  els.askButton.disabled = !enabled;
}

/** Reads the API's error body, { error: { message } }, or falls back to the status code. */
async function errorMessage(res) {
  try {
    const body = await res.json();
    if (body?.error?.message) return body.error.message;
  } catch {
    // The body was not JSON; use the status below.
  }
  return `Request failed with status ${res.status}`;
}

// ---------- Upload and status polling ----------

els.uploadForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const file = els.file.files[0];
  if (!file) return;

  documentId = null;
  setAskEnabled(false);
  els.uploadButton.disabled = true;
  setStatus(`Uploading ${file.name}…`);

  try {
    const form = new FormData();
    form.append('file', file);
    const res = await fetch('/documents', { method: 'POST', body: form });
    if (!res.ok) throw new Error(await errorMessage(res));
    const { id } = await res.json();
    await waitUntilReady(id, file.name);
  } catch (err) {
    setStatus(err.message, true);
  } finally {
    els.uploadButton.disabled = false;
  }
});

/**
 * Ingestion runs in the background on the server, so we ask for the status every second
 * until it is ready or failed. This is called polling.
 */
async function waitUntilReady(id, name) {
  for (;;) {
    const res = await fetch(`/documents/${id}`);
    if (!res.ok) throw new Error(await errorMessage(res));
    const doc = await res.json();

    if (doc.status === 'ready') {
      documentId = id;
      const pages = doc.page_count === 1 ? '1 page' : `${doc.page_count} pages`;
      setStatus(`Ready: ${name} (${pages}). Ask a question below.`);
      setAskEnabled(true);
      els.question.focus();
      return;
    }
    if (doc.status === 'failed') throw new Error(`Processing failed: ${doc.error}`);

    setStatus(`Processing ${name}…`);
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}

// ---------- Asking and reading the stream ----------

els.askForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const question = els.question.value.trim();
  if (!documentId || question.length < 3) return;

  setAskEnabled(false);
  els.answer.textContent = '';
  els.answer.className = '';
  els.sources.replaceChildren();

  try {
    const res = await fetch(`/documents/${documentId}/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question }),
    });
    // Errors before the stream starts arrive as normal JSON with a status code.
    if (!res.ok) throw new Error(await errorMessage(res));
    await readEvents(res.body, handleEvent);
  } catch (err) {
    els.answer.textContent = err.message;
    els.answer.className = 'error';
  } finally {
    setAskEnabled(true);
  }
});

/**
 * Server-sent events arrive as text blocks: "event: name", "data: json", then an empty
 * line. Network chunks can end in the middle of a block, so text is buffered until a full
 * block (ending in a blank line) is there. EventSource cannot send a POST body, which is
 * why we read the stream from fetch ourselves.
 */
async function readEvents(body, onEvent) {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    buffer += value;
    let end;
    while ((end = buffer.indexOf('\n\n')) !== -1) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      let name = 'message';
      let data = '';
      for (const line of block.split('\n')) {
        if (line.startsWith('event: ')) name = line.slice(7);
        if (line.startsWith('data: ')) data += line.slice(6);
      }
      if (data) onEvent(name, JSON.parse(data));
    }
  }
}

function handleEvent(name, data) {
  if (name === 'sources') renderSources(data);
  if (name === 'token') els.answer.textContent += data.text;
  if (name === 'done') renderAnswer(data.answer);
  if (name === 'error') {
    els.answer.textContent += `\n\n${data.message}`;
    els.answer.className = 'error';
  }
}

function renderSources(sources) {
  els.sources.replaceChildren(
    ...sources.map((source) => {
      const item = document.createElement('li');
      const page = document.createElement('strong');
      page.textContent = `Page ${source.page}: `;
      item.append(page, `${source.snippet}…`);
      return item;
    }),
  );
}

/** Shows the final answer with citation numbers like [1] highlighted. */
function renderAnswer(answer) {
  const parts = answer.split(/(\[\d+\])/);
  els.answer.replaceChildren(
    ...parts.map((part) => {
      if (!/^\[\d+\]$/.test(part)) return document.createTextNode(part);
      const cite = document.createElement('span');
      cite.className = 'cite';
      cite.textContent = part;
      return cite;
    }),
  );
}
