# Evaluation results

**Setup**

- **Document:** `eval/docs/handbook.pdf`, a 12-page handbook of a fictional company. Every fact in it is invented, so the model cannot answer from training data.
- **Questions:** 20 in `eval/questions.json`.
  - 15 answerable: paraphrased, near-miss numbers, one needing two sections, three in Hinglish.
  - 5 unanswerable, each close to a real topic.
- **Models:** Gemini `gemini-3.5-flash-lite` for answers and judge; Voyage `voyage-4-lite` (1024 dims) for embeddings.
- **Retrieval threshold:** `MIN_SIMILARITY` 0.35.
- **Run date:** 22 December 2026, with `npm run eval -- --chunk-size N --overlap N --top-k N`.

| Chunk size | Overlap | Top-k | Chunks | Hit rate | Judge correct | Keyword match | Refusal accuracy | False refusals | Avg latency | Avg tokens in / out |
| ---------- | ------- | ----- | ------ | -------- | ------------- | ------------- | ---------------- | -------------- | ----------- | ------------------- |
| **400**    | **60**  | **3** | **34** | **100%** | **100%**      | **100%**      | **100%**         | **0**          | **2.6 s**   | **345 / 17**        |
| 400        | 60      | 5     | 34     | 100%     | 100%          | 100%          | 100%             | 0              | 3.3 s       | 402 / 18            |
| 800        | 120     | 3     | 16     | 100%     | 100%          | 100%          | 100%             | 0              | 3.1 s       | 420 / 18            |
| 800        | 120     | 5     | 16     | 100%     | 100%          | 100%          | 100%             | 0              | 2.6 s       | 470 / 18            |
| 1200       | 180     | 5     | 12     | 93%      | 93%           | 93%           | 100%             | 1              | 3.1 s       | 479 / 15            |
| 1200       | 180     | 8     | 12     | 93%      | 93%           | 93%           | 100%             | 1              | 2.9 s       | 506 / 15            |

**Winner: chunk size 400, overlap 60, top-k 3.**

## Conclusion

1. Small chunks win. At 1200 characters each page becomes one chunk. Its embedding then mixes several topics, so the Hinglish overtime question (q15) fell below the 0.35 threshold and was wrongly refused.
2. With 400/60/3 every answerable question was found and answered correctly, and the prompt is the cheapest: about 27% fewer input tokens than 800/120/5, the default until now.
3. Raising top-k did not improve accuracy on this document; it only added tokens. Top-k 8 did not rescue q15, because the threshold filtered the chunk out, not the rank.
4. All 30 unanswerable runs (5 questions × 6 configs) returned "not found". The threshold and the prompt rule together prevented invented answers, even for near-topic traps like the international hotel limit.
5. Limits:
   - The document is small and the set has only 20 questions, so one question equals 7 points.
   - Latency differences (2.6–3.3 s) are within run-to-run noise.
   - A longer, messier real document is the next test before trusting these numbers further.

Raw results of every run, including an earlier run on an easier question set, are in `eval/runs.jsonl`.

## Part 6: follow-up questions

**Run:** 25 December 2026, `npm run eval -- --suite all`, with 400/60/3 and the same models. The rewrite model is also `gemini-3.5-flash-lite`.

`eval/followups.json` has 10 pairs, such as "What is the hotel cap per night in metro cities?" followed by "And in other cities?". The real pipeline answers the first question and stores it. The follow-up is then searched twice: as typed, and after rewriting. A hit means the search returned a chunk of the expected page.

| Follow-up searched | Hit rate         |
| ------------------ | ---------------- |
| As typed           | 20% (2/10)       |
| Rewritten          | **100% (10/10)** |

- All 10 follow-ups were rewritten, for example "And for fathers?" into "How long is paternity leave?".
- As typed, a follow-up has no topic of its own. The two hits (passwords, grievances) were lucky: their words happen to be close to the right section.
- With conversations in place, the questions suite was unchanged: 100% hit rate, judge and keyword match, 100% refusal accuracy, no false refusals, and 405 / 18 tokens, the same prompt size as before. A first question gets exactly the Part 3 prompt.

## Part 6: simple versus agent mode

**Run:** 25 December 2026, `npm run eval -- --suite agent --mode both --delay-ms 5000`, with `AGENT_MAX_STEPS=5`.

`eval/agent-questions.json` has 10 questions that need more than one fact: four calculations, four that need two sections, and two that name a page. Each is asked in both modes, one after the other. "Correct" is the judge's verdict. "Keyword" means every expected number or name is in the answer (commas inside numbers are ignored). "Pages" means the sources include every page the answer needs.

| Mode      | Correct          | Keyword  | Pages    | Avg latency | Avg tokens in / out | Avg tool calls | Avg steps |
| --------- | ---------------- | -------- | -------- | ----------- | ------------------- | -------------- | --------- |
| simple    | 90% (9/10)       | 80%      | 90%      | 2.9 s       | 429 / 79            | 0              | 1         |
| **agent** | **100% (10/10)** | **100%** | **100%** | 7.0 s       | 2006 / 70           | 1.9            | 1.9       |

Agent mode: correct 90% → 100%, at 2.4× the latency and 4.7× the input tokens.

**What happened**

- **a3 "What is the first rule on page 7?"** is the one simple mode got wrong. The question has no topic words, so a search cannot find page 7. Agent mode read the page with `get_page`.
- **Tool calls:** the 1.9 average includes the server's first search, which agent mode always reports. The model itself made 9 calls in 10 questions: `calculate` 8 times in 7 questions, and `get_page` once. It needed no extra search: with 400-character chunks and top-k 3, one search already found facts from two pages, as in a4 and a9.
- **Arithmetic:** simple mode got the sums right as well; these are small numbers. Here `calculate` adds certainty (exact decimal arithmetic, and the expression is visible in the `tool` event), not accuracy.
- **a1:** the judge accepted the simple answer, but the keyword check did not find 65,000 in it. That is why simple mode's keyword score (80%) is below its judge score.
- **a7** took 25 s in agent mode, against 2 to 9 s for the others. Without it, agent mode averages 5.0 s, or 1.7× simple mode. The eval does not record the cause; a provider retry is likely.

**Conclusion**

1. **Where agent mode helps:** questions that name a page, questions whose words do not match the text, and calculations that must be exact. On this set that is one question in ten, so simple mode was already strong.
2. **What it costs:** about 4.7× the input tokens, because every step sends the whole conversation and the tool definitions again; about 2.4× the latency; and one model call per step, which matters on a free tier.
3. **Recommendation:** keep `DEFAULT_ASK_MODE=simple`, and use agent mode for questions like these, or route to it automatically later.
4. **Limits:** 10 questions and one run, so one question is 10 points, and latency is noisy.

**Found by the smoke test, fixed before this run.** The model merged two missing facts into one query ("meal allowance founded company founder"). That query scored below `MIN_SIMILARITY`, so it found nothing. The prompt and the tool description now ask for one short query per fact.

**After the review fixes (commit 5169de6), these numbers still hold:**

- The suite has no conversation history, so the agent history rule is never used.
- No answer came near the tool call caps: at most 3 calls per answer and 2 per turn, against limits of 5 per turn and 10 per answer.
- No tool timed out, so the new signal handling never applied.
- The thousands-separator check only changes expressions with such a separator inside function arguments. Separators elsewhere already failed to parse before. A wrongly read argument would have given a wrong total, and every agent answer had the exact expected number.
